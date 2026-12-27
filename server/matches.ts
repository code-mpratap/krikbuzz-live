import { randomBytes } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { battingIndex, nextOverSlot, oversText, runRate } from '../shared/cricket.ts';
import { initialState, step, type Step } from '../shared/engine.ts';
import { CHARGERS, COMETS, FALCONS, FORTS, METEORS, NAWABS, RHINOS, TIDES } from '../shared/teams.ts';
import type { Ball, MatchState, MatchView, Team } from '../shared/types.ts';
import { publish } from './bus.ts';
import { config } from './config.ts';
import { rows, run, tx } from './db.ts';
import { HttpError } from './errors.ts';
import { leaderboard, settleOver, voidUnbowledOvers } from './predictions.ts';

export interface MatchRow {
  id: string; title: string; venue: string; teams: Team[]; state: MatchState;
  running: number; last_seq: number; round_start_seq: number; next_ball_at: number; feed_at: number;
}

export async function seedMatches() {
  const seed = (id: string, title: string, venue: string, teams: Team[], loop: boolean, running: boolean) =>
    run('INSERT IGNORE INTO matches (id, title, venue, teams, state, running) VALUES (?, ?, ?, ?, ?, ?)',
      [id, title, venue, JSON.stringify(teams), JSON.stringify(initialState(teams, { oversLimit: 20, loop })), running]);
  await seed('demo', 'Mumbai Meteors vs Chennai Comets', 'Marine Drive Oval', [METEORS, COMETS], true, true);
  await seed('bengaluru-hyderabad', 'Bengaluru Chargers vs Hyderabad Falcons', 'Cubbon Park Stadium', [CHARGERS, FALCONS], true, true);
  await seed('jaipur-lucknow', 'Jaipur Forts vs Lucknow Nawabs', 'Amber Road Ground', [FORTS, NAWABS], true, true);
  await seed('delhi-kolkata', 'Delhi Rhinos vs Kolkata Tides', 'Yamuna Bank Stadium', [RHINOS, TIDES], false, false);
  await run("UPDATE matches SET running = 1 WHERE id = 'demo'");
}

export function toView(m: MatchRow): MatchView {
  const s = m.state;
  const bi = battingIndex(s);
  return {
    id: m.id, title: m.title, venue: m.venue, teams: m.teams, oversLimit: s.oversLimit, running: !!m.running,
    status: s.status === 'finished' ? 'completed' : m.last_seq === 0 && !m.running ? 'upcoming' : s.status,
    round: s.round, innings: s.innings, lastSeq: m.last_seq, roundStartSeq: m.round_start_seq,
    battingTeam: m.teams[bi].name, bowlingTeam: m.teams[1 - bi].name,
    score: { runs: s.inn.runs, wickets: s.inn.wickets, overs: oversText(s.inn.legal), runRate: runRate(s.inn.runs, s.inn.legal) },
    striker: s.inn.striker, nonStriker: s.inn.nonStriker, bowler: s.inn.bowler,
    firstInnings: s.firstInnings && { runs: s.firstInnings.runs, wickets: s.firstInnings.wickets, overs: oversText(s.firstInnings.legal) },
    target: s.target, result: s.result, nextOver: nextOverSlot(s, !!m.running),
    feed: s.feed ? { quietMs: Math.max(0, Date.now() - m.feed_at) } : null, revision: s.revision ?? 0,
  };
}

export const listMatches = async () => (await rows<MatchRow>("SELECT * FROM matches ORDER BY id = 'demo' DESC, running DESC, id")).map(toView);
export async function getMatchRow(id: string): Promise<MatchRow> {
  const [m] = await rows<MatchRow>('SELECT * FROM matches WHERE id = ?', [id]);
  if (!m) throw new HttpError(404, 'NO_SUCH_MATCH', 'There is no match with this id.');
  return m;
}

export const toBall = (r: any): Ball => ({
  type: 'ball', seq: r.seq, matchId: r.match_id, round: r.round_no, innings: r.innings, over: r.over_no, ballInOver: r.ball_in_over,
  legal: !!r.legal, battingTeam: r.batting_team, batter: r.batter, nonStriker: r.non_striker, bowler: r.bowler,
  batRuns: r.bat_runs, extras: r.extras, extraType: r.extra_type, runs: r.bat_runs + r.extras,
  wicket: r.wicket_kind ? { kind: r.wicket_kind, playerOut: r.player_out, fielder: r.fielder } : null,
  shot: r.shot, zone: r.zone,
  score: { runs: r.total_runs, wickets: r.total_wickets, legalBalls: r.total_legal, overs: oversText(r.total_legal), runRate: runRate(r.total_runs, r.total_legal), target: r.target },
  commentary: r.commentary, commentaryHi: r.commentary_hi, ts: r.ts,
});

export async function ballsSince(matchId: string, since: number, limit?: number): Promise<Ball[]> {
  const sql = 'SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq' + (limit ? ' LIMIT ?' : '');
  return (await rows(sql, limit ? [matchId, since, limit] : [matchId, since])).map(toBall);
}
export const roundBalls = async (matchId: string, round: number) =>
  (await rows('SELECT * FROM balls WHERE match_id = ? AND round_no = ? ORDER BY seq', [matchId, round])).map(toBall);

type NewBall = Omit<Ball, 'seq' | 'matchId' | 'ts' | 'commentary' | 'commentaryHi'>;
export const ballColumns = (b: NewBall) => ({
  round_no: b.round, innings: b.innings, over_no: b.over, ball_in_over: b.ballInOver, legal: b.legal,
  batting_team: b.battingTeam, batter: b.batter, non_striker: b.nonStriker, bowler: b.bowler, bat_runs: b.batRuns, extras: b.extras,
  extra_type: b.extraType, wicket_kind: b.wicket?.kind ?? null, player_out: b.wicket?.playerOut ?? null, fielder: b.wicket?.fielder ?? null,
  shot: b.shot, zone: b.zone, total_runs: b.score.runs, total_wickets: b.score.wickets, total_legal: b.score.legalBalls, target: b.score.target,
});
export const insertBall = (c: PoolConnection, matchId: string, seq: number, ts: number, b: NewBall, commentary: string | null = null, commentaryHi: string | null = null) =>
  c.query('INSERT INTO balls SET ?', [{ match_id: matchId, seq, ts, commentary, commentary_hi: commentaryHi, ...ballColumns(b) }]);

type Hooks = { onBall: (b: Ball) => void; onCorrection: (b: Ball, newWicket: boolean) => void; onInningsEnd: (matchId: string, round: number, innings: number) => void };

/**
 * Bowls the next ball if it is due. Returns the wait before the next one, or null when the match has stopped.
 * The row lock makes this safe on any number of instances: whoever gets the lock first bowls, the rest see it is not due.
 */
async function tick(matchId: string): Promise<number | null> {
  const done = await tx(async (c) => {
    const [found] = await c.query<(RowDataPacket & MatchRow & { now_ms: number })[]>(
      'SELECT *, CAST(UNIX_TIMESTAMP(NOW(3)) * 1000 AS SIGNED) AS now_ms FROM matches WHERE id = ? FOR UPDATE', [matchId]);
    const m = found[0];
    // Real matches get their balls from server/feed.ts.
    if (!m?.running || m.state.feed) return { wait: null };
    if (m.next_ball_at > m.now_ms) return { wait: m.next_ball_at - m.now_ms };

    const r = step(m.state, m.teams, Math.random);
    const b = r.ball;
    const seq = m.last_seq + 1;
    const interval = config.ballIntervalMs;
    // Keep an even beat, but do not rush to catch up after downtime.
    const due = m.now_ms - m.next_ball_at < interval ? m.next_ball_at + interval : m.now_ms + interval;
    m.state = r.state;
    m.last_seq = seq;
    if (r.newRound) m.round_start_seq = seq;
    if (m.round_start_seq === 0) m.round_start_seq = 1;
    m.running = r.state.status === 'finished' && !r.state.loop ? 0 : 1;

    await insertBall(c, matchId, seq, m.now_ms, b);
    await c.query('UPDATE matches SET state = ?, last_seq = ?, round_start_seq = ?, running = ?, next_ball_at = ? WHERE id = ?',
      [JSON.stringify(m.state), seq, m.round_start_seq, m.running, due, matchId]);
    if (r.overDone) await settleOver(c, matchId, r.overDone);
    if (r.inningsDone && r.overDone) await voidUnbowledOvers(c, matchId, r.overDone);

    const ball: Ball = { ...b, seq, matchId, ts: m.now_ms, commentary: null, commentaryHi: null };
    return { wait: m.running ? due - m.now_ms : null, ball, view: toView(m), overDone: r.overDone, inningsDone: r.inningsDone };
  });

  if (done.ball) broadcastBall(done.ball, done.view, done.overDone, done.inningsDone);
  return done.wait;
}

/** Call after the ball is committed. */
export function broadcastBall(ball: Ball, view: MatchView, overDone: Step['overDone'], inningsDone: Step['inningsDone']) {
  publish(ball.matchId, { ...ball, match: view });
  hooks.onBall(ball);
  if (inningsDone) hooks.onInningsEnd(ball.matchId, inningsDone.round, inningsDone.innings);
  if (overDone) {
    publish(ball.matchId, { type: 'over_result', ...overDone });
    publishLeaderboard(ball.matchId);
  }
}
export const publishLeaderboard = (matchId: string) =>
  void leaderboard(matchId).then((lb) => publish(matchId, { type: 'leaderboard', leaderboard: lb })).catch((e) => console.error('leaderboard:', e.message));

const loops = new Map<string, NodeJS.Timeout | null>();
export let hooks: Hooks = { onBall: () => {}, onCorrection: () => {}, onInningsEnd: () => {} };
export const setHooks = (h: Hooks) => { hooks = h; };

export function runMatch(matchId: string) {
  if (loops.has(matchId)) return;
  const next = async () => {
    let wait: number | null;
    try {
      wait = await tick(matchId);
    } catch (e) {
      console.error(`tick ${matchId}:`, (e as Error).message);
      wait = 500;
    }
    if (!loops.has(matchId)) return;
    if (wait === null) loops.delete(matchId);
    else loops.set(matchId, setTimeout(next, Math.max(5, wait)));
  };
  loops.set(matchId, null);
  void next();
}
export async function resumeMatches() {
  for (const m of await rows('SELECT id FROM matches WHERE running = 1')) runMatch(m.id);
}
export function stopMatches() {
  for (const t of loops.values()) if (t) clearTimeout(t);
  loops.clear();
}

/** Admin: start a match. A live match is left alone; a completed one starts a new round. */
export async function simulate(matchId: string) {
  const { state } = await getMatchRow(matchId);
  if (state.feed && state.status === 'finished') throw new HttpError(409, 'MATCH_OVER', 'This match is over. Create a new one to score another.');
  const r = await run('UPDATE matches SET running = 1, feed_at = ? WHERE id = ? AND running = 0', [Date.now(), matchId]);
  runMatch(matchId);
  return { started: r.affectedRows > 0, match: await announce(matchId) };
}

/** Tells everyone watching about a change that is not a ball. */
async function announce(matchId: string) {
  const match = toView(await getMatchRow(matchId));
  publish(matchId, { type: 'snapshot', match });
  return match;
}

/** Admin: pause play. Starting the match again continues from the same ball. */
export async function pause(matchId: string) {
  if (matchId === 'demo') throw new HttpError(409, 'ALWAYS_LIVE', 'The demo match is always live and cannot be paused.');
  await getMatchRow(matchId);
  await run('UPDATE matches SET running = 0 WHERE id = ?', [matchId]);
  return { match: await announce(matchId) };
}

const MAX_RUNNING = 12;

/** Admin: create a match from two elevens. The first team bats first. */
export async function createMatch(input: { teams: Team[]; venue: string; oversLimit: number; start: boolean; feed: boolean }) {
  const { teams, venue, oversLimit, start, feed } = input;
  if (start) {
    const [{ n }] = await rows('SELECT COUNT(*) AS n FROM matches WHERE running = 1');
    if (n >= MAX_RUNNING) throw new HttpError(409, 'TOO_MANY_LIVE', `${MAX_RUNNING} matches are already live. Pause one first, or create this one without starting it.`);
  }
  const id = `${teams.map((t) => t.short.toLowerCase()).join('-')}-${randomBytes(3).toString('hex')}`;
  await run('INSERT INTO matches (id, title, venue, teams, state, running, feed_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, `${teams[0].name} vs ${teams[1].name}`, venue, JSON.stringify(teams), JSON.stringify(initialState(teams, { oversLimit, loop: false, feed })), start, Date.now()]);
  if (start) runMatch(id);
  return toView(await getMatchRow(id));
}

/** The demo never stops, so finished rounds are removed: balls after a few hours, predictions after a day. */
export async function prune() {
  const cutoff = Date.now() - config.ballRetentionHours * 3_600_000;
  for (const m of await rows<MatchRow>('SELECT * FROM matches')) {
    let n: number;
    do n = (await run('DELETE FROM balls WHERE match_id = ? AND round_no < ? AND ts < ? ORDER BY seq LIMIT 5000', [m.id, m.state.round, cutoff])).affectedRows; while (n === 5000);
    await run('DELETE FROM predictions WHERE match_id = ? AND round_no < ? AND created_at < NOW(3) - INTERVAL 24 HOUR', [m.id, m.state.round]);
    await run('DELETE FROM innings_summaries WHERE match_id = ? AND round_no < ?', [m.id, m.state.round - 200]);
  }
}
