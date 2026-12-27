import { hostname } from 'node:os';
import { Counter } from 'prom-client';
import { config } from './config.ts';

type Level = 'info' | 'warn' | 'error';
type Extra = Record<string, string | number | undefined>;

/** Same place, same problem: Grafana and the alert group errors by "where", so it must be one of a few fixed names. */
const errors = new Counter({ name: 'krikbuzz_errors_total', help: 'Errors on our side, by the part of the app they came from.', labelNames: ['where'] });

/** Database errors can quote a row, and logs are read by more people than the database is. */
export const withoutPersonalData = (s: string) => s.replace(/[^\s@'"<>]+@[^\s@'"<>]+\.[^\s@'"<>]+/g, '[email]').replace(/Bearer \S+/g, 'Bearer [hidden]');

function write(level: Level, where: string, message: string, extra: Extra = {}) {
  const entry = { time: new Date().toISOString(), level, where, message: withoutPersonalData(message), ...extra };
  const json = JSON.stringify(entry);
  if (config.production) console[level](json);
  else console[level](`${where}: ${entry.message}${extra.stack ? `\n${extra.stack}` : ''}`);
  if (config.lokiUrl) queue(level, json);
}

export const log = {
  info: (where: string, message: string, extra?: Extra) => write('info', where, message, extra),
  warn: (where: string, message: string, extra?: Extra) => write('warn', where, message, extra),
  error(where: string, e: unknown, extra?: Extra) {
    errors.inc({ where });
    const err = e instanceof Error ? e : new Error(String(e));
    write('error', where, err.message, { ...extra, stack: withoutPersonalData(err.stack ?? '') });
  },
};

// Loki keeps the logs of all servers in one place. Lines are sent in batches, and a slow or missing Loki never holds up the app.
const MAX_WAITING = 1000;
let waiting: { level: Level; line: [string, string] }[] = [];
let last = 0n;
function queue(level: Level, json: string) {
  const now = BigInt(Date.now()) * 1_000_000n;
  last = now > last ? now : last + 1n; // keeps lines of the same millisecond in order
  waiting.push({ level, line: [String(last), json] });
  if (waiting.length > MAX_WAITING) waiting.shift();
}
let sending = false;
export async function sendLogs() {
  if (!config.lokiUrl || !waiting.length || sending) return;
  sending = true;
  const batch = waiting;
  waiting = [];
  const streams = (['info', 'warn', 'error'] as const).map((level) => ({
    stream: { app: 'krikbuzz', level, server: hostname() }, values: batch.filter((b) => b.level === level).map((b) => b.line),
  })).filter((s) => s.values.length);
  try {
    const res = await fetch(`${config.lokiUrl}/loki/api/v1/push`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ streams }), signal: AbortSignal.timeout(5000),
    });
    // A refused batch would be refused again, so only an unreachable or busy Loki is worth another try.
    if (res.status === 429 || res.status >= 500) throw new Error(`Loki answered ${res.status}`);
  } catch {
    waiting = [...batch, ...waiting].slice(-MAX_WAITING);
  } finally {
    sending = false;
  }
}
if (config.lokiUrl) setInterval(sendLogs, 2000).unref();
