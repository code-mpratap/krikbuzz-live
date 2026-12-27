import type { Ball, Bucket, InningsState, MatchState, OverSlot, Team } from './types.ts';
import { BUCKETS } from './types.ts';

export const oversText = (legal: number) => `${Math.floor(legal / 6)}.${legal % 6}`;
export const runRate = (runs: number, legal: number) => (legal ? Math.round((runs * 600) / legal) / 100 : 0);

export const bucketFor = (runs: number): Bucket => (runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+');

/** 10 for the right bucket, 3 for a neighbouring one, else 0. */
export function pointsFor(guess: Bucket, runs: number): number {
  const gap = Math.abs(BUCKETS.indexOf(guess) - BUCKETS.indexOf(bucketFor(runs)));
  return gap === 0 ? 10 : gap === 1 ? 3 : 0;
}

export const battingIndex = (s: Pick<MatchState, 'battingFirst' | 'innings'>): 0 | 1 =>
  (s.innings === 1 ? s.battingFirst : 1 - s.battingFirst) as 0 | 1;

/**
 * The only over open for predictions: the next one that has not had a ball bowled.
 * In a real match someone at the ground or watching TV sees the ball before we do. So there, an over closes as soon as
 * the one before it ends, not at its own first ball.
 */
export function nextOverSlot(s: MatchState, running = true): OverSlot | null {
  if (s.feed && running && s.status !== 'finished') {
    const about = s.status === 'innings_break' ? { innings: 2, over: 1 } : { innings: s.innings, over: Math.floor(s.inn.legal / 6) + 1 };
    if (about.over < s.oversLimit) return { round: s.round, innings: about.innings, over: about.over + 1 };
    return about.innings === 1 ? { round: s.round, innings: 2, over: 1 } : null;
  }
  const nextRound = s.loop ? { round: s.round + 1, innings: 1, over: 1 } : null;
  if (s.status === 'finished') return nextRound;
  if (s.status === 'innings_break') return { round: s.round, innings: 2, over: 1 };
  const current = Math.floor(s.inn.legal / 6) + 1;
  const over = s.inn.delivered > 0 ? current + 1 : current;
  if (over <= s.oversLimit) return { round: s.round, innings: s.innings, over };
  return s.innings === 1 ? { round: s.round, innings: 2, over: 1 } : nextRound;
}

export interface BattingLine { name: string; runs: number; balls: number; fours: number; sixes: number; out: string | null }
export interface BowlingLine { name: string; legal: number; runs: number; wickets: number }
export interface InningsCard {
  innings: number; team: string; runs: number; wickets: number; legal: number; extras: number;
  batting: BattingLine[]; bowling: BowlingLine[];
  overs: { over: number; runs: number; wickets: number }[];
}

/** Rebuilds the full scorecard from raw deliveries. Used by the API, the AI answers and the client. */
export function buildScorecard(balls: Ball[]): InningsCard[] {
  const cards = new Map<number, InningsCard>();
  for (const b of balls) {
    let c = cards.get(b.innings);
    if (!c) {
      c = { innings: b.innings, team: b.battingTeam, runs: 0, wickets: 0, legal: 0, extras: 0, batting: [], bowling: [], overs: [] };
      cards.set(b.innings, c);
    }
    const bat = (name: string) => {
      let l = c.batting.find((x) => x.name === name);
      if (!l) c.batting.push((l = { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null }));
      return l;
    };
    const striker = bat(b.batter);
    bat(b.nonStriker);
    let bowl = c.bowling.find((x) => x.name === b.bowler);
    if (!bowl) c.bowling.push((bowl = { name: b.bowler, legal: 0, runs: 0, wickets: 0 }));
    let ov = c.overs.find((x) => x.over === b.over);
    if (!ov) c.overs.push((ov = { over: b.over, runs: 0, wickets: 0 }));

    c.runs += b.runs;
    c.extras += b.extras;
    ov.runs += b.runs;
    striker.runs += b.batRuns;
    if (b.extraType !== 'wide') striker.balls++;
    if (b.batRuns === 4) striker.fours++;
    if (b.batRuns === 6) striker.sixes++;
    if (b.legal) { c.legal++; bowl.legal++; }
    // Byes and leg byes are not charged to the bowler.
    bowl.runs += b.extraType === 'bye' || b.extraType === 'legbye' ? b.batRuns : b.runs;
    if (b.wicket) {
      c.wickets++;
      ov.wickets++;
      const { kind, playerOut, fielder } = b.wicket;
      if (kind !== 'run out') bowl.wickets++;
      bat(playerOut).out =
        kind === 'bowled' ? `b ${b.bowler}`
        : kind === 'lbw' ? `lbw b ${b.bowler}`
        : kind === 'caught' ? `c ${fielder} b ${b.bowler}`
        : kind === 'stumped' ? `st ${fielder} b ${b.bowler}`
        : `run out (${fielder})`;
    }
  }
  return [...cards.values()].sort((a, b) => a.innings - b.innings);
}

/** `first` batted first and `second` chased. */
export function resultText(first: { team: string; runs: number }, second: { team: string; runs: number; wickets: number }) {
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (second.runs > first.runs) return `${second.team} won by ${plural(10 - second.wickets, 'wicket')}`;
  return second.runs === first.runs ? 'Match tied' : `${first.team} won by ${plural(first.runs - second.runs, 'run')}`;
}

/** A fixed rule, not an opinion: most points on the winning side, 1 for a run and 25 for a wicket. After a tie, both sides count. */
export const WICKET_POINTS = 25;
export function playerOfTheMatch([first, second]: InningsCard[]) {
  const winner = second.runs === first.runs ? null : second.runs > first.runs ? second.team : first.team;
  const players = new Map<string, { name: string; team: string; runs: number; balls: number; wickets: number; conceded: number }>();
  const get = (team: string, name: string) => {
    const key = `${team}/${name}`;
    if (!players.has(key)) players.set(key, { name, team, runs: 0, balls: 0, wickets: 0, conceded: 0 });
    return players.get(key)!;
  };
  for (const [card, other] of [[first, second], [second, first]]) {
    for (const b of card.batting) Object.assign(get(card.team, b.name), { runs: b.runs, balls: b.balls });
    for (const b of card.bowling) Object.assign(get(other.team, b.name), { wickets: b.wickets, conceded: b.runs });
  }
  const points = (p: { runs: number; wickets: number }) => p.runs + p.wickets * WICKET_POINTS;
  return [...players.values()].filter((p) => !winner || p.team === winner)
    .sort((a, b) => points(b) - points(a) || a.balls - b.balls || a.conceded - b.conceded)[0] ?? null;
}

export const freshInnings = (batting: Team): InningsState => ({
  runs: 0, wickets: 0, legal: 0,
  striker: batting.players[0], nonStriker: batting.players[1], nextBat: 2,
  bowler: null, lastBowler: null, bowlerOvers: {}, delivered: 0, overRuns: 0,
});
