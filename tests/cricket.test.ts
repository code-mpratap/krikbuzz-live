import { describe, expect, it } from 'vitest';
import { bucketFor, buildScorecard, nextOverSlot, oversText, playerOfTheMatch, pointsFor, resultText, runRate } from '../shared/cricket.ts';
import { storyOf } from '../shared/story.ts';
import { initialState, seededRng, step, type Outcome } from '../shared/engine.ts';
import { COMETS, METEORS } from '../shared/teams.ts';
import type { Ball, MatchState } from '../shared/types.ts';

const teams = [METEORS, COMETS];
const out = (o: Partial<Outcome>): Outcome => ({ batRuns: 0, extraType: null, extras: 0, wicket: null, shot: 'x', zone: 'cover', ...o });
const play = (s: MatchState, os: Outcome[]) => {
  const rng = seededRng(1);
  const steps = [];
  for (const o of os) { const r = step(s, teams, rng, o); steps.push(r); s = r.state; }
  return { s, steps };
};
const start = (oversLimit = 20, loop = true) => initialState(teams, { oversLimit, loop });

describe('scoring rules', () => {
  it('counts only legal balls in overs', () => {
    const { s } = play(start(), [out({ batRuns: 1 }), out({ extraType: 'wide', extras: 1 }), out({ extraType: 'noball', extras: 1, batRuns: 4 }), out({})]);
    expect(oversText(s.inn.legal)).toBe('0.2');
    expect(s.inn.runs).toBe(7);
  });
  it('rotates strike on odd runs and at the end of the over', () => {
    const [a, b] = METEORS.players;
    expect(play(start(), [out({ batRuns: 1 })]).s.inn.striker).toBe(b);
    expect(play(start(), Array(6).fill(out({}))).s.inn.striker).toBe(b);
    expect(play(start(), [...Array(5).fill(out({})), out({ batRuns: 1 })]).s.inn.striker).toBe(a);
    expect(play(start(), [out({ extraType: 'wide', extras: 1 })]).s.inn.striker).toBe(a);
    expect(play(start(), [out({ extraType: 'legbye', extras: 1 })]).s.inn.striker).toBe(b);
  });
  it('computes run rate from legal balls', () => {
    expect(runRate(50, 36)).toBe(8.33);
    expect(runRate(5, 0)).toBe(0);
  });
  it('ends an innings at ten wickets and settles the unfinished over', () => {
    const { s, steps } = play(start(), Array(10).fill(out({ wicket: 'bowled' })));
    expect(s.status).toBe('innings_break');
    expect(steps[9].overDone).toMatchObject({ innings: 1, over: 2 });
  });
  it('stops the chase as soon as the target is reached', () => {
    const { s } = play(start(1), [...Array(6).fill(out({})), out({ batRuns: 1 })]);
    expect(s.status).toBe('finished');
    expect(s.result).toBe('Chennai Comets won by 10 wickets');
  });
  it('recognises a tie', () => {
    expect(play(start(1), Array(12).fill(out({}))).s.result).toBe('Match tied');
  });
});

describe('what a ball means for the match', () => {
  const told = (os: Outcome[], limit = 1) => {
    const balls = play(start(limit), os).steps.map((r, i) => ({ ...r.ball, seq: i + 1, matchId: 'm', ts: 0, commentary: null, commentaryHi: null }) as Ball);
    const story = storyOf(balls, limit);
    return { balls, at: (i: number) => story.get(i + 1)?.en, hi: (i: number) => story.get(i + 1)?.hi };
  };
  it('counts boundaries, wickets and the score', () => {
    const t = told([out({ batRuns: 6 }), out({ batRuns: 6 }), out({ wicket: 'bowled' })]);
    const [who] = METEORS.players;
    expect(t.at(0)).toBeUndefined();
    expect(t.at(1)).toBe(`Back to back boundaries for ${who}!`);
    expect(t.at(2)).toBe(`${who} made 12 off 3. Mumbai Meteors are 12 for 1.`);
    expect(t.hi(2)).toContain('1 विकेट पर 12');
  });
  it('feels the pressure of dot balls', () => {
    const t = told([...Array(5).fill(out({}))], 2);
    expect([t.at(2), t.at(3), t.at(4)]).toEqual([undefined, '4 dot balls in a row. The pressure is building!', undefined]);
  });
  it('calls a fifty for the batter, once', () => {
    const t = told([...Array(6).fill(out({ batRuns: 6 })), ...Array(24).fill(out({ batRuns: 6 }))], 20);
    const fifties = t.balls.map((_, i) => t.at(i)).filter((s) => s?.startsWith('That is 50 up'));
    expect(fifties.length).toBe(new Set(fifties).size);
    expect(fifties[0]).toMatch(/off 9 balls!$/);
  });
  it('says what is left to chase, and ends with the same result as the match', () => {
    const t = told([...Array(6).fill(out({ batRuns: 1 })), out({ batRuns: 2 }), out({ batRuns: 6 })]);
    expect(t.at(5)).toBe('6 for 0 after 1 over.');
    expect(t.at(6)).toBe('Chennai Comets need 5 from 5 balls.');
    expect(t.at(7)).toBe('Chennai Comets won by 10 wickets!');
    const tied = told([...Array(6).fill(out({ batRuns: 1 })), ...Array(6).fill(out({ batRuns: 1 }))]);
    expect(tied.at(11)).toBe('Match tied!');
    expect(tied.hi(11)).toBe('मैच टाई!');
  });
});

describe('results', () => {
  const first = METEORS.players, second = COMETS.players;
  const finish = (os: Outcome[]) => buildScorecard(play(start(1), os).steps.map((r, i) => ({ ...r.ball, seq: i + 1, matchId: 'm', ts: 0, commentary: null, commentaryHi: null }) as Ball));
  it('words the result like the engine does', () => {
    const lost = finish([...Array(6).fill(out({ batRuns: 2 })), ...Array(6).fill(out({ batRuns: 1 }))]);
    expect(resultText(lost[0], lost[1])).toBe('Mumbai Meteors won by 6 runs');
    expect(resultText({ team: 'A', runs: 10 }, { team: 'B', runs: 11, wickets: 9 })).toBe('B won by 1 wicket');
    expect(resultText({ team: 'A', runs: 10 }, { team: 'B', runs: 10, wickets: 3 })).toBe('Match tied');
  });
  it('picks the best player of the winning side only', () => {
    // The chasing side hits 18 with one bat but loses. The winners' opener made 24.
    const cards = finish([...Array(6).fill(out({ batRuns: 4 })), ...Array(3).fill(out({ batRuns: 6 })), ...Array(3).fill(out({}))]);
    expect(playerOfTheMatch(cards)).toMatchObject({ name: first[0], team: 'Mumbai Meteors', runs: 24, balls: 6, wickets: 0 });
    const chase = finish([...Array(6).fill(out({})), out({ batRuns: 1 })]);
    expect(playerOfTheMatch(chase)!.team).toBe('Chennai Comets');
    expect(second).toContain(playerOfTheMatch(chase)!.name);
  });
  it('lets wickets outweigh a small score', () => {
    const cards = finish([...Array(6).fill(out({ batRuns: 2 })), ...Array(3).fill(out({ wicket: 'bowled' })), ...Array(3).fill(out({}))]);
    expect(playerOfTheMatch(cards)).toMatchObject({ team: 'Mumbai Meteors', wickets: 3 });
  });
});

describe('predictions', () => {
  it('scores 10 / 3 / 0 by bucket distance', () => {
    expect([5, 6, 10, 11].map(bucketFor)).toEqual(['0-5', '6-10', '6-10', '11+']);
    expect(pointsFor('6-10', 8)).toBe(10);
    expect(pointsFor('0-5', 8)).toBe(3);
    expect(pointsFor('0-5', 14)).toBe(0);
  });
  it('closes an over the moment its first ball is bowled, even a wide', () => {
    expect(nextOverSlot(start())).toEqual({ round: 1, innings: 1, over: 1 });
    const wide = play(start(), [out({ extraType: 'wide', extras: 1 })]).s;
    expect(nextOverSlot(wide)?.over).toBe(2);
    const done = play(start(), Array(6).fill(out({}))).s;
    expect(nextOverSlot(done)?.over).toBe(2);
  });
  it('rolls into the next innings and the next round', () => {
    expect(nextOverSlot(play(start(1), [out({})]).s)).toEqual({ round: 1, innings: 2, over: 1 });
    expect(nextOverSlot(play(start(1), Array(7).fill(out({}))).s)).toEqual({ round: 2, innings: 1, over: 1 });
    expect(nextOverSlot(play(start(1, false), Array(7).fill(out({}))).s)).toBeNull();
  });
});

it('keeps scoreboard and scorecard in agreement over 40 random matches', () => {
  const rng = seededRng(42);
  let s = start();
  let balls: Ball[] = [];
  let seq = 0;
  while (s.round <= 40) {
    const r = step(s, teams, rng);
    if (r.newRound) balls = [];
    balls.push({ ...r.ball, seq: ++seq, matchId: 'demo', ts: 0, commentary: null });
    s = r.state;
    if (r.inningsDone) {
      const card = buildScorecard(balls).find((c) => c.innings === s.innings)!;
      expect(card).toMatchObject({ runs: s.inn.runs, wickets: s.inn.wickets, legal: s.inn.legal });
      expect(card.batting.reduce((t, b) => t + b.runs, 0) + card.extras).toBe(card.runs);
      expect(card.overs.reduce((t, o) => t + o.runs, 0)).toBe(card.runs);
      expect(card.legal).toBeLessThanOrEqual(120);
      expect(Math.max(...card.bowling.map((b) => b.legal))).toBeLessThanOrEqual(24);
    }
  }
});
