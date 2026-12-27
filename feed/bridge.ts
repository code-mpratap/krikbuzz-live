/**
 * Sends a match to the app by itself, so nobody has to fill in the scoring form.
 * A source says what happened (feed/cricsheet.ts is one). This file delivers it: in order, once, with retries and heartbeats.
 */
import type { Team } from '../shared/types.ts';

export interface FeedBall {
  /** Always the same for the same ball, so sending it again after a crash does no harm. */
  id: string;
  innings: number; over: number; ball: number;
  batter: string; nonStriker: string; bowler: string;
  batRuns: number; extraType: 'wide' | 'noball' | 'bye' | 'legbye' | null; extras: number;
  wicket: { kind: string; playerOut: string; fielder: string | null } | null;
  nextBatter: string | null;
}
export interface Source {
  match: { teams: Team[]; venue: string; oversLimit: number };
  /** A live source yields each ball when it happens. A recorded one yields them all, and the bridge sets the pace. */
  balls: AsyncIterable<FeedBall> | Iterable<FeedBall>;
}
export interface Target { url: string; token: string; /** Wait between balls. 0 for a live source. */ everyMs: number; matchId?: string; log?: (line: string) => void }

const HEARTBEAT_MS = 20_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function deliver(source: Source, { url, token, everyMs, matchId, log = console.log }: Target): Promise<string> {
  const post = async (path: string, body: unknown): Promise<any> => {
    for (let attempt = 0; ; attempt++) {
      let problem: string;
      try {
        const res = await fetch(`${url}/api${path}`, {
          method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
        });
        const data = await res.json().catch(() => ({})) as any;
        if (res.ok) return data;
        // Our mistake, not a passing fault: trying again would not help.
        if (res.status < 500 && res.status !== 429) throw Object.assign(new Error(`${res.status} ${data.error ?? ''}`), { final: true });
        problem = String(res.status);
      } catch (e) {
        if ((e as { final?: boolean }).final) throw e;
        problem = (e as Error).message;
      }
      const wait = Math.min(15_000, 500 * 2 ** attempt);
      log(`${problem}. Trying again in ${wait / 1000} s`);
      await sleep(wait);
    }
  };

  const id: string = matchId ?? (await post('/matches', { ...source.match, start: true, feed: true })).match.id;
  log(`Match: ${url}/?match=${id}`);
  const beat = setInterval(() => {
    fetch(`${url}/api/matches/${id}/feed`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: '{"type":"heartbeat"}', signal: AbortSignal.timeout(10_000),
    }).catch(() => {});
  }, HEARTBEAT_MS);
  try {
    for await (const ball of source.balls) {
      const r = await post(`/matches/${id}/feed`, { type: 'ball', ...ball });
      if (r.duplicate) continue; // Sent before a restart: catch up without waiting.
      const m = r.match;
      log(`${ball.over - 1}.${ball.ball} ${m.battingTeam} ${m.score.runs}/${m.score.wickets}${m.result ? `. ${m.result}` : ''}`);
      if (m.status === 'completed') break;
      await sleep(everyMs);
    }
  } finally {
    clearInterval(beat);
  }
  return id;
}
