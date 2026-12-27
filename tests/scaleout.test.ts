/**
 * Two server instances sharing one database and one Redis.
 *   TEST_DATABASE_URL=mysql://.../krikbuzz_test TEST_REDIS_URL=redis://127.0.0.1:6379 npm test
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

const redisUrl = process.env.TEST_REDIS_URL;
const db = process.env.TEST_DATABASE_URL?.replace(/_test$/, '_scale_test');
const PORTS = [3461, 3462];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, ms = 20_000) => {
  const end = Date.now() + ms;
  while (!ok()) { if (Date.now() > end) throw new Error('timed out'); await wait(10); }
};
const consecutive = (xs: number[]) => xs.every((x, i) => i === 0 || x === xs[i - 1] + 1);
const post = async (port: number, path: string, body: unknown, token = '') => {
  const r = await fetch(`http://127.0.0.1:${port}/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};
function fan(port: number, since?: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo${since === undefined ? '' : `&since=${since}`}`);
  const seqs: number[] = [], late: number[] = [], chat: string[] = [];
  ws.on('error', () => {});
  ws.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.type === 'ball') { seqs.push(m.seq); late.push(Date.now() - m.ts); }
    if (m.type === 'chat') chat.push(m.message.text);
  });
  return { ws, seqs, late, chat };
}

const servers: ChildProcess[] = [];
describe.skipIf(!redisUrl || !db)('two instances with Redis', () => {
  beforeAll(async () => {
    for (const port of PORTS) {
      servers.push(spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
        stdio: ['ignore', 'ignore', 'inherit'],
        env: { ...process.env, NODE_ENV: 'test', PORT: String(port), DATABASE_URL: db, REDIS_URL: redisUrl, BALL_INTERVAL_MS: '250', JWT_SECRET: 'test', GROQ_API_KEY: '', GEMINI_API_KEY: '', LLM_API_KEY: '', METRICS_TOKEN: 'metrics-test' },
      }));
      for (let i = 0; !(await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok, () => false)); i++) {
        if (i > 200) throw new Error('server did not start');
        await wait(100);
      }
    }
  }, 40_000);
  afterAll(() => servers.forEach((s) => s.kill()));

  it('fans on both instances get the same balls, in order, within a second', async () => {
    const fans = Array.from({ length: 50 }, (_, i) => fan(PORTS[i % 2]));
    await until(() => fans.every((f) => f.seqs.length >= 12));
    for (const f of fans) { expect(consecutive(f.seqs)).toBe(true); f.ws.close(); }
    expect(Math.max(...fans.flatMap((f) => f.late))).toBeLessThan(1000);
  }, 30_000);

  it('both instances report on Redis', async () => {
    for (const port of PORTS) {
      const text = await (await fetch(`http://127.0.0.1:${port}/metrics`, { headers: { authorization: 'Bearer metrics-test' } })).text();
      expect(text).toMatch(/^krikbuzz_redis_up 1$/m);
      expect(Number(/^krikbuzz_redis_memory_bytes (\d+)/m.exec(text)?.[1])).toBeGreaterThan(0);
      expect(Number(/^krikbuzz_redis_commands_total (\d+)/m.exec(text)?.[1])).toBeGreaterThan(0);
    }
  });

  it('fans on both instances are counted together', async () => {
    const fans = PORTS.map((p) => fan(p));
    let most = 0;
    fans[0].ws.on('message', (d) => { most = Math.max(most, JSON.parse(String(d)).watching ?? 0); });
    await until(() => most === 2, 12_000);
    fans.forEach((f) => f.ws.close());
  }, 15_000);

  it('chat crosses instances and the rate limit is shared', async () => {
    const { token } = (await post(PORTS[0], '/auth/signup', { email: `s${Date.now()}@example.com`, password: 'password123', name: 'S' })).body;
    const other = fan(PORTS[1]);
    await until(() => other.ws.readyState === WebSocket.OPEN);
    const sent = [];
    for (let i = 0; i < 6; i++) sent.push((await post(PORTS[i % 2], '/matches/demo/chat', { text: `hello ${i}` }, token)).status);
    expect(sent).toEqual([201, 201, 201, 201, 201, 429]);
    await until(() => other.chat.length === 5, 3000);
    other.ws.close();
  });

  it('an event lost in Redis is repaired from the database', async () => {
    const f = fan(PORTS[1]);
    await until(() => f.seqs.length >= 2);
    const admin = new Redis(redisUrl!);
    await admin.call('CLIENT', 'KILL', 'TYPE', 'pubsub'); // Drops both subscribers for a moment.
    await admin.quit();
    const n = f.seqs.length;
    await until(() => f.seqs.length >= n + 8);
    expect(consecutive(f.seqs)).toBe(true);
    f.ws.close();
  }, 30_000);

  it('when one instance dies, the match goes on and its fans lose nothing', async () => {
    const a = fan(PORTS[0]);
    const b = fan(PORTS[1]);
    await until(() => a.seqs.length >= 3 && b.seqs.length >= 3);
    servers[0].kill('SIGKILL');
    await until(() => a.ws.readyState === WebSocket.CLOSED);
    const last = a.seqs.at(-1)!;
    await wait(1000);
    const back = fan(PORTS[1], last);
    await until(() => back.seqs.length >= 8);
    expect(back.seqs[0]).toBe(last + 1);
    expect(consecutive(back.seqs)).toBe(true);
    expect(consecutive(b.seqs)).toBe(true);
    back.ws.close();
    b.ws.close();
  }, 30_000);
});
