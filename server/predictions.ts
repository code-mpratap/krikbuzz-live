import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { bucketFor, nextOverSlot, pointsFor } from '../shared/cricket.ts';
import { BUCKETS, type Bucket, type LeaderRow, type MatchState, type OverSlot } from '../shared/types.ts';
import { isDuplicate, rows, tx } from './db.ts';
import { HttpError } from './errors.ts';

export async function predict(matchId: string, userId: number, innings: number, over: number, bucket: Bucket) {
  return tx(async (c) => {
    // FOR SHARE blocks the simulator (FOR UPDATE) until we commit, so the over cannot start between this check and the insert.
    const [found] = await c.query<(RowDataPacket & { state: MatchState; running: number })[]>('SELECT state, running FROM matches WHERE id = ? FOR SHARE', [matchId]);
    if (!found[0]) throw new HttpError(404, 'NO_SUCH_MATCH', 'There is no match with this id.');
    const open = nextOverSlot(found[0].state, !!found[0].running);
    if (!open || open.innings !== innings || open.over !== over) {
      throw new HttpError(409, 'OVER_LOCKED', open
        ? `Predictions are open only for innings ${open.innings}, over ${open.over}.`
        : 'This match is not taking predictions.', { nextOver: open });
    }
    try {
      const [r] = await c.query<any>('INSERT INTO predictions (match_id, round_no, innings, over_no, user_id, bucket) VALUES (?, ?, ?, ?, ?, ?)',
        [matchId, open.round, innings, over, userId, bucket]);
      return { id: r.insertId as number, ...open, bucket, points: null, actualRuns: null };
    } catch (e) {
      if (isDuplicate(e)) throw new HttpError(409, 'ALREADY_PREDICTED', 'You have already predicted this over.');
      throw e;
    }
  });
}

/** Scores every prediction for a finished over, inside the same transaction as its last ball. */
export async function settleOver(c: PoolConnection, matchId: string, o: OverSlot & { runs: number }) {
  const [a, b, d] = BUCKETS.map((x) => pointsFor(x, o.runs));
  await c.query(
    `UPDATE predictions SET actual_runs = ?, points = CASE bucket WHEN '0-5' THEN ? WHEN '6-10' THEN ? ELSE ? END
     WHERE match_id = ? AND round_no = ? AND innings = ? AND over_no = ? AND points IS NULL`,
    [o.runs, a, b, d, matchId, o.round, o.innings, o.over]);
}

/** An innings can end early; predictions for overs that will never be bowled close with 0 points. */
export async function voidUnbowledOvers(c: PoolConnection, matchId: string, last: OverSlot) {
  await c.query('UPDATE predictions SET points = 0 WHERE match_id = ? AND round_no = ? AND innings = ? AND over_no > ? AND points IS NULL',
    [matchId, last.round, last.innings, last.over]);
}

export async function leaderboard(matchId: string): Promise<LeaderRow[]> {
  const r = await rows(
    `SELECT p.user_id, u.name, CAST(COALESCE(SUM(p.points), 0) AS SIGNED) AS points, COUNT(*) AS predictions,
            CAST(COALESCE(SUM(p.points = 10), 0) AS SIGNED) AS correct
     FROM predictions p JOIN users u ON u.id = p.user_id
     WHERE p.match_id = ? GROUP BY p.user_id, u.name
     ORDER BY points DESC, correct DESC, p.user_id LIMIT 50`, [matchId]);
  let rank = 0;
  return r.map((x, i) => {
    if (i === 0 || x.points !== r[i - 1].points) rank = i + 1;
    return { rank, userId: x.user_id, name: x.name, points: x.points, predictions: x.predictions, correct: x.correct };
  });
}

export async function myPredictions(matchId: string, userId: number) {
  const r = await rows('SELECT * FROM predictions WHERE match_id = ? AND user_id = ? ORDER BY id DESC LIMIT 30', [matchId, userId]);
  return r.map((p) => ({
    id: p.id, round: p.round_no, innings: p.innings, over: p.over_no, bucket: p.bucket, points: p.points,
    actualRuns: p.actual_runs, actualBucket: p.actual_runs === null ? null : bucketFor(p.actual_runs),
  }));
}
