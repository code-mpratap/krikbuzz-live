/**
 * Contract tests. They start a real server with a fast ball interval and a stand-in LLM, on a throwaway database.
 *   TEST_DATABASE_URL=mysql://root:password@127.0.0.1:3306/krikbuzz_test npm test
 * To check a running deployment instead (creates two accounts there): TEST_BASE_URL=https://... npm test
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import mysql from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

const remote = process.env.TEST_BASE_URL?.replace(/\/$/, '');
const dbUrl = process.env.TEST_DATABASE_URL;
const PORT = 3457;
const LLM_PORT = 3458;
const base = remote ?? `http://127.0.0.1:${PORT}`;
const email = (n: string) => `${n}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const api = async (method: string, path: string, body?: unknown, token?: string) => {
  const res = await fetch(base + path, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
};

function listen(since?: number, matchId = 'demo') {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?matchId=${matchId}${since === undefined ? '' : `&since=${since}`}`);
  const msgs: any[] = [];
  ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
  ws.on('error', () => {});
  const until = async (ok: () => boolean, ms = 15_000) => {
    const end = Date.now() + ms;
    while (!ok()) { if (Date.now() > end) throw new Error('timed out waiting for socket messages'); await wait(10); }
  };
  return { ws, msgs, until, seqs: () => msgs.filter((m) => m.type === 'ball').map((m) => m.seq as number) };
}
const consecutive = (xs: number[]) => xs.every((x, i) => i === 0 || x === xs[i - 1] + 1);

let server: ChildProcess;
let llm: Server;
let fan: string;

describe.skipIf(!remote && !dbUrl)('contract', () => {
  beforeAll(async () => {
    if (!remote) {
      const u = new URL(dbUrl!);
      if (!u.pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL must point to a database ending in _test: it gets dropped');
      const c = await mysql.createConnection({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password) });
      await c.query(`DROP DATABASE IF EXISTS \`${u.pathname.slice(1)}\``);
      await c.end();

      // Stand-in LLM: slow on purpose, and dishonest about scores, to prove neither reaches a fan.
      llm = createServer(async (req, res) => {
        let raw = '';
        for await (const d of req) raw += d;
        const [system, user] = JSON.parse(raw).messages.map((m: any) => m.content);
        let out: any = {};
        if (system.includes('moderate chat')) out = { block: user.includes('subtle insult') };
        else if (system.includes('route questions')) out = user.includes('sabse accha batsman') ? { intent: 'top_scorer', player: null, answer: '999 runs' } : { intent: 'not_available', player: null };
        else if (system.includes('one-line live commentary')) out = { lines: Object.fromEntries(JSON.parse(user).map((k: string) => [k, ['AI: {batter} faces up to {bowler}, and that is that.', 'AI: {bowler} steams in at {batter} once more.', 'AI: {batter} and {bowler} go at it again here.', 'AI: {batter} now has 999 runs!']])) };
        else out = { summary: 'They made 999.', highlights: ['a', 'b', 'c'] };
        await wait(300);
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }] }));
      }).listen(LLM_PORT);

      server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
        stdio: ['ignore', 'inherit', 'inherit'],
        env: {
          ...process.env, NODE_ENV: 'test', PORT: String(PORT), DATABASE_URL: dbUrl, BALL_INTERVAL_MS: '250', JWT_SECRET: 'test', METRICS_TOKEN: 'metrics-test',
          ADMIN_EMAIL: 'admin@example.com', ADMIN_PASSWORD: 'admin-password', REDIS_URL: '', GROQ_API_KEY: '', GEMINI_API_KEY: '',
          LLM_BASE_URL: `http://127.0.0.1:${LLM_PORT}`, LLM_API_KEY: 'x', LLM_MODEL: 'mock',
        },
      });
      for (let i = 0; ; i++) {
        if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) break;
        if (i > 200) throw new Error('server did not start');
        await wait(100);
      }
    }
    fan = (await api('POST', '/api/auth/signup', { email: email('fan'), password: 'password123', name: 'Test Fan' })).body.token;
  }, 40_000);
  afterAll(() => { server?.kill(); llm?.close(); });

  it('health', async () => {
    expect((await api('GET', '/api/health')).body).toEqual({ status: 'ok' });
  });

  it('metrics are not public', async () => {
    for (const headers of [{}, { authorization: 'Bearer wrong' }] as Record<string, string>[]) {
      const res = await fetch(`${base}/metrics`, { headers });
      expect([401, 404]).toContain(res.status);
      expect(await res.text()).not.toContain('krikbuzz_connected_fans');
    }
  });

  it.skipIf(!!remote)('metrics count fans as they join and leave', async () => {
    const read = async () => (await fetch(`${base}/metrics`, { headers: { authorization: 'Bearer metrics-test' } })).text();
    const fans = async () => Number(/krikbuzz_connected_fans\{match="demo"\} (\d+)/.exec(await read())?.[1] ?? 0);
    const before = await fans();
    const c = [listen(), listen(), listen()];
    await Promise.all(c.map((x) => x.until(() => x.seqs().length > 1)));
    expect(await fans()).toBe(before + 3);
    const text = await read();
    expect(Number(/krikbuzz_ball_gap_seconds_count (\d+)/.exec(text)![1])).toBeGreaterThan(0);
    expect(text).toContain('nodejs_eventloop_lag_max_seconds');
    c.forEach((x) => x.ws.close());
    for (let i = 0; i < 50 && (await fans()) !== before; i++) await wait(20);
    expect(await fans()).toBe(before);
  });

  it('auth: signup, login, duplicates, wrong password, forged role', async () => {
    const e = email('user');
    const up = await api('POST', '/api/auth/signup', { email: e, password: 'password123', name: 'A', role: 'admin' });
    expect(up.status).toBe(201);
    expect(up.body.user).toMatchObject({ email: e, role: 'fan' });
    expect(JSON.stringify(up.body)).not.toContain('password');
    expect((await api('POST', '/api/auth/signup', { email: e.toUpperCase(), password: 'password123', name: 'A' })).status).toBe(409);
    expect((await api('POST', '/api/auth/login', { email: e, password: 'password123' })).body.token).toBeTruthy();
    expect((await api('POST', '/api/auth/login', { email: e, password: 'wrong-password' })).status).toBe(401);
    expect((await api('POST', '/api/auth/signup', { email: 'nope', password: 'x', name: '' })).status).toBe(400);
  });

  it('simulate is admin only', async () => {
    expect((await api('POST', '/api/matches/demo/simulate', {})).status).toBe(401);
    expect((await api('POST', '/api/matches/demo/simulate', {}, 'garbage')).status).toBe(401);
    expect((await api('POST', '/api/matches/demo/simulate', {}, fan)).status).toBe(403);
    if (remote) return;
    const admin = (await api('POST', '/api/auth/login', { email: 'admin@example.com', password: 'admin-password' })).body.token;
    expect((await api('POST', '/api/matches/demo/simulate', {}, admin)).status).toBe(200);
    expect((await api('POST', '/api/matches/delhi-kolkata/simulate', {}, admin)).body.started).toBe(true);
    const l = listen(0, 'delhi-kolkata');
    await l.until(() => l.seqs().length >= 2);
    l.ws.close();
  });

  it.skipIf(!!remote)('admin creates a match with a chosen XI, pauses and resumes it', async () => {
    const admin = (await api('POST', '/api/auth/login', { email: 'admin@example.com', password: 'admin-password' })).body.token;
    const letters = 'ABCDEFGHIJK'.split('');
    const body = {
      teams: [{ name: 'Pune Panthers', short: 'pun', players: letters.map((l) => `Player ${l}`) }, { name: 'Goa Gulls', short: 'GOA', players: letters.map((l) => `Gull ${l}`) }],
      venue: 'Test Ground', oversLimit: 5, start: true,
    };
    expect((await api('POST', '/api/matches', body)).status).toBe(401);
    expect((await api('POST', '/api/matches', body, fan)).status).toBe(403);
    const short = structuredClone(body);
    short.teams[0].players.pop();
    expect((await api('POST', '/api/matches', short, admin)).status).toBe(400);
    const twice = structuredClone(body);
    twice.teams[1].players[0] = 'Player A';
    expect((await api('POST', '/api/matches', twice, admin)).status).toBe(400);

    const made = await api('POST', '/api/matches', body, admin);
    expect(made.status).toBe(201);
    const path = `/api/matches/${made.body.match.id}`;
    const l = listen(0, made.body.match.id);
    await l.until(() => l.seqs().length >= 2);
    const ball = l.msgs.find((m) => m.type === 'ball');
    expect([ball.batter, ball.nonStriker]).toEqual(['Player A', 'Player B']);

    expect((await api('POST', `${path}/pause`, {}, fan)).status).toBe(403);
    expect((await api('POST', '/api/matches/demo/pause', {}, admin)).status).toBe(409);
    const at = (await api('POST', `${path}/pause`, {}, admin)).body.match;
    expect(at.running).toBe(false);
    await wait(800);
    expect((await api('GET', path)).body.match.lastSeq).toBe(at.lastSeq);
    await api('POST', `${path}/simulate`, {}, admin);
    await l.until(() => l.seqs().at(-1)! > at.lastSeq);
    expect(consecutive(l.seqs())).toBe(true);
    l.ws.close();
  });

  it('matches and balls', async () => {
    expect((await api('GET', '/api/matches')).body.matches.some((m: any) => m.id === 'demo')).toBe(true);
    const all = (await api('GET', '/api/matches/demo/balls?since=0')).body.balls;
    expect(consecutive(all.map((b: any) => b.seq))).toBe(true);
    const mid = all[Math.floor(all.length / 2)].seq;
    expect((await api('GET', `/api/matches/demo/balls?since=${mid}`)).body.balls[0].seq).toBe(mid + 1);
    expect((await api('GET', '/api/matches/nope/balls')).status).toBe(404);
    expect((await api('GET', '/api/matches/demo/balls?since=abc')).status).toBe(400);
  });

  it('50 fans get every ball, in order, within a second', async () => {
    const fans = Array.from({ length: 50 }, () => listen());
    await Promise.all(fans.map((f) => f.until(() => f.ws.readyState === WebSocket.OPEN)));
    const late: number[] = [];
    const first = new Map<number, number>();
    for (const f of fans) f.ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.type === 'ball') {
      // Against a remote server the two clocks differ, so measure from the first fan to get the ball.
      if (!first.has(m.seq)) first.set(m.seq, Date.now());
      late.push(Date.now() - (remote ? first.get(m.seq)! : m.ts));
    } });
    await Promise.all(fans.map((f) => f.until(() => f.seqs().length >= 8, 40_000)));
    for (const f of fans) { expect(consecutive(f.seqs())).toBe(true); f.ws.close(); }
    expect(Math.max(...late)).toBeLessThan(1000);
  }, 50_000);

  it('a reconnecting fan gets every missed ball before the live ones', async () => {
    const a = listen();
    await a.until(() => a.seqs().length >= 2);
    a.ws.close();
    const last = a.seqs().at(-1)!;
    await wait(remote ? 6000 : 1500);
    const crowd = Array.from({ length: 20 }, () => listen(last));
    for (const b of crowd) {
      await b.until(() => b.seqs().length >= 6, 30_000);
      expect(b.seqs()[0]).toBe(last + 1);
      expect(consecutive(b.seqs())).toBe(true);
      b.ws.close();
    }
  }, 40_000);

  it('predictions: only the next over, once per fan, then scored', async () => {
    const path = '/api/matches/demo/predictions';
    const open = async () => (await api('GET', '/api/matches/demo')).body.match.nextOver;
    expect((await api('POST', path, { innings: 1, over: 1, bucket: '0-5' })).status).toBe(401);
    expect((await api('POST', path, { innings: 1, over: 3, bucket: '7-9' }, fan)).status).toBe(400);

    let slot: any, tries: any[] = [];
    for (let i = 0; i < 5; i++) { // Retried only if the over happened to start between the two requests.
      slot = await open();
      tries = await Promise.all(Array.from({ length: 10 }, () => api('POST', path, { innings: slot.innings, over: slot.over, bucket: '6-10' }, fan)));
      if (tries.some((t) => t.status === 201)) break;
    }
    expect(tries.filter((t) => t.status === 201)).toHaveLength(1);
    expect(tries.filter((t) => t.status === 409)).toHaveLength(9);

    if (slot.over > 1) {
      const locked = await api('POST', path, { innings: slot.innings, over: slot.over - 1, bucket: '0-5' }, fan);
      expect(locked).toMatchObject({ status: 409, body: { code: 'OVER_LOCKED' } });
    }
    let mine: any;
    for (let i = 0; i < 240; i++) {
      [mine] = (await api('GET', `${path}/me`, undefined, fan)).body.predictions;
      if (mine.points !== null) break;
      await wait(250);
    }
    if (mine.actualRuns !== null) {
      const balls = (await api('GET', '/api/matches/demo/balls?since=0')).body.balls.filter((b: any) => b.round === slot.round && b.innings === slot.innings && b.over === slot.over);
      expect(mine.actualRuns).toBe(balls.reduce((t: number, b: any) => t + b.runs, 0));
      expect(mine.points).toBe(mine.actualRuns >= 6 && mine.actualRuns <= 10 ? 10 : 3);
    }
    const lb = (await api('GET', '/api/matches/demo/leaderboard')).body.leaderboard;
    expect(lb.find((r: any) => r.name === 'Test Fan')).toMatchObject({ points: mine.points });
  }, 70_000);

  it('chat: realtime, blocks abuse with 422, limits to 5 per 10 seconds', async () => {
    const t = (await api('POST', '/api/auth/signup', { email: email('chat'), password: 'password123', name: 'Chatter' })).body.token;
    const l = listen();
    await l.until(() => l.ws.readyState === WebSocket.OPEN);
    const text = `What a shot ${Date.now()}`;
    expect((await api('POST', '/api/matches/demo/chat', { text })).status).toBe(401);
    expect((await api('POST', '/api/matches/demo/chat', { text }, t)).status).toBe(201);
    await l.until(() => l.msgs.some((m) => m.type === 'chat' && m.message.text === text), 2000);
    expect((await api('POST', '/api/matches/demo/chat', { text: 'you are a bastard' }, t)).status).toBe(422);
    if (!remote) expect((await api('POST', '/api/matches/demo/chat', { text: 'a subtle insult' }, t)).status).toBe(422);
    const burst = await Promise.all(Array.from({ length: 6 }, (_, i) => api('POST', '/api/matches/demo/chat', { text: `hi ${i}` }, t)));
    expect(burst.filter((r) => r.status === 201)).toHaveLength(remote ? 3 : 2);
    expect(burst.some((r) => r.status === 429)).toBe(true);
    expect((await api('GET', '/api/matches/demo/chat')).body.messages.some((m: any) => m.text.includes('bastard'))).toBe(false);
    l.ws.close();
  });

  it('wicket alerts need a login and a real push service', async () => {
    expect((await api('GET', '/api/push/key')).body.key.length).toBeGreaterThan(80);
    const sub = (endpoint: string) => ({ endpoint, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } });
    const path = '/api/matches/demo/alerts';
    expect((await api('POST', path, sub('https://fcm.googleapis.com/fcm/send/x'))).status).toBe(401);
    for (const bad of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evil.example/?fcm.googleapis.com']) {
      expect((await api('POST', path, sub(bad), fan)).status, bad).toBe(400);
    }
  });

  it('ask: answers from stored data and refuses the rest', async () => {
    const ask = async (question: string) => (await api('POST', '/api/matches/demo/ask', { question }, fan)).body;
    expect((await ask('what will the weather be tomorrow?')).answer).toMatch(/can't answer/);
    if (remote) { expect(await ask('who is the top scorer?')).toMatchObject({ intent: 'top_scorer' }); return; }
    const r = await ask('sabse accha batsman kaun hai abhi?');
    expect(r.intent).toBe('top_scorer');
    expect(r.answer).not.toContain('999');
  });

  it.skipIf(!!remote)('AI commentary arrives after the ball and never carries invented numbers', async () => {
    const l = listen();
    await l.until(() => l.msgs.some((m) => m.type === 'commentary' && m.source === 'ai'), 20_000);
    const c = l.msgs.filter((m) => m.type === 'commentary');
    for (const x of c) {
      expect(l.msgs.findIndex((m) => m.type === 'ball' && m.seq === x.seq)).toBeLessThan(l.msgs.indexOf(x));
      expect(x.text).not.toContain('999');
    }
    l.ws.close();
  }, 25_000);
});
