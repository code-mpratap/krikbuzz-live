import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { battingIndex } from '../shared/cricket.ts';
import { initialState, SHOT_ZONES, SHOTS, situationOf, step, type Outcome, type Step } from '../shared/engine.ts';
import type { Ball, MatchState, Team } from '../shared/types.ts';
import type { FeedBallInput, FeedMessage } from './app.ts';
import { publish } from './bus.ts';
import { run, tx } from './db.ts';
import { HttpError } from './errors.ts';
import { ballColumns, broadcastBall, getMatchRow, hooks, insertBall, publishLeaderboard, toBall, toView, type MatchRow } from './matches.ts';
import { settleOver, voidUnbowledOvers } from './predictions.ts';

/**
 * Real matches. A scorer at the ground or a data company sends each ball as it happens, so the screen moves at the pace
 * of the match and there is no timer. The score is never sent to us: it is worked out here from the balls.
 */
export async function receive(matchId: string, msg: FeedMessage) {
  if (msg.type !== 'heartbeat' && msg.shot && msg.zone && SHOT_ZONES[msg.shot] && !SHOT_ZONES[msg.shot].includes(msg.zone)) {
    throw invalid(`A ${msg.shot} does not go to ${msg.zone}. Choose ${SHOT_ZONES[msg.shot].join(' or ')}.`);
  }
  if (msg.type === 'ball') return addBall(matchId, msg);
  if (msg.type === 'correction') return correctBall(matchId, msg);
  const m = await getMatchRow(matchId);
  mustBeFeed(m);
  await run('UPDATE matches SET feed_at = ? WHERE id = ?', [Date.now(), matchId]);
  publish(matchId, { type: 'feed', quietMs: 0 });
  return { ok: true };
}

const invalid = (message: string) => new HttpError(422, 'IMPOSSIBLE_BALL', message);
function mustBeFeed(m: MatchRow) {
  if (!m.state.feed) throw new HttpError(409, 'NOT_A_REAL_MATCH', 'This match is run by the simulator and does not take balls from outside.');
}

async function lock(c: PoolConnection, matchId: string): Promise<MatchRow> {
  const [found] = await c.query<(RowDataPacket & MatchRow)[]>('SELECT * FROM matches WHERE id = ? FOR UPDATE', [matchId]);
  if (!found[0]) throw new HttpError(404, 'NO_SUCH_MATCH', 'There is no match with this id.');
  mustBeFeed(found[0]);
  return found[0];
}
async function seenBefore(c: PoolConnection, matchId: string, eventId: string): Promise<number | null> {
  const [r] = await c.query<RowDataPacket[]>('SELECT seq FROM feed_events WHERE match_id = ? AND event_id = ?', [matchId, eventId]);
  return r[0]?.seq ?? null;
}

/** The ball that must come next. */
export function expectedBall(s: MatchState) {
  return s.status === 'innings_break' ? { innings: 2, over: 1, ball: 1 }
    : { innings: s.innings, over: Math.floor(s.inn.legal / 6) + 1, ball: (s.inn.legal % 6) + 1 };
}

/** Checks a reported ball against the match so far and turns it into something the engine can apply. */
export function outcomeOf(b: FeedBallInput, s: MatchState, teams: Team[]): Outcome {
  const second = s.status === 'innings_break';
  const bi = battingIndex(second ? { battingFirst: s.battingFirst, innings: 2 } : s);
  const batting = teams[bi], bowling = teams[1 - bi];
  const out = second ? [] : s.inn.dismissed ?? [];
  if (b.batter === b.nonStriker) throw invalid('The two batters must be different.');
  for (const p of [b.batter, b.nonStriker]) {
    if (!batting.players.includes(p)) throw invalid(`${p} is not in the ${batting.name} eleven.`);
    if (out.includes(p)) throw invalid(`${p} is already out.`);
  }
  if (!bowling.players.includes(b.bowler)) throw invalid(`${b.bowler} is not in the ${bowling.name} eleven.`);

  const x = b.extraType;
  if (!x && b.extras) throw invalid('Say what kind of extras these are.');
  if (x && !b.extras) throw invalid('Extras need at least 1 run.');
  if (x && x !== 'noball' && b.batRuns) throw invalid('Runs off the bat cannot be combined with a wide, bye or leg bye.');
  const w = b.wicket;
  if (w) {
    if (![b.batter, b.nonStriker].includes(w.playerOut)) throw invalid(`${w.playerOut} is not batting.`);
    if (w.kind !== 'run out') {
      if (w.playerOut !== b.batter) throw invalid('Only a run out can dismiss the batter at the other end.');
      if (b.batRuns || x === 'noball' || x === 'bye' || x === 'legbye' || (x === 'wide' && w.kind !== 'stumped')) throw invalid(`A batter cannot be ${w.kind} on this ball.`);
    }
    if (['caught', 'stumped', 'run out'].includes(w.kind) && !w.fielder) throw invalid('Name the fielder.');
  }
  if (b.nextBatter) {
    if (!w) throw invalid('A new batter only comes in after a wicket.');
    if (!batting.players.includes(b.nextBatter) || [...out, b.batter, b.nonStriker].includes(b.nextBatter)) throw invalid(`${b.nextBatter} cannot come in now.`);
  }
  const how = situationOf({ batRuns: b.batRuns, extraType: x, wicket: w });
  if (b.shot && !SHOTS[how]?.includes(b.shot)) throw invalid(`"${b.shot}" does not fit this ball.`);
  return {
    batRuns: b.batRuns, extraType: x, extras: b.extras, wicket: w?.kind ?? null, shot: b.shot ?? '', zone: b.zone ?? '',
    people: { batter: b.batter, nonStriker: b.nonStriker, bowler: b.bowler, playerOut: w?.playerOut ?? null, fielder: w?.fielder ?? null, nextBatter: b.nextBatter },
  };
}

async function settle(c: PoolConnection, matchId: string, r: Step) {
  if (!r.overDone) return;
  await settleOver(c, matchId, r.overDone);
  if (r.inningsDone) await voidUnbowledOvers(c, matchId, r.overDone);
}

async function addBall(matchId: string, msg: Extract<FeedMessage, { type: 'ball' }>) {
  const done = await tx(async (c) => {
    const m = await lock(c, matchId);
    const before = await seenBefore(c, matchId, msg.id);
    if (before !== null) return { seq: before };
    if (m.state.status === 'finished') throw new HttpError(409, 'MATCH_OVER', 'This match is over.');
    if (!m.running) throw new HttpError(409, 'NOT_STARTED', 'Start the match first.');
    const expected = expectedBall(m.state);
    // Optional, but it is how a missed or out-of-order message is noticed.
    if ((['innings', 'over', 'ball'] as const).some((k) => msg[k] !== undefined && msg[k] !== expected[k])) {
      throw new HttpError(409, 'OUT_OF_ORDER', `The next ball must be innings ${expected.innings}, over ${expected.over}, ball ${expected.ball}.`, { expected });
    }
    const r = step(m.state, m.teams, Math.random, outcomeOf(msg, m.state, m.teams));
    const seq = m.last_seq + 1;
    const ts = Date.now();
    m.state = r.state;
    m.last_seq = seq;
    m.round_start_seq ||= 1;
    m.running = r.state.status === 'finished' ? 0 : 1;
    m.feed_at = ts;
    await insertBall(c, matchId, seq, ts, r.ball, msg.text, msg.textHi);
    await c.query('INSERT INTO feed_events (match_id, event_id, seq) VALUES (?, ?, ?)', [matchId, msg.id, seq]);
    await c.query('UPDATE matches SET state = ?, last_seq = ?, round_start_seq = ?, running = ?, feed_at = ? WHERE id = ?',
      [JSON.stringify(m.state), seq, m.round_start_seq, m.running, ts, matchId]);
    await settle(c, matchId, r);
    const ball: Ball = { ...r.ball, seq, matchId, ts, commentary: msg.text, commentaryHi: msg.textHi };
    return { seq, ball, view: toView(m), r };
  });
  if (!done.ball) return { seq: done.seq, duplicate: true };
  broadcastBall(done.ball, done.view, done.r.overDone, done.r.inningsDone);
  return { seq: done.seq, duplicate: false, match: done.view };
}

const asInput = (b: Ball): FeedBallInput => ({
  batter: b.batter, nonStriker: b.nonStriker, bowler: b.bowler, batRuns: b.batRuns, extraType: b.extraType, extras: b.extras,
  wicket: b.wicket, nextBatter: null, shot: b.shot || null, zone: b.zone || null, text: null, textHi: null,
});

/**
 * An umpire's review can change a ball that everyone has already seen. The ball keeps its seq, and everything after it
 * (score, overs, scorecard, prediction points) is worked out again from the start of the match.
 */
async function correctBall(matchId: string, msg: Extract<FeedMessage, { type: 'correction' }>) {
  const done = await tx(async (c) => {
    const m = await lock(c, matchId);
    const before = await seenBefore(c, matchId, msg.id);
    if (before !== null) return { seq: before };
    const seq = msg.seq ?? await seenBefore(c, matchId, msg.replaces!);
    const [stored] = await c.query<RowDataPacket[]>('SELECT * FROM balls WHERE match_id = ? ORDER BY seq', [matchId]);
    const old = stored.map(toBall);
    const target = old.find((b) => b.seq === seq);
    if (!target) throw new HttpError(404, 'NO_SUCH_BALL', 'There is no such ball to correct.');

    const doesNotFit = () => new HttpError(409, 'CORRECTION_DOES_NOT_FIT', 'The balls after this one would no longer make sense. Correct them first, latest first.');
    let s = initialState(m.teams, { oversLimit: m.state.oversLimit, loop: false, feed: true });
    const changed: Ball[] = [];
    const steps: Step[] = [];
    for (const b of old) {
      if (s.status === 'finished') throw doesNotFit();
      let o: Outcome;
      if (b === target) o = outcomeOf(msg, s, m.teams);
      else try { o = outcomeOf(asInput(b), s, m.teams); } catch { throw doesNotFit(); }
      const r = step(s, m.teams, Math.random, o);
      if (r.ball.innings !== b.innings) throw doesNotFit();
      s = r.state;
      steps.push(r);
      const now: Ball = { ...r.ball, seq: b.seq, matchId, ts: b.ts, commentary: b === target ? msg.text : b.commentary, commentaryHi: b === target ? msg.textHi : b.commentaryHi };
      if (b === target || JSON.stringify(ballColumns(now)) !== JSON.stringify(ballColumns(b))) changed.push(now);
    }
    // An earlier ball does not change who is at the crease now.
    const prev = m.state;
    if (target !== old.at(-1) && s.innings === prev.innings && s.status === prev.status && s.status === 'live') {
      const { striker, nonStriker } = prev.inn;
      if (![striker, nonStriker].some((p) => s.inn.dismissed?.includes(p))) Object.assign(s.inn, { striker, nonStriker });
    }
    s.revision = (prev.revision ?? 0) + 1;
    m.running = s.status === 'finished' ? 0 : prev.status === 'finished' ? 1 : m.running;
    m.state = s;
    m.feed_at = Date.now();

    for (const b of changed) await c.query('UPDATE balls SET ? WHERE match_id = ? AND seq = ?', [{ ...ballColumns(b), commentary: b.commentary, commentary_hi: b.commentaryHi }, matchId, b.seq]);
    await c.query('INSERT INTO feed_events (match_id, event_id, seq) VALUES (?, ?, ?)', [matchId, msg.id, target.seq]);
    await c.query('UPDATE matches SET state = ?, running = ?, feed_at = ? WHERE id = ?', [JSON.stringify(s), m.running, m.feed_at, matchId]);
    await c.query('UPDATE predictions SET points = NULL, actual_runs = NULL WHERE match_id = ?', [matchId]);
    for (const r of steps) await settle(c, matchId, r);
    await c.query('DELETE FROM innings_summaries WHERE match_id = ? AND innings >= ?', [matchId, target.innings]);
    return { seq: target.seq, changed, view: toView(m), steps, innings: target.innings, newWicket: !target.wicket };
  });
  if (!done.changed) return { seq: done.seq, duplicate: true };
  publish(matchId, { type: 'correction', seq: done.seq, balls: done.changed, match: done.view });
  hooks.onCorrection(done.changed.find((b) => b.seq === done.seq)!, done.newWicket);
  for (const { inningsDone: d } of done.steps) if (d && d.innings >= done.innings) hooks.onInningsEnd(matchId, d.round, d.innings);
  publishLeaderboard(matchId);
  return { seq: done.seq, duplicate: false, match: done.view };
}
