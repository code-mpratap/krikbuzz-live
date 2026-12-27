import { register } from 'prom-client';
import type { AdminOverview, FanDashboard } from '../shared/types.ts';
import { rows } from './db.ts';
import { connectedFans } from './metrics.ts';

/** What one fan has done. The id always comes from the login, so a fan can only ever read their own. */
export async function fanDashboard(userId: number): Promise<FanDashboard> {
  const [matches, recent] = await Promise.all([
    rows(`SELECT t.*, m.title FROM (
            SELECT match_id, user_id, CAST(COALESCE(SUM(points), 0) AS SIGNED) AS points, COUNT(points) AS settled,
                   CAST(COALESCE(SUM(points = 10), 0) AS SIGNED) AS correct,
                   RANK() OVER (PARTITION BY match_id ORDER BY COALESCE(SUM(points), 0) DESC) AS place, COUNT(*) OVER (PARTITION BY match_id) AS fans
            FROM predictions GROUP BY match_id, user_id) t
          JOIN matches m ON m.id = t.match_id WHERE t.user_id = ? ORDER BY t.points DESC`, [userId]),
    rows(`SELECT p.id, p.match_id, p.innings, p.over_no, p.bucket, p.actual_runs, p.points, m.title
          FROM predictions p JOIN matches m ON m.id = p.match_id WHERE p.user_id = ? ORDER BY p.id DESC LIMIT 10`, [userId]),
  ]);
  return {
    matches: matches.map((m) => ({ matchId: m.match_id, title: m.title, points: m.points, settled: m.settled, correct: m.correct, place: m.place, fans: m.fans })),
    recent: recent.map((p) => ({ id: p.id, matchId: p.match_id, title: p.title, innings: p.innings, over: p.over_no, bucket: p.bucket, actualRuns: p.actual_runs, points: p.points })),
  };
}

/** The state of the whole app, for admins. Emails are left out: running matches does not need them. */
export async function adminOverview(): Promise<AdminOverview> {
  const [[counts], newest, online, errors] = await Promise.all([
    rows(`SELECT (SELECT COUNT(*) FROM users WHERE role = 'fan') AS fans, (SELECT COUNT(*) FROM users WHERE role = 'admin') AS admins,
                 (SELECT COUNT(*) FROM predictions WHERE created_at > NOW(3) - INTERVAL 1 DAY) AS predictions,
                 (SELECT COUNT(*) FROM chat_messages WHERE created_at > NOW(3) - INTERVAL 1 DAY) AS messages`),
    rows('SELECT id, name, role FROM users ORDER BY id DESC LIMIT 8'),
    connectedFans.get(),
    register.getSingleMetric('krikbuzz_errors_total')?.get(),
  ]);
  const watching = Object.fromEntries(online.values.map((v) => [String(v.labels.match), v.value]));
  return {
    ...(counts as Pick<AdminOverview, 'fans' | 'admins' | 'predictions' | 'messages'>), newest: newest as AdminOverview['newest'],
    watching, errors: (errors?.values ?? []).reduce((t, v) => t + v.value, 0),
  };
}
