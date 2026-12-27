import { statfs } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { Socket } from 'node:net';
import { totalmem } from 'node:os';
import type { NextFunction, Request, Response } from 'express';
import { Counter, Gauge } from 'prom-client';
import { redis } from './bus.ts';
import { rows } from './db.ts';

// What the app leans on: memory, disk, network, MySQL and Redis. Read only when Prometheus asks.
const gauge = (name: string, help: string) => new Gauge({ name: `krikbuzz_${name}`, help });

const memoryLimit = gauge('memory_limit_bytes', 'Memory this process may use: the container limit, or all of the machine.');
memoryLimit.set(Math.min(totalmem(), process.constrainedMemory() || Infinity));
const diskUsed = gauge('disk_used_ratio', 'How full the disk the app runs from is, 0 to 1.');

const traffic = new Counter({ name: 'krikbuzz_network_bytes_total', help: 'Bytes sent to and received from fans.', labelNames: ['direction'] });
const sockets = new Map<Socket, { sent: number; received: number }>();
const count = (s: Socket) => {
  const before = sockets.get(s)!;
  const now = { sent: s.bytesWritten, received: s.bytesRead };
  traffic.inc({ direction: 'sent' }, Math.max(0, now.sent - before.sent));
  traffic.inc({ direction: 'received' }, Math.max(0, now.received - before.received));
  sockets.set(s, now);
};
/** Counts pages, API answers and live balls alike, because they all go through these connections. */
export function watchTraffic(server: Server) {
  server.on('connection', (s) => {
    sockets.set(s, { sent: 0, received: 0 });
    s.once('close', () => { count(s); sockets.delete(s); });
  });
}

const mysqlUp = gauge('mysql_up', '1 if MySQL answered within 2 seconds.');
const mysql = {
  Threads_connected: gauge('mysql_connections', 'Open connections to MySQL, from every app server.'),
  Threads_running: gauge('mysql_running', 'Statements MySQL is working on right now.'),
  Questions: gauge('mysql_statements_total', 'Statements MySQL has run since it started.'),
  max_connections: gauge('mysql_connections_limit', 'Connections MySQL allows.'),
  data_bytes: gauge('mysql_data_bytes', 'Size of our tables and indexes. MySQL updates it about once a day.'),
};
const redisUp = redis && gauge('redis_up', '1 if Redis answered within 2 seconds.');
const redisInfo = redis && {
  used_memory: gauge('redis_memory_bytes', 'Memory Redis uses.'),
  maxmemory: gauge('redis_memory_limit_bytes', 'Memory Redis may use. 0 means no limit is set.'),
  total_commands_processed: gauge('redis_commands_total', 'Commands Redis has run since it started.'),
};

const within2s = <T>(work: Promise<T>) => {
  let timer: NodeJS.Timeout;
  return Promise.race([work, new Promise<never>((_ok, fail) => { timer = setTimeout(() => fail(new Error('no answer')), 2000); })]).finally(() => clearTimeout(timer));
};

async function readMysql() {
  try {
    const [status, [limits]] = await within2s(Promise.all([
      rows("SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected', 'Threads_running', 'Questions')"),
      rows('SELECT @@max_connections AS max_connections, (SELECT SUM(data_length + index_length) FROM information_schema.tables WHERE table_schema = DATABASE()) AS data_bytes'),
    ]));
    const values: Record<string, unknown> = { ...limits, ...Object.fromEntries(status.map((r) => [r.Variable_name, r.Value])) };
    for (const [name, g] of Object.entries(mysql)) g.set(Number(values[name] ?? 0));
    mysqlUp.set(1);
  } catch { mysqlUp.set(0); }
}

async function readRedis() {
  if (!redis || !redisUp || !redisInfo) return;
  try {
    const info = await within2s(redis.info());
    for (const [name, g] of Object.entries(redisInfo)) g.set(Number(new RegExp(`^${name}:(\\d+)`, 'm').exec(info)?.[1] ?? 0));
    redisUp.set(1);
  } catch { redisUp.set(0); }
}

/** One part being down must not hide the others, so each read handles its own failure. */
export async function readResources(_req: Request, _res: Response, next: NextFunction) {
  for (const s of sockets.keys()) count(s);
  await Promise.all([readMysql(), readRedis(), statfs('.').then((d) => diskUsed.set(1 - d.bavail / d.blocks), () => {})]);
  next();
}
