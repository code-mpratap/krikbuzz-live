/**
 * Plays a real, finished match from Cricsheet (https://cricsheet.org) through the feed, at the pace of a live one.
 *   npm run feed -- path/to/match.json --every 30
 * Options: --url https://your-app (default http://localhost:3000), --every <seconds>, --match <id> to continue after a stop.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Team } from '../shared/types.ts';
import { deliver, type FeedBall, type Source } from './bridge.ts';

interface Delivery {
  batter: string; non_striker: string; bowler: string;
  runs: { batter: number; extras: number; total: number };
  extras?: Partial<Record<'wides' | 'noballs' | 'byes' | 'legbyes' | 'penalty', number>>;
  wickets?: { kind: string; player_out: string; fielders?: { name?: string }[] }[];
  replacements?: unknown;
}
interface File {
  info: { teams: string[]; players: Record<string, string[]>; overs?: number; dates: string[]; venue?: string };
  innings: { team: string; super_over?: boolean; overs: { over: number; deliveries: Delivery[] }[]; target?: { overs?: number } }[];
}

const KINDS: Record<string, string> = { bowled: 'bowled', caught: 'caught', 'caught and bowled': 'caught', lbw: 'lbw', stumped: 'stumped', 'run out': 'run out' };

function shortNames(teams: string[]): string[] {
  const letters = teams.map((t) => t.toUpperCase().replace(/[^A-Z ]/g, ''));
  const three = letters.map((t) => t.replace(/ /g, '').slice(0, 3));
  return three[0] !== three[1] ? three : ['TA', 'TB'];
}

/** Everything in the file that our rules cannot show correctly. Better to refuse a match than to show a wrong score. */
export function problems(f: File): string[] {
  const out = new Set<string>();
  const { overs = 0, players, teams } = f.info;
  if (overs < 1 || overs > 20) out.add('only limited matches of up to 20 overs');
  if (f.innings.length !== 2 || f.innings.some((i) => i.super_over)) out.add('needs exactly two innings and no super over');
  if (f.innings.some((i) => i.target?.overs && i.target.overs !== overs)) out.add('shortened by rain');
  if (teams.some((t) => players[t]?.length !== 11)) out.add('a side with more or fewer than 11 players');
  for (const d of f.innings.flatMap((i) => i.overs.flatMap((o) => o.deliveries))) {
    if (d.extras?.penalty) out.add('penalty runs');
    if (d.replacements) out.add('a substitute player');
    if ((d.wickets?.length ?? 0) > 1) out.add('two wickets on one ball');
    for (const w of d.wickets ?? []) if (!KINDS[w.kind]) out.add(`a batter ${w.kind}`);
  }
  return [...out];
}

export function fromCricsheet(f: File, key: string): Source {
  const bad = problems(f);
  if (bad.length) throw new Error(`This match cannot be shown correctly: ${bad.join(', ')}.`);
  const order = [f.innings[0].team, f.info.teams.find((t) => t !== f.innings[0].team)!];
  const short = shortNames(order);
  const teams: Team[] = order.map((name, i) => ({ name, short: short[i], players: f.info.players[name] }));

  const balls = f.innings.flatMap((inn, i) => {
    const all = inn.overs.flatMap((o) => {
      let legal = 0;
      return o.deliveries.map((d) => {
        const ball = legal + 1;
        if (!d.extras?.wides && !d.extras?.noballs) legal++;
        return { d, over: o.over + 1, ball };
      });
    });
    return all.map(({ d, over, ball }, n): FeedBall => {
      const x = d.extras ?? {};
      const w = d.wickets?.[0];
      const next = all[n + 1]?.d;
      const caughtByBowler = w?.kind === 'caught and bowled';
      return {
        id: `${key}-${i + 1}-${n + 1}`, innings: i + 1, over, ball,
        batter: d.batter, nonStriker: d.non_striker, bowler: d.bowler, batRuns: d.runs.batter, extras: d.runs.extras,
        extraType: x.wides ? 'wide' : x.noballs ? 'noball' : x.byes ? 'bye' : x.legbyes ? 'legbye' : null,
        wicket: w ? {
          kind: KINDS[w.kind], playerOut: w.player_out,
          fielder: ['bowled', 'lbw'].includes(w.kind) ? null : caughtByBowler ? d.bowler : w.fielders?.[0]?.name ?? 'Substitute fielder',
        } : null,
        nextBatter: w && next ? [next.batter, next.non_striker].find((p) => p !== d.batter && p !== d.non_striker) ?? null : null,
      };
    });
  });
  const day = new Date(`${f.info.dates[0]}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  // Fans must be able to tell that this is a past match, and Cricsheet asks to be credited.
  const note = ` (replay of ${day}, data: Cricsheet)`;
  return { match: { teams, venue: `${(f.info.venue ?? 'Unknown ground').slice(0, 118 - note.length)}${note}`, oversLimit: f.info.overs! }, balls };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const option = (name: string, fallback: string) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
  const path = args[0];
  const token = process.env.FEED_TOKEN;
  const every = Number(option('every', '30'));
  try {
    if (!path || path.startsWith('--')) throw new Error('Give the match file: npm run feed -- path/to/match.json');
    if (!token) throw new Error('Set FEED_TOKEN in .env, the same as the app uses.');
    if (!(every >= 0)) throw new Error('--every needs a number of seconds.');
    const file = JSON.parse(readFileSync(path, 'utf8')) as File;
    const key = `cricsheet-${path.replace(/^.*[\\/]/, '').replace(/\.json$/, '').slice(0, 40)}`;
    await deliver(fromCricsheet(file, key), { url: option('url', 'http://localhost:3000').replace(/\/$/, ''), token, everyMs: every * 1000, matchId: option('match', '') || undefined });
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
