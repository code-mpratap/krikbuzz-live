import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { log } from './log.ts';
import { WebSocket, WebSocketServer } from 'ws';
import type { Ball, MatchView } from '../shared/types.ts';
import { publish, redis, subscribe } from './bus.ts';
import { ballDelivery, connectedFans, recordBallGap } from './metrics.ts';
import { ballsSince, getMatchRow, toView } from './matches.ts';

const PAGE = 500;
const RECENT = 600;
const MAX_BUFFERED = 1_000_000;

interface Fan {
  ws: WebSocket; matchId: string; alive: boolean;
  /** Highest seq sent to this fan. null: they asked for live balls only and none has gone out yet. */
  last: number | null;
  replaying: boolean;
  /** Highest seq announced while a replay was running. */
  seen: number;
}

const rooms = new Map<string, Set<Fan>>();
/** Recent balls in memory, gap-free, so a crowd reconnecting together does not hit the database. */
const recent = new Map<string, Ball[]>();

/** Fans connected to this instance. */
export const hasFans = (matchId: string) => (rooms.get(matchId)?.size ?? 0) > 0;

/** Fans on the other instances, by match. Each instance reports its own every few seconds. */
const instance = randomUUID();
const elsewhere = new Map<string, Map<string, { fans: number; at: number }>>();
const REPORT_MS = 5000;
function watching(matchId: string) {
  let n = rooms.get(matchId)?.size ?? 0;
  for (const o of elsewhere.get(matchId)?.values() ?? []) if (Date.now() - o.at < REPORT_MS * 3) n += o.fans;
  return n;
}

/** Each match's correction count, so memory that missed a correction is not used. */
const revisions = new Map<string, number>();

const send = (f: Fan, data: string, sent?: (e?: Error) => void) => {
  if (f.ws.readyState !== WebSocket.OPEN) return;
  // A fan too slow to keep up is dropped; they reconnect with their last seq and lose nothing.
  if (f.ws.bufferedAmount > MAX_BUFFERED) f.ws.terminate();
  else f.ws.send(data, sent);
};

async function missedBalls(matchId: string, since: number): Promise<Ball[]> {
  const mem = recent.get(matchId);
  if (mem?.length && since >= mem[0].seq - 1) return mem.filter((b) => b.seq > since).slice(0, PAGE);
  return ballsSince(matchId, since, PAGE);
}

/** Sends everything after f.last, in order, then hands over to live. Also repairs any gap in the live stream. */
async function replay(f: Fan) {
  f.replaying = true;
  try {
    while (f.ws.readyState === WebSocket.OPEN) {
      const balls = await missedBalls(f.matchId, f.last!);
      for (const b of balls) { send(f, JSON.stringify(b)); f.last = b.seq; }
      // No await between this check and replaying = false, so no ball can slip in between.
      if (balls.length < PAGE && f.seen <= f.last!) break;
      if (!balls.length) await new Promise((r) => setTimeout(r, 50));
    }
    f.replaying = false;
    send(f, JSON.stringify({ type: 'snapshot', match: toView(await getMatchRow(f.matchId)), watching: watching(f.matchId) }));
  } catch (e) {
    log.error('replay', e);
    f.ws.close(1011, 'replay failed');
  }
}

function onBall(ball: Ball, json: string) {
  const mem = recent.get(ball.matchId) ?? [];
  const live = (ball as Ball & { match?: MatchView }).match;
  if (live && (revisions.get(ball.matchId) ?? live.revision) !== live.revision) mem.length = 0;
  if (live) revisions.set(ball.matchId, live.revision);
  if (mem.length && ball.seq !== mem[mem.length - 1].seq + 1) mem.length = 0;
  // Real balls are 30 to 40 seconds apart, so only the simulator is held to 3 seconds.
  if (mem.length && !live?.feed) recordBallGap(ball.ts - mem[mem.length - 1].ts);
  const { match: _live, watching: _fans, ...stored } = ball as Ball & { match?: unknown; watching?: number };
  mem.push(stored);
  if (mem.length > RECENT) mem.shift();
  recent.set(ball.matchId, mem);

  const sent = (e?: Error) => { if (!e) ballDelivery.observe(Math.max(0, Date.now() - ball.ts) / 1000); };
  for (const f of rooms.get(ball.matchId) ?? []) {
    f.seen = Math.max(f.seen, ball.seq);
    if (f.replaying) continue;
    if (f.last === null || ball.seq === f.last + 1) { f.last = ball.seq; send(f, json, sent); }
    else if (ball.seq > f.last) void replay(f);
  }
}

export function startHub(server: Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false });

  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => {});
    const reject = (line: string) => socket.end(`HTTP/1.1 ${line}\r\nConnection: close\r\n\r\n`);
    try {
      const url = new URL(req.url ?? '', 'http://x');
      if (url.pathname !== '/ws') return reject('404 Not Found');
      const rawSince = url.searchParams.get('since');
      if (rawSince && !/^\d{1,9}$/.test(rawSince)) return reject('400 Bad Request');
      const m = await getMatchRow(url.searchParams.get('matchId') ?? '');
      wss.handleUpgrade(req, socket, head, (ws) => {
        const last = rawSince ? Math.min(Number(rawSince), m.last_seq) : null;
        const fan: Fan = { ws, matchId: m.id, alive: true, last, replaying: false, seen: 0 };
        const room = rooms.get(m.id) ?? new Set<Fan>();
        rooms.set(m.id, room.add(fan));
        connectedFans.set({ match: m.id }, room.size);
        ws.on('pong', () => { fan.alive = true; });
        ws.on('error', () => {});
        ws.on('close', () => { room.delete(fan); connectedFans.set({ match: m.id }, room.size); });
        if (last === null) send(fan, JSON.stringify({ type: 'snapshot', match: toView(m), watching: watching(m.id) }));
        else void replay(fan);
      });
    } catch (e) {
      reject((e as { status?: number }).status === 404 ? '404 Not Found' : '500 Internal Server Error');
    }
  });

  subscribe(({ matchId, msg }) => {
    if (msg.type === 'fans_here') {
      if (msg.instance !== instance) elsewhere.set(matchId, (elsewhere.get(matchId) ?? new Map()).set(msg.instance as string, { fans: msg.fans as number, at: Date.now() }));
      return;
    }
    // Sent along with each ball, so the count costs no messages of its own.
    const json = JSON.stringify(msg.type === 'ball' || msg.type === 'snapshot' ? { ...msg, watching: watching(matchId) } : msg);
    if (msg.type === 'ball') return onBall(msg as unknown as Ball, json);
    if (msg.type === 'correction') {
      const fixed = new Map((msg.balls as Ball[]).map((b) => [b.seq, b]));
      recent.set(matchId, (recent.get(matchId) ?? []).map((b) => fixed.get(b.seq) ?? b));
      revisions.set(matchId, (msg.match as MatchView).revision);
    }
    if (msg.type === 'commentary') {
      const b = recent.get(matchId)?.find((x) => x.seq === msg.seq);
      if (b) Object.assign(b, { commentary: msg.text, commentaryHi: msg.textHi });
    }
    for (const f of rooms.get(matchId) ?? []) send(f, json);
  });

  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) for (const f of room) {
      if (!f.alive) { f.ws.terminate(); continue; }
      f.alive = false;
      f.ws.ping();
    }
  }, 25_000);
  const report = redis && setInterval(() => { for (const [id, room] of rooms) publish(id, { type: 'fans_here', instance, fans: room.size }); }, REPORT_MS);
  return () => {
    clearInterval(heartbeat);
    if (report) clearInterval(report);
    for (const room of rooms.values()) for (const f of room) f.ws.close(1001, 'server restarting');
  };
}
