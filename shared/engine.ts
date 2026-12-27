import type { Ball, ExtraType, MatchState, OverSlot, Team, WicketKind } from './types.ts';
import { battingIndex, freshInnings, oversText, runRate } from './cricket.ts';

export type Rng = () => number;

/** What happened on one delivery, before it is applied to the score. */
export interface Outcome {
  batRuns: number; extraType: ExtraType | null; extras: number; wicket: WicketKind | null; shot: string; zone: string;
  /** Who was really involved. Given for real matches; the simulator works these out itself. */
  people?: { batter: string; nonStriker: string; bowler: string; playerOut: string | null; fielder: string | null; nextBatter: string | null };
}

export const SHOTS: Record<string, string[]> = {
  dot: ['defended', 'beaten outside off', 'hit straight to the fielder'],
  '1': ['pushed for a single', 'nudged off the pads', 'driven to the sweeper'],
  '2': ['worked into the gap', 'clipped away for a couple'],
  '3': ['chased down just inside the rope'],
  '4': ['cover drive', 'pull shot', 'late cut', 'straight drive'],
  '6': ['lofted drive', 'slog sweep', 'hook shot'],
  wide: ['wide down leg', 'wide outside off'],
  noball: ['overstepped'],
  bye: ['missed by batter and keeper'],
  legbye: ['off the pads'],
  bowled: ['through the gate', 'yorker'],
  caught: ['mistimed loft', 'top edge', 'edged behind'],
  lbw: ['trapped in front'],
  stumped: ['down the track and beaten'],
  'run out': ['mix-up between the wickets'],
};
export const ZONES = ['cover', 'point', 'third man', 'mid-off', 'mid-on', 'midwicket', 'square leg', 'fine leg', 'long-on', 'long-off'];

/** Where each shot can go. Anything not listed can go anywhere. */
export const SHOT_ZONES: Record<string, string[]> = {
  'nudged off the pads': ['midwicket', 'square leg', 'fine leg'],
  'driven to the sweeper': ['cover', 'point'],
  'clipped away for a couple': ['midwicket', 'square leg'],
  'cover drive': ['cover'],
  'pull shot': ['midwicket', 'square leg'],
  'late cut': ['third man'],
  'straight drive': ['mid-off', 'mid-on'],
  'lofted drive': ['long-off', 'long-on'],
  'slog sweep': ['midwicket', 'square leg'],
  'hook shot': ['square leg', 'fine leg'],
  'mistimed loft': ['mid-off', 'mid-on', 'long-off', 'long-on'],
  'edged behind': ['third man'],
  'off the pads': ['square leg', 'fine leg'],
};

const pick = <T,>(rng: Rng, xs: T[]): T => xs[Math.min(xs.length - 1, Math.floor(rng() * xs.length))];

export const situationOf = (b: Pick<Ball, 'wicket' | 'extraType' | 'batRuns'>): string =>
  b.wicket ? b.wicket.kind : b.extraType ?? (b.batRuns === 0 ? 'dot' : String(b.batRuns));

export function randomOutcome(rng: Rng): Outcome {
  const table: [number, Partial<Outcome> & { key: string }][] = [
    [31, { key: 'dot' }], [34, { key: '1', batRuns: 1 }], [7.5, { key: '2', batRuns: 2 }], [0.5, { key: '3', batRuns: 3 }],
    [11.5, { key: '4', batRuns: 4 }], [5, { key: '6', batRuns: 6 }],
    [3, { key: 'wide', extraType: 'wide', extras: 1 }], [0.6, { key: 'noball', extraType: 'noball', extras: 1 }],
    [0.6, { key: 'bye', extraType: 'bye', extras: 1 }], [1.3, { key: 'legbye', extraType: 'legbye', extras: 1 }],
    [1.2, { key: 'bowled', wicket: 'bowled' }], [2.8, { key: 'caught', wicket: 'caught' }], [0.6, { key: 'lbw', wicket: 'lbw' }],
    [0.2, { key: 'stumped', wicket: 'stumped' }], [0.3, { key: 'run out', wicket: 'run out' }],
  ];
  let roll = rng() * table.reduce((t, [w]) => t + w, 0);
  const [, o] = table.find(([w]) => (roll -= w) < 0) ?? table[0];
  const { key, ...rest } = o;
  const shot = pick(rng, SHOTS[key]);
  const base: Outcome = { batRuns: 0, extraType: null, extras: 0, wicket: null, shot, zone: pick(rng, SHOT_ZONES[shot] ?? ZONES), ...rest };
  // A no-ball can still be hit.
  if (base.extraType === 'noball') base.batRuns = pick(rng, [0, 0, 1, 2, 4, 6]);
  return base;
}

export const initialState = (teams: Team[], opts: { oversLimit: number; loop: boolean; round?: number; feed?: boolean }): MatchState => {
  const round = opts.round ?? 1;
  const battingFirst = ((round + 1) % 2) as 0 | 1;
  return {
    round, innings: 1, status: 'live', battingFirst, oversLimit: opts.oversLimit, loop: opts.loop,
    inn: freshInnings(teams[battingFirst]), firstInnings: null, target: null, result: null, ...(opts.feed ? { feed: true } : {}),
  };
};

export interface Step {
  state: MatchState;
  ball: Omit<Ball, 'seq' | 'matchId' | 'ts' | 'commentary' | 'commentaryHi'>;
  overDone: (OverSlot & { runs: number }) | null;
  inningsDone: { round: number; innings: number } | null;
  newRound: boolean;
}

/** Applies exactly one delivery. Pure: same state + outcome always gives the same result. */
export function step(prev: MatchState, teams: Team[], rng: Rng, forced?: Outcome): Step {
  let s: MatchState = structuredClone(prev);
  let newRound = false;
  if (s.status === 'finished') {
    s = initialState(teams, { oversLimit: s.oversLimit, loop: s.loop, round: s.round + 1 });
    newRound = true;
  } else if (s.status === 'innings_break') {
    s.innings = 2;
    s.status = 'live';
    s.inn = freshInnings(teams[battingIndex(s)]);
  }
  const batting = teams[battingIndex(s)];
  const bowling = teams[1 - battingIndex(s)];
  const inn = s.inn;

  const people = forced?.people;
  if (people) {
    inn.striker = people.batter;
    inn.nonStriker = people.nonStriker;
    inn.bowler = people.bowler;
    inn.batted = [...new Set([...(inn.batted ?? []), people.batter, people.nonStriker])];
    if (inn.delivered === 0) inn.overRuns = 0;
  } else if (inn.delivered === 0) {
    // Most overs left first, never the same bowler twice in a row: cannot run out of bowlers.
    const quota = Math.ceil(s.oversLimit / 5);
    const options = bowling.players.slice(-6).filter((p) => p !== inn.lastBowler && (inn.bowlerOvers[p] ?? 0) < quota);
    const least = Math.min(...options.map((p) => inn.bowlerOvers[p] ?? 0));
    inn.bowler = pick(rng, options.filter((p) => (inn.bowlerOvers[p] ?? 0) === least));
    inn.overRuns = 0;
  }
  const o = forced ?? randomOutcome(rng);
  const legal = o.extraType !== 'wide' && o.extraType !== 'noball';
  const runs = o.batRuns + o.extras;
  const over = Math.floor(inn.legal / 6) + 1;
  const ballInOver = (inn.legal % 6) + 1;
  const batter = inn.striker;
  const nonStriker = inn.nonStriker;
  const bowler = inn.bowler!;

  inn.runs += runs;
  inn.overRuns += runs;
  inn.delivered++;
  if (legal) inn.legal++;

  let wicket: Ball['wicket'] = null;
  if (o.wicket && people) {
    const playerOut = people.playerOut ?? batter;
    wicket = { kind: o.wicket, playerOut, fielder: people.fielder };
    inn.wickets++;
    inn.dismissed = [...(inn.dismissed ?? []), playerOut];
    // Without a name, the next in the order is shown until the following ball says who came in.
    const next = people.nextBatter ?? batting.players.find((p) => !inn.batted!.includes(p));
    if (inn.wickets < 10 && next) inn[playerOut === batter ? 'striker' : 'nonStriker'] = next;
  } else if (o.wicket) {
    const others = bowling.players.filter((p) => p !== bowler);
    const keeper = bowling.players[0];
    const fielder = o.wicket === 'stumped' || o.shot === 'edged behind' ? keeper
      : o.wicket === 'caught' || o.wicket === 'run out' ? pick(rng, others) : null;
    wicket = { kind: o.wicket, playerOut: batter, fielder };
    inn.wickets++;
    if (inn.wickets < 10) inn.striker = batting.players[inn.nextBat++];
  } else {
    // Runs actually run between the wickets: the automatic wide / no-ball run does not count.
    const ran = o.batRuns + (legal ? o.extras : o.extras - 1);
    if (ran % 2 === 1) [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
  }

  const chased = s.target !== null && inn.runs >= s.target;
  const inningsOver = inn.wickets === 10 || inn.legal === s.oversLimit * 6 || chased;
  const overComplete = legal && inn.legal % 6 === 0;

  const ball: Step['ball'] = {
    type: 'ball', round: s.round, innings: s.innings, over, ballInOver, legal,
    battingTeam: batting.name, batter, nonStriker, bowler,
    batRuns: o.batRuns, extras: o.extras, extraType: o.extraType, runs, wicket, shot: o.shot, zone: o.zone,
    score: { runs: inn.runs, wickets: inn.wickets, legalBalls: inn.legal, overs: oversText(inn.legal), runRate: runRate(inn.runs, inn.legal), target: s.target },
  };
  const overDone = overComplete || inningsOver ? { round: s.round, innings: s.innings, over, runs: inn.overRuns } : null;

  if (overComplete) {
    inn.bowlerOvers[bowler] = (inn.bowlerOvers[bowler] ?? 0) + 1;
    inn.lastBowler = bowler;
    inn.delivered = 0;
    [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
  }
  if (inningsOver) {
    if (s.innings === 1) {
      s.firstInnings = { runs: inn.runs, wickets: inn.wickets, legal: inn.legal };
      s.target = inn.runs + 1;
      s.status = 'innings_break';
    } else {
      s.status = 'finished';
      const first = s.firstInnings!.runs;
      const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
      s.result = chased ? `${batting.name} won by ${plural(10 - inn.wickets, 'wicket')}`
        : inn.runs === first ? 'Match tied'
        : `${bowling.name} won by ${plural(first - inn.runs, 'run')}`;
    }
  }
  return { state: s, ball, overDone, inningsDone: inningsOver ? { round: s.round, innings: s.innings } : null, newRound };
}

/** Small seedable generator so tests are repeatable. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
