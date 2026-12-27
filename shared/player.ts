import { buildScorecard } from './cricket.ts';
import type { Ball } from './types.ts';

/** Everything one player has done in these balls. A part is null until the player has batted, bowled or fielded. */
export function playerIn(balls: Ball[], name: string) {
  const cards = buildScorecard(balls);
  const batting = cards.flatMap((c) => c.batting).find((b) => b.name === name) ?? null;
  const bowling = cards.flatMap((c) => c.bowling).find((b) => b.name === name) ?? null;
  const faced = balls.filter((b) => b.batter === name);
  const bowled = balls.filter((b) => b.bowler === name);

  const bowlers = new Map<string, { name: string; runs: number; balls: number; out: boolean }>();
  for (const b of faced) {
    const v = bowlers.get(b.bowler) ?? { name: b.bowler, runs: 0, balls: 0, out: false };
    v.runs += b.batRuns;
    if (b.extraType !== 'wide') v.balls++;
    if (b.wicket?.playerOut === name && b.wicket.kind !== 'run out') v.out = true;
    bowlers.set(b.bowler, v);
  }
  const fielding = balls.filter((b) => b.wicket?.fielder === name).map((b) => ({ kind: b.wicket!.kind, playerOut: b.wicket!.playerOut }));
  return {
    batting: batting && { ...batting, faced, dots: faced.filter((b) => b.batRuns === 0 && b.extraType !== 'wide').length, against: [...bowlers.values()] },
    bowling: bowling && {
      ...bowling, bowled,
      dots: bowled.filter((b) => b.legal && b.runs === 0).length,
      victims: bowled.filter((b) => b.wicket && b.wicket.kind !== 'run out').map((b) => ({ kind: b.wicket!.kind, name: b.wicket!.playerOut })),
    },
    fielding: fielding.length ? fielding : null,
  };
}
