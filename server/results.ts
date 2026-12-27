import { buildScorecard, oversText, playerOfTheMatch, resultText } from '../shared/cricket.ts';
import type { MatchResult, MatchView } from '../shared/types.ts';
import { listMatches, roundBalls } from './matches.ts';

/** A finished round never changes unless a ball is corrected, so each is worked out once. */
const known = new Map<string, { key: string; result: Promise<MatchResult | null> }>();

async function workOut(m: MatchView, round: number): Promise<MatchResult | null> {
  const balls = await roundBalls(m.id, round);
  const [first, second] = buildScorecard(balls);
  // Old balls are deleted after a few hours. Part of a match must not be shown as all of it.
  if (!second || balls[0].innings !== 1 || balls[0].over !== 1) return null;
  const over = second.runs > first.runs || second.wickets === 10 || second.legal >= m.oversLimit * 6;
  if (!over) return null;
  return {
    matchId: m.id, round, title: m.title, venue: m.venue,
    innings: [first, second].map((c) => ({ team: c.team, runs: c.runs, wickets: c.wickets, overs: oversText(c.legal) })),
    result: resultText(first, second), player: playerOfTheMatch([first, second]),
  };
}

/** The last finished match of each fixture. The simulated ones start again at once, so there it is the round before. */
export async function recentResults(): Promise<MatchResult[]> {
  const all = await Promise.all((await listMatches()).map((m) => {
    const round = m.status === 'completed' ? m.round : m.round - 1;
    if (round < 1) return null;
    const key = `${round}:${m.revision}`;
    const have = known.get(m.id);
    if (have?.key === key) return have.result;
    const result = workOut(m, round);
    known.set(m.id, { key, result });
    result.catch(() => known.delete(m.id));
    return result;
  }));
  return all.filter((r) => r !== null);
}
