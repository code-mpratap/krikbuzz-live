import { useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { oversText } from '../../shared/cricket.ts';
import { playerIn } from '../../shared/player.ts';
import type { Ball, MatchView, WicketKind } from '../../shared/types.ts';
import { BAT, landing, OVAL } from './Ground.tsx';
import { Chip } from './MatchSections.tsx';
import { kitOf } from './teams.ts';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const TOOK: Record<WicketKind, string> = { caught: 'Caught', stumped: 'Stumped', 'run out': 'Ran out', bowled: 'Bowled', lbw: 'LBW' };

function Part({ title, big, small, facts, children }: { title: string; big: string; small: string; facts: [string, string | number][]; children?: ReactNode }) {
  return (
    <section className="border-b border-line px-5 py-4 last:border-0" aria-label={title}>
      <h3 className="font-semibold text-muted">{title}</h3>
      <p className="font-display text-[2.6rem]/none font-extrabold tabular-nums">{big} <span className="font-sans text-[1rem] font-normal">{small}</span></p>
      <dl className="mt-3 grid grid-cols-4 rounded-[14px] bg-mist py-2 text-center">
        {facts.map(([name, value]) => <div key={name} className="flex flex-col-reverse"><dt className="text-[.82rem] text-muted">{name}</dt><dd className="font-display text-[1.3rem]/[1.2] font-extrabold tabular-nums">{value}</dd></div>)}
      </dl>
      {children}
    </section>
  );
}

/** Where the runs went, drawn from the balls that say so. */
function Shots({ faced }: { faced: Ball[] }) {
  const hits = faced.filter((b) => b.batRuns > 0 && b.zone);
  if (!hits.length) return null;
  const zones = new Map<string, number>();
  for (const b of hits) zones.set(b.zone, (zones.get(b.zone) ?? 0) + b.batRuns);
  const [zone, runs] = [...zones].sort((a, b) => b[1] - a[1])[0];
  const said = `Most runs towards ${zone}: ${runs}`;
  return (
    <figure className="mt-4">
      <svg className="mx-auto block w-full max-w-[300px]" viewBox="24 28 352 254" role="img" aria-label={`Where the runs went. ${said}.`}>
        <ellipse cx={OVAL.x} cy={OVAL.y} rx={OVAL.rx} ry={OVAL.ry} fill="#1f9a50" />
        <ellipse cx={OVAL.x} cy={OVAL.y} rx={OVAL.rx - 4} ry={OVAL.ry - 4} fill="none" stroke="#fff" strokeWidth="3" />
        <rect x="188" y="112" width="24" height="92" rx="2" fill="#dcbf85" />
        {hits.map((b) => { const p = landing(b); return <line key={b.seq} x1={BAT.x} y1={BAT.y} x2={p.x} y2={p.y} stroke={b.batRuns === 6 ? '#ffe14d' : '#fff'} strokeOpacity={b.batRuns >= 4 ? 1 : 0.6} strokeWidth={b.batRuns >= 4 ? 4 : 2} strokeLinecap="round" />; })}
      </svg>
      <figcaption className="mt-2 text-center"><b>{said}</b><small className="block text-muted">Thick lines are fours, yellow lines are sixes.</small></figcaption>
    </figure>
  );
}

export function PlayerCard({ m, balls, name, onClose }: { m: MatchView; balls: Ball[]; name: string; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const { batting, bowling, fielding } = useMemo(() => playerIn(balls, name), [balls, name]);
  const team = m.teams.find((t) => t.players.includes(name));
  if (!team) return null;
  const kit = kitOf(m, team.name);
  const live = m.status === 'live';
  const now = live && m.striker === name ? 'On strike now' : live && m.nonStriker === name ? 'Batting now' : live && m.bowler === name ? 'Bowling now' : null;
  const rate = (runs: number, per: number, of: number) => (of ? ((runs * per) / of).toFixed(per === 6 ? 1 : 0) : '-');
  return (
    <dialog
      ref={(d) => { box.current = d; if (d && !d.open) d.showModal(); }} onClose={onClose} aria-labelledby="player-name"
      onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
      style={{ '--team': kit.color, '--on-team': kit.on } as CSSProperties}
      className="m-auto max-h-[min(88dvh,820px)] w-[min(440px,calc(100vw-1.5rem))] overflow-hidden rounded-[28px] border-4 border-night bg-paper text-ink backdrop:bg-night/70 open:flex open:flex-col motion-safe:open:animate-pop"
    >
      <header className="flex flex-none items-start justify-between gap-3 bg-team py-4 pr-3 pl-5 text-on-team">
        <div>
          <p className="font-semibold">{team.name}</p>
          <h2 id="player-name" className="font-display text-[1.9rem]/[1.05] font-extrabold">{name}</h2>
          {now && <p className="mt-2 inline-block rounded-full bg-night px-3 py-[.1rem] text-[.9rem] font-bold text-white">{now}</p>}
        </div>
        <button className="grid size-[44px] flex-none place-items-center rounded-full bg-night text-white hover:bg-[#303c80]" aria-label="Close" onClick={() => box.current!.close()}>
          <svg className="size-[20px] stroke-current stroke-[2.5] [stroke-linecap:round]" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>
        </button>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain" tabIndex={0} role="group" aria-label="In this match">
        {batting && (
          <Part title="Batting" big={`${batting.runs}${batting.out ? '' : '*'}`} small={`off ${plural(batting.balls, 'ball')}, ${batting.out ?? 'not out'}`}
            facts={[['Strike rate', rate(batting.runs, 100, batting.balls)], ['Fours', batting.fours], ['Sixes', batting.sixes], ['Dots', batting.dots]]}>
            <Shots faced={batting.faced} />
            {batting.against.length > 0 && <><h4 className="mt-4 font-semibold text-muted">Against each bowler</h4><ul>{batting.against.map((v) => <li key={v.name} className="flex justify-between gap-3 border-b border-line py-[.4rem] last:border-0"><span>{v.name}</span><span className="tabular-nums"><b>{v.runs}</b> off {v.balls}{v.out && <b className="text-ball">, out</b>}</span></li>)}</ul></>}
            {batting.faced.length > 0 && <><h4 className="mt-4 mb-2 font-semibold text-muted">Every ball faced</h4><p className="flex flex-wrap gap-[.35rem]">{batting.faced.map((b) => <Chip key={b.seq} b={b} />)}</p></>}
          </Part>
        )}
        {bowling && (
          <Part title="Bowling" big={`${bowling.wickets}/${bowling.runs}`} small={`in ${oversText(bowling.legal)} overs`}
            facts={[['Economy', rate(bowling.runs, 6, bowling.legal)], ['Wickets', bowling.wickets], ['Dots', bowling.dots], ['Extras', bowling.bowled.filter((b) => b.extraType === 'wide' || b.extraType === 'noball').length]]}>
            {bowling.victims.length > 0 && <><h4 className="mt-4 font-semibold text-muted">Wickets</h4><ul>{bowling.victims.map((v) => <li key={v.name} className="flex justify-between gap-3 border-b border-line py-[.4rem] last:border-0"><b>{v.name}</b><span>{TOOK[v.kind].replace(/^(?!LBW)./, (x) => x.toLowerCase())}</span></li>)}</ul></>}
            <h4 className="mt-4 mb-2 font-semibold text-muted">Every ball bowled</h4>
            <p className="flex flex-wrap gap-[.35rem]">{bowling.bowled.map((b) => <Chip key={b.seq} b={b} />)}</p>
          </Part>
        )}
        {fielding && (
          <section className="px-5 py-4" aria-label="Fielding">
            <h3 className="font-semibold text-muted">Fielding</h3>
            <ul>{fielding.map((f) => <li key={f.playerOut} className="py-[.2rem]">{TOOK[f.kind]} <b>{f.playerOut}</b></li>)}</ul>
          </section>
        )}
        {!batting && !bowling && !fielding && <p className="px-5 py-8 text-center">{m.status === 'upcoming' ? `In the playing XI. The match has not started yet.` : `In the playing XI. No ball faced or bowled yet.`}</p>}
      </div>
    </dialog>
  );
}
