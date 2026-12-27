import type { CSSProperties } from 'react';
import type { MatchView } from '../../shared/types.ts';
import type { Session } from './api.ts';
import { Link } from './Link.tsx';
import { kitOf, shortOf } from './teams.ts';
import { bright, heading, primary } from './ui.ts';

export const statusOf = (m: MatchView) => (m.status === 'upcoming' ? 'Not started' : m.status === 'completed' ? 'Finished' : !m.running ? 'Paused' : 'Live');
const line = (m: MatchView) => m.result ?? (m.status === 'upcoming' ? m.venue : m.target && m.status === 'live'
  ? `${m.battingTeam} need ${m.target - m.score.runs} more to win` : m.status === 'innings_break' ? `Innings break. ${m.bowlingTeam} need ${m.target}` : `First innings at ${m.venue}`);

export function Home({ matches, session, onJoin }: { matches: MatchView[]; session: Session | null; onJoin: () => void }) {
  const top = matches.find((m) => m.running) ?? matches[0];
  if (!top) return <main className="grid gap-3 p-4" aria-busy="true"><p className="sr-only">Loading matches</p><div className="h-[320px] animate-beat rounded-[20px] bg-[#c3caea]" /></main>;
  const kit = kitOf(top, top.battingTeam);
  const rest = matches.filter((m) => m !== top);
  const groups: [string, MatchView[]][] = [
    ['Also on now', rest.filter((m) => m.running)],
    ['Coming up', rest.filter((m) => m.status === 'upcoming')],
    ['Paused', rest.filter((m) => !m.running && m.status !== 'upcoming' && m.status !== 'completed')],
    ['Finished', rest.filter((m) => m.status === 'completed')],
  ];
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
          {groups.filter(([, list]) => list.length).map(([name, list]) => (
            <section key={name} aria-label={name}>
              <h2 className={`${heading} mb-2`}>{name}</h2>
              <ul className="overflow-hidden rounded-[20px] bg-paper">
                {list.map((m) => (
                  <li key={m.id} className="border-b border-line last:border-0">
                    <Link to={`/?match=${m.id}`} className="grid grid-cols-[6px_1fr_auto] items-center gap-x-4 px-4 py-3 no-underline hover:bg-tint">
                      <span className="h-full min-h-[44px] rounded-full" style={{ background: kitOf(m, m.battingTeam).color }} />
                      <span><b className="block">{m.title}</b><small className="text-muted">{line(m)}</small></span>
                      {m.status !== 'upcoming' && <span className="text-right"><b className="font-display text-[1.4rem]/none font-extrabold tabular-nums">{m.score.runs}/{m.score.wickets}</b><small className="block text-muted">{shortOf(m, m.battingTeam)}, {m.score.overs} ov</small></span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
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
