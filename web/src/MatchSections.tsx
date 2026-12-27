import { useMemo, type CSSProperties } from 'react';
import { buildScorecard, oversText, runRate, type BowlingLine, type InningsCard } from '../../shared/cricket.ts';
import type { Lang } from '../../shared/commentary.ts';
import type { Ball, MatchView } from '../../shared/types.ts';
import { PlayerLink } from './PlayerLink.tsx';
import { kitOf, shortOf } from './teams.ts';
import { band, frame, heading, panel, state, stateTitle } from './ui.ts';

const TABLE = 'mb-[.6rem] w-full tabular-nums [&_abbr]:no-underline [&_td]:border-b [&_td]:border-line [&_td]:px-[.3rem] [&_td]:py-[.45rem] [&_td]:text-right'
  + ' [&_th]:border-b [&_th]:border-line [&_th]:px-[.3rem] [&_th]:py-[.45rem] [&_th]:text-right [&_th:first-child]:text-left'
  + ' [&_thead_th]:text-[.88rem] [&_thead_th]:font-normal [&_thead_th]:text-muted [&_tbody_th]:font-semibold';

const chipText = (b: Ball) => (b.wicket ? 'W' : b.extraType === 'wide' ? `Wd${b.extras > 1 ? b.extras : ''}` : b.extraType === 'noball' ? `Nb${b.batRuns || ''}` : b.extraType === 'bye' ? `B${b.extras}` : b.extraType === 'legbye' ? `Lb${b.extras}` : String(b.batRuns));
export const describe = (b: Ball) => (b.wicket ? `wicket, ${b.wicket.playerOut} ${b.wicket.kind}` : b.extraType ? `${b.extraType}, ${b.runs}` : b.runs === 0 ? 'no run' : `${b.runs} run${b.runs > 1 ? 's' : ''}`);
/** A ball as a small round badge. On a red wicket row the colours swap, so it stays visible. */
export const Chip = ({ b, onRed = false, className = '' }: { b: Ball; onRed?: boolean; className?: string }) => (
  <span className={`inline-grid h-[36px] min-w-[36px] flex-none place-items-center rounded-[18px] px-[.45rem] pt-[.1rem] font-display text-[1.1rem]/none font-extrabold ${className} ${
    b.wicket ? (onRed ? 'bg-white text-ball' : 'bg-ball text-white') : b.batRuns === 6 ? 'bg-six text-ink' : b.batRuns === 4 ? 'bg-grass text-white' : b.extraType ? 'inset-ring-2 inset-ring-current' : 'bg-tint text-ink'}`}><span aria-hidden="true">{chipText(b)}</span><span className="sr-only">{describe(b)}</span></span>
);

/** The ball as commentators number it: 16.4 is the fourth ball of the 17th over. */
const at = (b: Ball) => `${b.over - 1}.${b.ballInOver}`;
const oversOf = (balls: Ball[]) => {
  const overs: Ball[][] = [];
  for (const b of balls) {
    const now = overs.at(-1);
    if (now && now[0].over === b.over && now[0].innings === b.innings) now.push(b);
    else overs.push([b]);
  }
  return overs;
};
const runsIn = (balls: Ball[]) => balls.reduce((t, b) => t + b.runs, 0);
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const strikeRate = (runs: number, balls: number) => (balls ? ((runs * 100) / balls).toFixed(0) : '-');
const short = 'text-[.88rem]';

function BatHead() {
  return <thead><tr><th scope="col">Batter</th><th scope="col"><abbr title="Runs">R</abbr></th><th scope="col"><abbr title="Balls">B</abbr></th><th scope="col">4s</th><th scope="col">6s</th><th scope="col"><abbr title="Strike rate">SR</abbr></th></tr></thead>;
}
/** Overs in which this bowler gave away nothing. */
const maidens = (balls: Ball[], innings: number, name: string) =>
  oversOf(balls.filter((b) => b.innings === innings && b.bowler === name))
    .filter((o) => o.filter((b) => b.legal).length === 6 && o.every((b) => b.batRuns === 0 && b.extraType !== 'wide' && b.extraType !== 'noball')).length;
function BowlTable({ lines, balls, innings, now }: { lines: BowlingLine[]; balls: Ball[]; innings: number; now?: string | null }) {
  return (
    <table className={TABLE}>
      <thead><tr><th scope="col">Bowler</th><th scope="col"><abbr title="Overs">O</abbr></th><th scope="col"><abbr title="Maidens">M</abbr></th><th scope="col"><abbr title="Runs">R</abbr></th><th scope="col"><abbr title="Wickets">W</abbr></th><th scope="col"><abbr title="Economy">Econ</abbr></th></tr></thead>
      <tbody>{lines.map((b) => <tr key={b.name} className="relative"><th scope="row"><PlayerLink name={b.name} row />{b.name === now && ' *'}</th><td>{oversText(b.legal)}</td><td>{maidens(balls, innings, b.name)}</td><td>{b.runs}</td><td><b>{b.wickets}</b></td><td>{b.legal ? ((b.runs * 6) / b.legal).toFixed(1) : '-'}</td></tr>)}</tbody>
    </table>
  );
}

/** "K Selvan", as a TV strip has it when there is little room. */
const initial = (name: string) => { const [first, ...rest] = name.split(' '); return rest.length ? `${first[0]} ${rest.join(' ')}` : name; };
const Bat = () => <svg className="size-[15px] flex-none fill-six" viewBox="0 0 16 16" aria-hidden="true"><path d="M11 1.6 14.4 5 6.2 13.2a1.6 1.6 0 0 1-2.2 0L2.8 12a1.6 1.6 0 0 1 0-2.2z" /></svg>;
/** The strip along the bottom of a TV picture: who faces, who waits at the other end, who bowls. */
export function TvBar({ m, balls, score = false }: { m: MatchView; balls: Ball[]; score?: boolean }) {
  const inn = useMemo(() => balls.filter((b) => b.innings === m.innings), [balls, m.innings]);
  const card = useMemo(() => buildScorecard(inn)[0], [inn]);
  if (m.status !== 'live') return null;
  const bowler = card?.bowling.find((b) => b.name === m.bowler);
  const over = oversOf(inn).at(-1) ?? [];
  const cell = 'flex min-w-0 items-center justify-between gap-2';
  return (
    <div className="grid grid-cols-2 bg-[#0f1638] text-[.95rem] leading-tight text-white min-[640px]:grid-cols-[1fr_auto_1fr]" role="group" aria-label="In the middle now">
      <dl className="col-span-2 grid grid-cols-2 gap-x-4 gap-y-1 border-l-6 px-3 py-2 min-[640px]:col-span-1 min-[640px]:grid-cols-1" style={{ borderColor: kitOf(m, m.battingTeam).color }}>
        {[m.striker, m.nonStriker].map((name, i) => {
          const b = card?.batting.find((x) => x.name === name);
          return (
            <div key={name} className={cell}>
              <dt className={`flex min-w-0 items-center gap-[.35rem] ${i ? 'text-[#c3caea]' : 'font-bold'}`}>{i ? <span className="w-[15px] flex-none max-[639px]:hidden" /> : <Bat />}<span className="min-w-0"><span className="block truncate min-[640px]:hidden">{initial(name)}</span><span className="block truncate max-[639px]:hidden">{name}</span><small className="block font-normal text-[#c3caea]">{i ? 'Non-striker' : 'On strike'}</small></span></dt>
              <dd className="whitespace-nowrap tabular-nums"><b>{b?.runs ?? 0}</b> <small>({b?.balls ?? 0})</small></dd>
            </div>
          );
        })}
      </dl>
      {score && <p className="grid content-center bg-team px-5 py-1 text-center text-on-team max-[639px]:order-first max-[639px]:col-span-2"><b className="font-display text-[1.9rem]/none font-extrabold whitespace-nowrap tabular-nums">{shortOf(m, m.battingTeam)} {m.score.runs}/{m.score.wickets}</b><small>{m.score.overs} overs{m.target ? `, target ${m.target}` : ''}</small></p>}
      <div className="col-span-2 flex items-center justify-between gap-3 border-l-6 px-3 py-2 max-[639px]:border-t max-[639px]:border-t-white/15 min-[640px]:col-start-3 min-[640px]:flex-col min-[640px]:items-stretch min-[640px]:justify-center min-[640px]:gap-1" style={{ borderLeftColor: kitOf(m, m.bowlingTeam).color }}>
        <dl className={cell}><dt className="min-w-0"><b className="block truncate">{m.bowler ?? 'Next bowler to come'}</b><small className="block text-[#c3caea]">Bowling</small></dt>{m.bowler && <dd className="whitespace-nowrap tabular-nums"><b>{bowler?.wickets ?? 0}/{bowler?.runs ?? 0}</b> <small>({oversText(bowler?.legal ?? 0)})</small></dd>}</dl>
        <p className="flex flex-wrap gap-x-[.45rem] font-bold" aria-label="This over">{over.map((b) => <span key={b.seq} className={b.wicket ? 'text-[#ff8a96]' : b.batRuns >= 4 ? 'text-six' : ''}>{chipText(b)}</span>)}</p>
      </div>
    </div>
  );
}

const word = (b: Ball) => (b.wicket ? 'Wicket' : b.extraType ? { wide: 'Wide', noball: 'No-ball', bye: 'Bye', legbye: 'Leg bye' }[b.extraType] : b.batRuns === 6 ? 'SIX' : b.batRuns === 4 ? 'FOUR' : b.batRuns ? count(b.batRuns, 'run') : 'Dot');
export function LastBalls({ balls }: { balls: Ball[] }) {
  return (
    <>
      <h2 className="font-semibold text-muted">Ball by ball</h2>
      {!balls.length && <p className="mt-2">Starts with the first delivery.</p>}
      <ul className="mt-2 grid gap-[.45rem]">{balls.slice(-5).reverse().map((b, i) => (
        <li key={b.seq} className={`flex items-center justify-between ${i ? '' : 'motion-safe:animate-pop'}`}>
          <span className="tabular-nums">{at(b)}</span>
          <span className={`rounded-full px-3 text-[.9rem] font-bold ${b.wicket ? 'bg-ball text-white' : b.batRuns === 6 ? 'bg-six' : b.batRuns === 4 ? 'bg-grass text-white' : 'bg-tint'}`}>{word(b)}</span>
        </li>
      ))}</ul>
    </>
  );
}

/** Who is in the middle, and how the innings is going. */
export function LiveTables({ m, balls, narrow = false }: { m: MatchView; balls: Ball[]; narrow?: boolean }) {
  const inn = useMemo(() => balls.filter((b) => b.innings === m.innings), [balls, m.innings]);
  const card = useMemo(() => buildScorecard(inn)[0], [inn]);
  if (m.status !== 'live' || !card) return null;
  const batters = [m.striker, m.nonStriker].map((name) => card.batting.find((b) => b.name === name) ?? { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null });
  const overs = oversOf(inn);
  const other = [...overs].reverse().find((o) => o[0].bowler !== m.bowler)?.[0].bowler;
  const bowlers = [m.bowler, other].map((n) => card.bowling.find((b) => b.name === n)).filter((b) => b !== undefined);
  const fell = inn.findLastIndex((b) => b.wicket);
  const pair = inn.slice(fell + 1);
  const out = fell >= 0 ? inn[fell] : null;
  const gone = out && card.batting.find((b) => b.name === out.wicket!.playerOut);
  const five = inn.filter((b) => b.over > inn.at(-1)!.over - 5);
  const left = m.oversLimit * 6 - card.legal;
  const facts: [string, string][] = [
    ['Partnership', `${runsIn(pair)} (${pair.filter((b) => b.extraType !== 'wide').length})`],
    ...(out && gone ? [['Last wicket', `${gone.name} ${gone.runs} (${gone.balls}), ${out.score.runs}/${out.score.wickets} in ${at(out)}`] as [string, string]] : []),
    ['Last 5 overs', `${count(runsIn(five), 'run')}, ${count(five.filter((b) => b.wicket).length, 'wicket')}`],
    ['Run rate', m.score.runRate.toFixed(2)],
    m.target && left > 0 ? ['Required rate', runRate(Math.max(0, m.target - m.score.runs), left).toFixed(2)] : ['At this rate', `${Math.round(m.score.runRate * m.oversLimit)} by the end`],
    ['Extras', String(card.extras)],
  ];
  return (
    <section className={`${frame} mb-3 bg-paper wide:overflow-hidden wide:rounded-[20px]`} aria-label="In the middle">
      <div className={`grid ${narrow ? '' : 'wide:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]'}`}>
        <div className="px-4 pt-2">
          <table className={TABLE}>
            <BatHead />
            <tbody>{batters.map((b, i) => <tr key={b.name} className="relative"><th scope="row"><PlayerLink name={b.name} row />{!i && <span title="On strike"> *</span>}</th><td><b>{b.runs}</b></td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{strikeRate(b.runs, b.balls)}</td></tr>)}</tbody>
          </table>
          <BowlTable lines={bowlers} balls={inn} innings={m.innings} now={m.bowler} />
        </div>
        <dl className={`grid grid-cols-2 content-start gap-x-4 gap-y-[.45rem] bg-mist px-4 py-3 ${narrow ? '' : 'wide:grid-cols-1'}`} aria-label="Key stats">
          {facts.map(([name, value]) => <div key={name}><dt className="text-[.82rem] text-muted">{name}</dt><dd className="leading-tight font-semibold">{value}</dd></div>)}
        </dl>
      </div>
      <p className="flex flex-wrap items-center gap-x-[.55rem] gap-y-1 border-t border-line px-4 py-[.6rem] font-semibold" aria-label="Recent balls">
        <span className="text-muted">Recent</span>
        {overs.slice(-3).map((o, i) => <span key={o[0].seq} className="flex gap-[.55rem]">{i > 0 && <span className="text-muted" aria-hidden="true">|</span>}{o.map((b) => <span key={b.seq} className={b.wicket ? 'font-extrabold text-ball' : b.batRuns >= 4 ? 'font-extrabold text-[#14703a]' : ''}>{chipText(b)}</span>)}</span>)}
      </p>
    </section>
  );
}

/** Closes an over in the commentary: its balls, the total, and who is in. */
export function OverBand({ b, balls, lang }: { b: Ball; balls: Ball[]; lang: Lang }) {
  const { over, card } = useMemo(() => {
    const inn = balls.filter((x) => x.innings === b.innings && x.seq <= b.seq);
    return { over: inn.filter((x) => x.over === b.over), card: buildScorecard(inn)[0] };
  }, [b]);
  const bowler = card.bowling.find((x) => x.name === b.bowler)!;
  const batters = card.batting.filter((x) => !x.out && (x.name === b.batter || x.name === b.nonStriker));
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 border-b border-line bg-tint px-4 py-3 wide:grid-cols-[auto_1fr_auto]">
      <p className="font-display text-[1.15rem]/[1.2] font-extrabold" lang={lang}>{lang === 'hi' ? `ओवर ${b.over} समाप्त` : `End of over ${b.over}`}<small className="block font-sans font-normal">{over.map(chipText).join(' ')} ({runsIn(over)} {lang === 'hi' ? 'रन' : runsIn(over) === 1 ? 'run' : 'runs'})</small></p>
      <p className="text-right font-display text-[1.15rem]/[1.2] font-extrabold wide:text-left">{b.battingTeam} {b.score.runs}/{b.score.wickets}<small className="block font-sans font-normal">{batters.map((x) => `${x.name} ${x.runs} (${x.balls})`).join(', ')}</small></p>
      <p className={`max-wide:col-span-2 wide:text-right ${short}`}><b>{b.bowler}</b><span className="wide:block"> {oversText(bowler.legal)} overs, {bowler.wickets}/{bowler.runs}</span></p>
    </div>
  );
}

const Nothing = ({ title }: { title: string }) => <div className={state}><h2 className={stateTitle}>{title}</h2><p>It fills in from the first ball.</p></div>;

export function Scorecard({ m, balls }: { m: MatchView; balls: Ball[] }) {
  const cards = useMemo(() => buildScorecard(balls), [balls]);
  if (!cards.length) return <Nothing title="No scorecard yet" />;
  return (
    <section aria-label="Scorecard">
      {[...cards].reverse().map((c) => {
        const inn = balls.filter((b) => b.innings === c.innings);
        const waiting = m.teams.find((t) => t.name === c.team)?.players.filter((p) => !c.batting.some((b) => b.name === p)) ?? [];
        const extras = (['wide', 'noball', 'bye', 'legbye'] as const).map((k) => [k, inn.filter((b) => b.extraType === k).reduce((t, b) => t + b.extras, 0)] as const).filter(([, n]) => n);
        const words = { wide: 'wide', noball: 'no-ball', bye: 'bye', legbye: 'leg bye' };
        const falls = inn.filter((b) => b.wicket);
        return (
          <article className={`${panel} ${frame} mb-3`} key={c.innings}>
            <h2 className={`${heading} ${band} mb-[.4rem] flex justify-between gap-4 max-wide:block wide:border-b-5`} style={{ '--team': kitOf(m, c.team).color, '--on-team': kitOf(m, c.team).on, borderColor: kitOf(m, c.team).color } as CSSProperties}>{c.team} <span className="max-wide:block max-wide:text-[2.4rem]/none">{c.runs}/{c.wickets} ({oversText(c.legal)})</span></h2>
            <table className={TABLE}>
              <BatHead />
              <tbody>{c.batting.map((b) => <tr key={b.name} className="relative"><th scope="row"><PlayerLink name={b.name} row /><small className="block font-normal text-muted">{b.out ?? 'not out'}</small></th><td><b>{b.runs}</b></td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{strikeRate(b.runs, b.balls)}</td></tr>)}</tbody>
            </table>
            <p><b>Extras {c.extras}</b>{extras.length > 0 && <span className="text-muted"> ({extras.map(([k, n]) => count(n, words[k])).join(', ')})</span>}</p>
            {waiting.length > 0 && <p className="mt-1"><b>{c.innings === m.innings && m.status === 'live' ? 'Yet to bat' : 'Did not bat'}</b> <span className="text-muted">{waiting.map((p, i) => <span key={p}>{i > 0 && ', '}<PlayerLink name={p} /></span>)}</span></p>}
            {falls.length > 0 && <p className="mt-1"><b>Fall of wickets</b> <span className="text-muted">{falls.map((b) => `${b.score.runs}/${b.score.wickets} (${b.wicket!.playerOut}, ${at(b)})`).join(', ')}</span></p>}
            <div className="mt-3"><BowlTable lines={c.bowling} balls={balls} innings={c.innings} /></div>
          </article>
        );
      })}
    </section>
  );
}

export function Overs({ m, balls }: { m: MatchView; balls: Ball[] }) {
  const overs = useMemo(() => oversOf(balls).reverse(), [balls]);
  if (!overs.length) return <Nothing title="No overs yet" />;
  return (
    <section aria-label="Overs">
      <ol className={`${frame} overflow-hidden bg-paper wide:rounded-[20px]`}>
        {overs.map((o) => {
          const end = o.at(-1)!;
          return (
            <li key={o[0].seq} className="grid grid-cols-[4.2rem_1fr] items-center gap-x-3 gap-y-1 border-b border-l-6 border-b-line px-3 py-3" style={{ borderLeftColor: kitOf(m, end.battingTeam).color }}>
              <p className="font-display text-[1.1rem]/[1.1] font-extrabold">Over {end.over}<small className="block font-sans font-normal text-muted">{runsIn(o)} {runsIn(o) === 1 ? 'run' : 'runs'}</small></p>
              <div>
                <p className="flex flex-wrap justify-between gap-x-4"><span>{[...new Set(o.map((b) => b.bowler))].join(', ')} to {[...new Set(o.map((b) => b.batter))].join(', ')}</span><b>{shortOf(m, end.battingTeam)} {end.score.runs}/{end.score.wickets}</b></p>
                <p className="mt-1 flex flex-wrap gap-[.35rem]">{o.map((b) => <Chip key={b.seq} b={b} />)}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function Squads({ m, balls }: { m: MatchView; balls: Ball[] }) {
  const cards = useMemo(() => buildScorecard(balls), [balls]);
  return (
    <section className={`${frame} grid grid-cols-2 gap-px bg-line wide:gap-4 wide:bg-transparent`} aria-label="Squads">
      {m.teams.map((t) => {
        const bat = cards.find((c) => c.team === t.name), bowl = cards.find((c) => c.team !== t.name);
        return (
          <article key={t.name} className={panel}>
            <h2 className={`${band} mb-2 font-display text-[1.25rem]/[1.2] font-extrabold wide:border-b-5`} style={{ '--team': kitOf(m, t.name).color, '--on-team': kitOf(m, t.name).on, borderColor: kitOf(m, t.name).color } as CSSProperties}>{t.name}</h2>
            <ol>{t.players.map((p) => {
              const b = bat?.batting.find((x) => x.name === p), w = bowl?.bowling.find((x) => x.name === p);
              return <li key={p} className="relative border-b border-line py-[.45rem] last:border-0"><b className="font-semibold"><PlayerLink name={p} row /></b><small className="block text-muted">{[b && `${b.runs} (${b.balls})`, w && `${w.wickets}/${w.runs}`].filter(Boolean).join(', ') || 'Playing XI'}</small></li>;
            })}</ol>
          </article>
        );
      })}
    </section>
  );
}

/** Both innings on one chart: total runs at the end of each over. */
export function RunRace({ m, cards }: { m: MatchView; cards: InningsCard[] }) {
  if (!cards.some((c) => c.overs.length > 1)) return null;
  const W = 340, H = 150;
  const max = Math.max(60, ...cards.map((c) => c.runs)) * 1.08;
  const lines = cards.map((c) => {
    let total = 0;
    const pts = [[0, 0], ...c.overs.map((o) => [o.over, (total += o.runs)])].map(([x, y]) => [26 + (x / m.oversLimit) * (W - 80), H - 18 - (y / max) * (H - 28)]);
    return { c, pts, end: pts.at(-1)!, wickets: c.overs.filter((o) => o.wickets).map((o) => pts[c.overs.indexOf(o) + 1]) };
  });
  const clash = lines.length === 2 && Math.abs(lines[0].end[1] - lines[1].end[1]) < 16 && Math.abs(lines[0].end[0] - lines[1].end[0]) < 60;
  return (
    <article className={`${panel} ${frame} mb-3`}>
      <h2 className={`${heading} mb-[.4rem]`}>Run race</h2>
      <svg className="block w-full max-w-[640px]" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={cards.map((c) => `${c.team} ${c.runs} after ${oversText(c.legal)} overs`).join('. ')}>
        {[0, 5, 10, 15, 20].filter((o) => o <= m.oversLimit).map((o) => { const x = 26 + (o / m.oversLimit) * (W - 80); return <g key={o}><path d={`M${x} 6V${H - 18}`} stroke="#dfe3ee" /><text className="fill-muted font-sans text-[10px] font-semibold" x={x} y={H - 4} textAnchor="middle">{o}</text></g>; })}
        {lines.map(({ c, pts, end, wickets }, i) => {
          const kit = kitOf(m, c.team);
          return (
            <g key={c.innings}>
              <polyline points={pts.map((p) => p.join()).join(' ')} fill="none" stroke={kit.color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
              {wickets.map(([x, y], k) => <circle key={k} cx={x} cy={y} r="3.6" fill="#fff" stroke="#d3122a" strokeWidth="2" />)}
              <text className="fill-ink font-display text-[12px] font-extrabold" x={end[0] + 7} y={end[1] + 4 + (i ? 12 : clash ? -9 : 0)}>{shortOf(m, c.team)} {c.runs}</text>
            </g>
          );
        })}
      </svg>
      <p className="text-muted">Total after each over. Red rings are overs with a wicket.</p>
    </article>
  );
}

/** Runs in each over. */
function OverBars({ m, card }: { m: MatchView; card: InningsCard }) {
  const W = 340, H = 120, top = Math.max(12, ...card.overs.map((o) => o.runs)), step = (W - 30) / m.oversLimit;
  return (
    <article className={`${panel} ${frame} mb-3`}>
      <h2 className={`${heading} mb-[.4rem]`}>{card.team}, runs in each over</h2>
      <svg className="block w-full max-w-[640px]" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={card.overs.map((o) => `Over ${o.over}: ${o.runs}${o.wickets ? `, ${o.wickets} out` : ''}`).join('. ')}>
        {card.overs.map((o) => {
          const x = 20 + (o.over - 1) * step, h = (o.runs / top) * (H - 42);
          return (
            <g key={o.over}>
              <rect x={x + 1} y={H - 18 - h} width={step - 2} height={h} rx="2" fill={kitOf(m, card.team).color} />
              {Array.from({ length: o.wickets }, (_, i) => <circle key={i} cx={x + step / 2} cy={H - 24 - h - i * 7} r="3" fill="#d3122a" />)}
              {(o.over === 1 || o.over % 5 === 0) && <text className="fill-muted font-sans text-[10px] font-semibold" x={x + step / 2} y={H - 4} textAnchor="middle">{o.over}</text>}
            </g>
          );
        })}
        <path d={`M20 ${H - 17.5}H${W - 10}`} stroke="#868db0" />
        <text className="fill-muted font-sans text-[10px]" x="16" y={H - 15} textAnchor="end">0</text><text className="fill-muted font-sans text-[10px]" x="16" y="28" textAnchor="end">{top}</text>
      </svg>
      <p className="text-muted">Each red dot is a wicket.</p>
    </article>
  );
}

export function Graphs({ m, balls }: { m: MatchView; balls: Ball[] }) {
  const cards = useMemo(() => buildScorecard(balls), [balls]);
  if (!cards.some((c) => c.overs.length > 1)) return <Nothing title="No graphs yet" />;
  return <section aria-label="Graphs"><RunRace m={m} cards={cards} />{[...cards].reverse().map((c) => <OverBars key={c.innings} m={m} card={c} />)}</section>;
}
