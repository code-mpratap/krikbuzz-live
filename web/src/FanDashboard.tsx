import { useEffect, useState } from 'react';
import type { FanDashboard as Data, MatchView } from '../../shared/types.ts';
import { api, type Session } from './api.ts';
import { Link } from './Link.tsx';
import { errorText, heading, panel, primary } from './ui.ts';

const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

export function FanDashboard({ session, matches }: { session: Session; matches: MatchView[] }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const load = () => api<Data>('/me/dashboard').then((d) => { setData(d); setError(''); }, (e: Error) => setError(e.message));
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 10_000);
    return () => clearInterval(t);
  }, []);
  const total = data?.matches.reduce((t, m) => t + m.points, 0) ?? 0;
  const settled = data?.matches.reduce((t, m) => t + m.settled, 0) ?? 0;
  const correct = data?.matches.reduce((t, m) => t + m.correct, 0) ?? 0;
  const open = matches.find((m) => m.nextOver);

  return (
    <main className="pb-12">
      <section className="bg-night px-4 pt-6 pb-8 text-white wide:px-gutter wide:py-10" aria-label="Your points">
        <h1 className="font-display text-[1.6rem]/[1.2] font-bold">{session.user.name}'s dashboard</h1>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
          <p className="flex items-end gap-3"><b className="font-display text-[clamp(5rem,20vw,8rem)]/[.85] font-extrabold text-six tabular-nums">{total}</b><span className="pb-1">points in the<br />last 24 hours</span></p>
          <p className="font-semibold">{settled ? `${correct} of ${settled} overs exactly right` : 'No finished predictions yet'}</p>
          {open && <Link to={`/?match=${open.id}`} className="inline-grid min-h-[46px] place-items-center rounded-[12px] bg-six px-5 font-bold text-ink no-underline hover:bg-[#ffeb85]">Predict over {open.nextOver!.over}</Link>}
        </div>
      </section>
      {error && <p className={`${errorText} px-4 pt-4 wide:px-gutter`} role="alert">{error}</p>}
      <div className="grid items-start gap-4 pt-4 wide:grid-cols-2 wide:px-gutter wide:pt-6">
        <section className={panel} aria-labelledby="place-h">
          <h2 id="place-h" className={`${heading} mb-1`}>Your place</h2>
          {!data ? <p className="text-muted">Loading…</p> : !data.matches.length ? <p className="text-muted">Predict one over to get on a leaderboard.</p> : (
            <ul>{data.matches.map((m) => (
              <li key={m.matchId} className="flex items-center gap-4 border-b border-line py-3 last:border-0">
                <b className="min-w-14 font-display text-[1.7rem]/none font-extrabold">{nth(m.place)}</b>
                <span className="min-w-0 flex-1"><Link to={`/?match=${m.matchId}`} className="font-semibold">{m.title}</Link><small className="block text-muted">of {m.fans} {m.fans === 1 ? 'fan' : 'fans'}, {m.correct} exactly right</small></span>
                <b className="font-display text-[1.3rem]/none font-extrabold">{m.points}</b>
              </li>
            ))}</ul>
          )}
        </section>
        <section className={panel} aria-labelledby="recent-h">
          <h2 id="recent-h" className={`${heading} mb-1`}>Your last predictions</h2>
          {!data ? <p className="text-muted">Loading…</p> : !data.recent.length ? <><p className="mb-3 text-muted">Nothing here yet. Pick a range before the next over starts.</p>{open && <Link to={`/?match=${open.id}`} className={`${primary} inline-grid place-items-center no-underline`}>Go to the match</Link>}</> : (
            <ul>{data.recent.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-4 border-b border-line py-[.6rem] last:border-0">
                <span><b className="font-semibold">Over {p.over}: you said {p.bucket}</b><small className="block text-muted">{p.title}, innings {p.innings}</small></span>
                <span className={`rounded-[10px] px-3 py-1 font-semibold whitespace-nowrap ${p.points === null ? 'bg-tint' : p.points === 10 ? 'bg-six' : p.points === 3 ? 'bg-mint' : 'bg-mist'}`}>{p.points === null ? 'Waiting' : p.actualRuns === null ? 'Not bowled' : `Got ${p.actualRuns}, +${p.points}`}</span>
              </li>
            ))}</ul>
          )}
        </section>
      </div>
    </main>
  );
}
