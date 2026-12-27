import { expect, it } from 'vitest';
import { buildScorecard } from '../shared/cricket.ts';
import { initialState, seededRng, step } from '../shared/engine.ts';
import { playerIn } from '../shared/player.ts';
import { COMETS, METEORS } from '../shared/teams.ts';
import type { Ball } from '../shared/types.ts';

const teams = [METEORS, COMETS];
/** One whole match, as the simulator plays it. */
function matchOf(seed: number) {
  const rng = seededRng(seed), balls: Ball[] = [];
  let s = initialState(teams, { oversLimit: 20, loop: false });
  while (s.status !== 'finished') {
    const r = step(s, teams, rng);
    s = r.state;
    if (r.ball) balls.push({ ...r.ball, seq: balls.length + 1, matchId: 'x', commentary: null, ts: 0 });
  }
  return balls;
}

it('adds up to the scorecard for every player', () => {
  for (const seed of [1, 2, 3]) {
    const balls = matchOf(seed);
    expect(balls.length).toBeGreaterThan(100);
    const cards = buildScorecard(balls);
    for (const name of teams.flatMap((t) => t.players)) {
      const p = playerIn(balls, name);
      const bat = cards.flatMap((c) => c.batting).find((b) => b.name === name);
      const bowl = cards.flatMap((c) => c.bowling).find((b) => b.name === name);
      expect(p.batting?.runs).toBe(bat?.runs);
      if (p.batting) {
        expect(p.batting.against.reduce((t, v) => t + v.runs, 0)).toBe(bat!.runs);
        expect(p.batting.against.reduce((t, v) => t + v.balls, 0)).toBe(bat!.balls);
      }
      expect(p.bowling?.victims.length).toBe(bowl?.wickets);
    }
    const taken = teams.flatMap((t) => t.players).reduce((n, name) => n + (playerIn(balls, name).fielding?.length ?? 0), 0);
    expect(taken).toBe(balls.filter((b) => b.wicket?.fielder).length);
  }
});

it('says nothing for a player who has done nothing', () => {
  expect(playerIn([], METEORS.players[0])).toEqual({ batting: null, bowling: null, fielding: null });
});
