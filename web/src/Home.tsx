import { useState, type CSSProperties, type ReactNode } from 'react';
import type { MatchView } from '../../shared/types.ts';
import type { Session } from './api.ts';
import { BackToTop } from './BackToTop.tsx';
import { Ground } from './Ground.tsx';
import { Tour } from './HomeTour.tsx';
import { Link } from './Link.tsx';
import { Player, roundsOf, useResults } from './Result.tsx';
import { kitOf, shortOf } from './teams.ts';
import { bright, link, primary } from './ui.ts';
import { useRecentBalls } from './useRecentBalls.ts';

export const statusOf = (m: MatchView) => (m.status === 'upcoming' ? 'Not started' : m.status === 'completed' ? 'Finished' : !m.running ? 'Paused' : 'Live');
const line = (m: MatchView) => m.result ?? (m.status === 'upcoming' ? m.venue : m.target && m.status === 'live'
  ? `${m.battingTeam} need ${m.target - m.score.runs} more to win` : m.status === 'innings_break' ? `Innings break. ${m.bowlingTeam} need ${m.target}` : `First innings at ${m.venue}`);

const TABS = ['Live', 'Recent', 'Upcoming'] as const;
const EMPTY = { Live: 'No match is on right now.', Recent: 'No match has finished yet.', Upcoming: 'Nothing is planned. Every match is already on.' };

interface Side { name: string; color?: string; score: string; strong: boolean }
/** The side that batted first comes first. */
function sidesOf(m: MatchView): Side[] {
  const side = (name: string, s: { runs: number; wickets: number; overs: string } | null, strong: boolean) =>
    ({ name, color: kitOf(m, name).color, score: s ? `${s.runs}/${s.wickets} (${s.overs})` : m.status === 'upcoming' ? '' : 'Yet to bat', strong });
  if (m.status === 'upcoming') return m.teams.map((t) => side(t.name, null, false));
  return m.innings === 2 ? [side(m.bowlingTeam, m.firstInnings, false), side(m.battingTeam, m.score, true)] : [side(m.battingTeam, m.score, true), side(m.bowlingTeam, null, false)];
}

function Card({ title, venue, status, text, sides, children }: { title: string; venue: string; status: string; text: string; sides: Side[]; children: ReactNode }) {
  return (
    <li className="flex flex-col rounded-[20px] bg-paper p-5" aria-label={title}>
      <p className="mb-2 flex items-center justify-between gap-3"><small className="text-muted">{venue}</small><small className={`flex items-center gap-[.35rem] rounded-full px-3 py-[.1rem] font-bold ${status === 'Live' ? 'bg-ball text-white' : 'bg-tint'}`}>{status === 'Live' && <span className="size-[7px] animate-beat rounded-full bg-current" />}{status}</small></p>
      {sides.map((s) => (
        <p key={s.name} className={`flex items-center gap-3 py-[.15rem] text-[1.1rem] ${s.strong ? 'font-bold' : ''}`}>
          <span className="h-5 w-[6px] rounded-full" style={{ background: s.color }} /><span className="flex-1 leading-tight">{s.name}</span><span className="whitespace-nowrap tabular-nums">{s.score}</span>
        </p>
      ))}
      <p className="mt-2 border-t border-line pt-2 font-semibold">{text}</p>
      <div className="mt-auto flex flex-wrap items-center gap-x-5 pt-1">{children}</div>
    </li>
  );
}
const Links = ({ id, upcoming }: { id: string; upcoming?: boolean }) => (
  <>
    <Link to={`/?match=${id}`} className={link}>{upcoming ? 'Match page' : 'Live score'}</Link>
    {!upcoming && <Link to={`/?match=${id}&tab=scorecard`} className={link}>Scorecard</Link>}
  </>
);

export function Home({ matches, session, onJoin }: { matches: MatchView[]; session: Session | null; onJoin: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Live');
  const results = useResults(roundsOf(matches));
  const top = matches.find((m) => m.running) ?? matches[0];
  const balls = useRecentBalls(top);
  if (!top) return <main className="grid gap-3 p-4" aria-busy="true"><p className="sr-only">Loading matches</p><div className="h-[320px] animate-beat rounded-[20px] bg-[#c3caea]" /></main>;
  const kit = kitOf(top, top.battingTeam);
  const lists = {
    Live: matches.filter((m) => m.status !== 'upcoming' && m.status !== 'completed'),
    Recent: results,
    Upcoming: matches.filter((m) => m.status === 'upcoming'),
  };
  const on = lists.Live.filter((m) => m.running);
  const counts: [number, string][] = [
    [on.length, on.length === 1 ? 'match on now' : 'matches on now'],
    [on.reduce((t, m) => t + m.score.runs + (m.firstInnings?.runs ?? 0), 0), 'runs in them so far'],
    [matches.reduce((t, m) => t + m.teams[0].players.length + m.teams[1].players.length, 0), 'players in the line-ups'],
  ];
  const door = 'inline-grid place-items-center no-underline';
  return (
    <main style={{ '--team': kit.color, '--on-team': kit.on } as CSSProperties}>
      <section className="bg-team text-on-team transition-colors duration-800" aria-label="Featured match">
        <div className="grid items-center gap-x-12 gap-y-6 px-4 py-8 wide:min-h-[calc(100svh-8.4rem)] wide:py-5 wide:grid-cols-[1.05fr_1fr] wide:px-gutter">
          <div>
            <h1 className="font-display text-[clamp(2.7rem,6.2vw,5.2rem)]/[.98] font-extrabold tracking-[-.02em] text-balance">Feel every ball as it is bowled.</h1>
            <p className="mt-4 max-w-[40ch] text-[1.15rem]">Live scores, commentary in English and Hindi, and an over to predict before it starts.</p>
            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2">
              <Link to={`/?match=${top.id}`} className={`${primary} ${door} px-6`}>Watch ball by ball</Link>
              <a href="#matches" className={`${link} font-bold`}>See all matches</a>
            </div>
          </div>
          <div className="mx-auto w-full max-w-[560px] wide:max-w-[min(560px,calc((100svh-18.8rem)*1.29))]">
            <Ground key={top.id} m={top} balls={balls} />
            <div className="mt-3 flex items-center justify-between gap-4 rounded-[20px] bg-night px-5 py-3 text-white">
              <p className="leading-tight"><small className="flex items-center gap-2">{top.running && <span className="size-[8px] animate-beat rounded-full bg-six" />}{statusOf(top)}</small><b className="block text-[1.05rem]">{top.title}</b><small>{line(top)}</small></p>
              <p className="text-right"><small>{shortOf(top, top.battingTeam)}</small><span className="block font-display text-[2.4rem]/none font-extrabold whitespace-nowrap tabular-nums">{top.score.runs}/{top.score.wickets}</span><small>{top.score.overs} overs</small></p>
            </div>
          </div>
        </div>
        <dl className="grid grid-cols-3 bg-night px-4 py-4 text-white wide:px-gutter" aria-label="Right now">
          {counts.map(([n, what]) => <div key={what} className="flex flex-col-reverse justify-end border-l border-white/25 px-3 first:border-0 first:pl-0 wide:flex-row-reverse wide:items-baseline wide:gap-3 wide:px-8"><dt className="leading-tight text-[#c3caea]">{what}</dt><dd className="font-display text-[2.1rem]/[1.1] font-extrabold tabular-nums wide:text-[2.8rem]">{n.toLocaleString('en-IN')}</dd></div>)}
        </dl>
      </section>

      <section id="matches" className="px-4 py-14 wide:px-gutter wide:py-20" aria-label="Matches">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <h2 className="font-display text-[clamp(2rem,5vw,3.4rem)]/[1.05] font-extrabold">Pick a match</h2>
          <div className="flex gap-[.4rem]" role="group" aria-label="Which matches">
            {TABS.map((name) => <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)} className="min-h-[44px] rounded-[22px] bg-tint px-4 font-bold aria-pressed:bg-night aria-pressed:text-white">{name}</button>)}
          </div>
        </div>
        {tab === 'Recent' && !results ? <p className="text-muted">Loading…</p> : !lists[tab]?.length ? <p className="text-muted">{EMPTY[tab]}</p> : (
          <ul className="grid gap-4 wide:grid-cols-3">
            {tab === 'Recent' ? results!.map((r) => {
              const m = matches.find((x) => x.id === r.matchId);
              return (
                <Card key={r.matchId} title={r.title} venue={r.venue} status="Result" text={r.result}
                  sides={r.innings.map((i) => ({ name: i.team, color: m && kitOf(m, i.team).color, score: `${i.runs}/${i.wickets} (${i.overs})`, strong: r.result.startsWith(`${i.team} won`) }))}>
                  <Player result={r} />
                  {/* A match that has started again shows its new balls, so it has no page for the old ones. */}
                  {m?.status === 'completed' && <Links id={r.matchId} />}
                </Card>
              );
            }) : (lists[tab] as MatchView[]).map((m) => <Card key={m.id} title={m.title} venue={m.venue} status={m.status === 'upcoming' ? 'Upcoming' : statusOf(m)} text={m.status === 'upcoming' ? 'Not started yet' : m.innings === 1 && m.status === 'live' ? 'First innings' : line(m)} sides={sidesOf(m)}><Links id={m.id} upcoming={m.status === 'upcoming'} /></Card>)}
          </ul>
        )}
      </section>

      <Tour m={top} balls={balls} result={results?.find((r) => r.matchId === top.id) ?? results?.[0]} />

      <div className="overflow-x-clip bg-paper">
        <section className="-mx-[10vw] rounded-t-[50%_5rem] bg-night px-[calc(10vw+1rem)] pt-24 pb-14 text-white wide:px-[calc(10vw+var(--spacing-gutter))]" aria-label="Your account">
          {session ? (
            <>
              <h2 className={closing}>Good to see you, {session.user.name}.</h2>
              <p className="mt-4 max-w-[48ch] text-[1.15rem]">{session.user.role === 'admin' ? 'Start, pause and create matches from the admin dashboard.' : 'See your points, your place and how your last calls went.'}</p>
              <Link to={session.user.role === 'admin' ? '/admin' : '/dashboard'} className={`${bright} mt-6 ${door}`}>{session.user.role === 'admin' ? 'Open admin dashboard' : 'Open my dashboard'}</Link>
            </>
          ) : (
            <>
              <h2 className={closing}>The next over is yours to call.</h2>
              <p className="mt-4 max-w-[48ch] text-[1.15rem]">Watching needs no account. With a free one you can predict overs, chat with other fans and ask about the match.</p>
              <button className={`${bright} mt-6`} onClick={onJoin}>Create a free account</button>
            </>
          )}
          <footer className="mt-16 flex flex-wrap items-center justify-between gap-4 border-t border-white/20 pt-5 text-[#c3caea]"><div><b className="font-display text-[1.2rem] text-white">Krikbuzz Live</b><p>The teams and players here are made up, and their matches are simulated.</p></div><BackToTop className="min-h-[44px] rounded-[12px] px-4 font-bold text-white inset-ring-2 inset-ring-white/50 hover:bg-white/10" /></footer>
        </section>
      </div>
    </main>
  );
}
const closing = 'max-w-[16ch] font-display text-[clamp(2.2rem,6vw,4.4rem)]/[1] font-extrabold text-balance';
