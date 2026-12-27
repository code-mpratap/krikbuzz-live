import { useState, type CSSProperties, type ReactNode } from 'react';
import type { MatchView } from '../../shared/types.ts';
import type { Session } from './api.ts';
import { Link } from './Link.tsx';
import { Player, roundsOf, useResults } from './Result.tsx';
import { kitOf } from './teams.ts';
import { bright, heading, link, primary } from './ui.ts';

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

function Card({ title, venue, text, sides, children }: { title: string; venue: string; text: string; sides: Side[]; children: ReactNode }) {
  return (
    <li className="border-b border-line px-4 py-4 last:border-0" aria-label={title}>
      <small className="text-muted">{venue}</small>
      {sides.map((s) => (
        <p key={s.name} className={`flex items-center gap-3 py-[.15rem] text-[1.1rem] ${s.strong ? 'font-bold' : ''}`}>
          <span className="h-5 w-[6px] rounded-full" style={{ background: s.color }} /><span className="flex-1">{s.name}</span><span className="tabular-nums">{s.score}</span>
        </p>
      ))}
      <p className="mt-1 font-semibold">{text}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-5">{children}</div>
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
  if (!top) return <main className="grid gap-3 p-4" aria-busy="true"><p className="sr-only">Loading matches</p><div className="h-[320px] animate-beat rounded-[20px] bg-[#c3caea]" /></main>;
  const kit = kitOf(top, top.battingTeam);
  const lists = {
    Live: matches.filter((m) => m.status !== 'upcoming' && m.status !== 'completed'),
    Recent: results,
    Upcoming: matches.filter((m) => m.status === 'upcoming'),
  };
  return (
    <main className="pb-12" style={{ '--team': kit.color, '--on-team': kit.on } as CSSProperties}>
      <section className="bg-team px-4 py-8 text-on-team transition-colors duration-800 wide:px-gutter wide:py-14" aria-label="Featured match">
        <p className="flex items-center gap-2 font-semibold">{top.running && <span className="size-[9px] animate-beat rounded-full bg-current" />}{statusOf(top)} from {top.venue}</p>
        <h1 className="mt-2 font-display text-[clamp(2rem,6vw,3.6rem)]/[1.05] font-extrabold text-balance">{top.title}</h1>
        <div className="mt-4 flex flex-wrap items-end gap-x-8 gap-y-3">
          <p>
            <span className="block font-semibold">{top.battingTeam}</span>
            <span className="font-display text-[clamp(4.5rem,18vw,9rem)]/[.9] font-extrabold tracking-[-.03em] tabular-nums">{top.score.runs}<span className="text-[.58em] tracking-normal">/{top.score.wickets}</span></span>
          </p>
          <p className="pb-2 text-[1.1rem] font-semibold">{top.score.overs} overs<br />{line(top)}</p>
        </div>
        <Link to={`/?match=${top.id}`} className={`${primary} mt-6 inline-grid place-items-center px-6 no-underline`}>Watch ball by ball</Link>
      </section>

      <div className="grid gap-8 px-4 pt-8 wide:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)] wide:px-gutter">
        <div className="grid content-start gap-7">
          <section aria-label="Matches">
            <div className="mb-3 flex gap-[.4rem]" role="group" aria-label="Which matches">
              {TABS.map((name) => <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)} className="min-h-[44px] rounded-[22px] bg-tint px-4 font-bold aria-pressed:bg-night aria-pressed:text-white">{name}</button>)}
            </div>
            {tab === 'Recent' && !results ? <p className="text-muted">Loading…</p> : !lists[tab]?.length ? <p className="text-muted">{EMPTY[tab]}</p> : (
              <ul className="overflow-hidden rounded-[20px] bg-paper">
                {tab === 'Recent' ? results!.map((r) => {
                  const m = matches.find((x) => x.id === r.matchId);
                  return (
                    <Card key={r.matchId} title={r.title} venue={r.venue} text={r.result}
                      sides={r.innings.map((i) => ({ name: i.team, color: m && kitOf(m, i.team).color, score: `${i.runs}/${i.wickets} (${i.overs})`, strong: r.result.startsWith(`${i.team} won`) }))}>
                      <Player result={r} />
                      {/* A match that has started again shows its new balls, so it has no page for the old ones. */}
                      {m?.status === 'completed' && <Links id={r.matchId} />}
                    </Card>
                  );
                }) : (lists[tab] as MatchView[]).map((m) => <Card key={m.id} title={m.title} venue={m.venue} text={m.status === 'upcoming' ? 'Not started yet' : `${m.running ? '' : 'Paused. '}${m.innings === 1 && m.status === 'live' ? 'First innings' : line(m)}`} sides={sidesOf(m)}><Links id={m.id} upcoming={m.status === 'upcoming'} /></Card>)}
              </ul>
            )}
          </section>
        </div>
        <section className="self-start rounded-[20px] bg-night p-6 text-white" aria-label="Your account">
          {session ? (
            <>
              <h2 className={heading}>Good to see you, {session.user.name}</h2>
              <p className="mt-2">{session.user.role === 'admin' ? 'Start, pause and create matches from the admin dashboard.' : 'See your points, your place and how your last calls went.'}</p>
              <Link to={session.user.role === 'admin' ? '/admin' : '/dashboard'} className={`${bright} mt-4 inline-grid place-items-center no-underline`}>{session.user.role === 'admin' ? 'Open admin dashboard' : 'Open my dashboard'}</Link>
            </>
          ) : (
            <>
              <h2 className={heading}>Call the next over</h2>
              <p className="mt-2">Guess how many runs it brings. Get the range right for 10 points, one range off for 3. An account also lets you chat and ask about the match.</p>
              <button className={`${bright} mt-4`} onClick={onJoin}>Create a free account</button>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
