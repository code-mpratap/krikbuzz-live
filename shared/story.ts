import type { Lang } from './commentary.ts';
import { resultText } from './cricket.ts';
import type { Ball } from './types.ts';

type Said = Record<Lang, string>;
const passed = (before: number, now: number) => [200, 150, 100, 50].find((n) => before < n && now >= n);

/**
 * What a ball means for the match: a fifty, a partnership, what is left to chase. One fact a ball at most, the biggest one.
 * All of it is counted from the balls and none of it is written by the AI, so a number here cannot be made up.
 * `balls` is one round, from its first ball.
 */
export function storyOf(balls: Ball[], oversLimit: number): Map<number, Said> {
  const story = new Map<number, Said>();
  let first: { team: string; runs: number } | null = null;
  let innings = 0, legal = 0, stand = 0, dots = 0;
  let bat = new Map<string, { runs: number; balls: number; fours: number; sixes: number }>();
  let took = new Map<string, number>();
  let before: Ball | null = null;
  for (const b of balls) {
    if (b.innings !== innings) {
      if (before) first = { team: before.battingTeam, runs: before.score.runs };
      innings = b.innings; legal = 0; stand = 0; dots = 0; bat = new Map(); took = new Map(); before = null;
    }
    const get = (name: string) => { if (!bat.has(name)) bat.set(name, { runs: 0, balls: 0, fours: 0, sixes: 0 }); return bat.get(name)!; };
    const me = get(b.batter);
    const mine = me.runs, ours = stand, total = before?.score.runs ?? 0;
    me.runs += b.batRuns;
    if (b.extraType !== 'wide') me.balls++;
    if (b.batRuns === 4) me.fours++;
    if (b.batRuns === 6) me.sixes++;
    if (b.legal) legal++;
    stand += b.runs;
    dots = b.runs ? 0 : dots + 1;
    const { runs, wickets } = b.score;
    const left = oversLimit * 6 - legal;
    const need = first ? first.runs + 1 - runs : 0;
    const say = (en: string, hi: string) => { story.set(b.seq, { en, hi }); };
    const chase = () => say(`${b.battingTeam} need ${need} from ${left} ${left === 1 ? 'ball' : 'balls'}.`, `${b.battingTeam} को ${left} गेंद में ${need} रन चाहिए।`);
    const mark = passed(mine, me.runs), together = passed(ours, stand), team = passed(total, runs);

    if (first && (need <= 0 || wickets === 10 || left === 0)) {
      const winner = need <= 0 ? b.battingTeam : need === 1 ? null : first.team;
      say(`${resultText(first, { team: b.battingTeam, runs, wickets })}!`, winner ? `मैच खत्म, ${winner} की जीत!` : 'मैच टाई!');
    } else if (b.wicket) {
      const out = get(b.wicket.playerOut);
      const n = b.wicket.kind === 'run out' ? 0 : (took.get(b.bowler) ?? 0) + 1;
      if (n) took.set(b.bowler, n);
      if (n >= 3) say(`Wicket number ${n} for ${b.bowler}. ${b.battingTeam} are ${runs} for ${wickets}.`, `${b.bowler} का विकेट नंबर ${n}। ${b.battingTeam} का स्कोर ${wickets} विकेट पर ${runs}।`);
      else say(`${b.wicket.playerOut} made ${out.runs} off ${out.balls}. ${b.battingTeam} are ${runs} for ${wickets}.`, `${b.wicket.playerOut} का स्कोर ${out.balls} गेंद में ${out.runs}। ${b.battingTeam} का स्कोर ${wickets} विकेट पर ${runs}।`);
    } else if (mark) say(`That is ${mark} up for ${b.batter}, off ${me.balls} balls!`, `${b.batter} के ${mark} रन पूरे, ${me.balls} गेंद में!`);
    else if (together) say(`The partnership is past ${together}.`, `साझेदारी ${together} के पार।`);
    else if (team) say(`${team} up for ${b.battingTeam}.`, `${b.battingTeam} के ${team} रन पूरे।`);
    else if (first && left <= 12) chase();
    else if (dots >= 4 && dots % 2 === 0) say(`${dots} dot balls in a row. The pressure is building!`, `लगातार ${dots} डॉट बॉल, दबाव बढ़ रहा है!`);
    else if (b.legal && legal % 6 === 0) {
      if (first) chase();
      else say(`${runs} for ${wickets} after ${legal / 6} ${legal === 6 ? 'over' : 'overs'}.`, `${legal / 6} ओवर के बाद ${wickets} विकेट पर ${runs}।`);
    } else if (b.batRuns >= 4 && before && before.batRuns >= 4 && before.batter === b.batter) say(`Back to back boundaries for ${b.batter}!`, `${b.batter} की लगातार दूसरी बाउंड्री!`);
    else if (b.batRuns === 4 && me.fours > 1) say(`Four number ${me.fours} for ${b.batter}.`, `${b.batter} का चौका नंबर ${me.fours}।`);
    else if (b.batRuns === 6 && me.sixes > 1) say(`Six number ${me.sixes} for ${b.batter}.`, `${b.batter} का छक्का नंबर ${me.sixes}।`);

    if (b.wicket) stand = 0;
    before = b;
  }
  return story;
}
