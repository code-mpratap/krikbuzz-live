import { useEffect, useState } from 'react';
import type { AdminOverview, MatchView } from '../../shared/types.ts';
import { api } from './api.ts';
import { statusOf } from './Home.tsx';
import { Link } from './Link.tsx';
import { bright, errorText, heading, panel, quiet } from './ui.ts';

export function AdminDashboard({ matches, onChange, onNew }: { matches: MatchView[]; onChange: () => Promise<void>; onNew: () => void }) {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    const load = () => api<AdminOverview>('/admin/overview').then(setData, (e: Error) => setError(e.message));
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 5000);
    return () => clearInterval(t);
  }, []);
  const act = async (m: MatchView) => {
    setBusy(m.id);
    setError('');
    try { await api(`/matches/${m.id}/${m.running ? 'pause' : 'simulate'}`, { method: 'POST' }); await onChange(); } catch (e) { setError((e as Error).message); }
    setBusy('');
  };
  const watching = Object.values(data?.watching ?? {}).reduce((t, n) => t + n, 0);
  const figures: [string, number | undefined][] = [['Fan accounts', data?.fans], ['Predictions, 24 h', data?.predictions], ['Chat messages, 24 h', data?.messages], ['Server errors since start', data?.errors]];

  return (
    <main className="pb-12">
      <section className="bg-night px-4 pt-6 pb-6 text-white wide:px-gutter wide:py-8" aria-label="Overview">
        <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="font-display text-[1.9rem]/[1.2] font-extrabold">Admin dashboard</h1><button className={bright} onClick={onNew}>New match</button></div>
        <div className="mt-4 flex flex-wrap items-end gap-x-12 gap-y-5">
          <p className="flex items-end gap-3"><b className="font-display text-[4.5rem]/[.85] font-extrabold tabular-nums">{data ? watching : '-'}</b><span>watching now, on<br />this server</span></p>
          <dl className="grid w-full grid-cols-2 gap-x-8 gap-y-2 wide:w-auto wide:flex-1 wide:grid-cols-4">
            {figures.map(([name, n]) => <div key={name} className="flex flex-col-reverse justify-end"><dt className="text-[.88rem] text-[#c3caea]">{name}</dt><dd className={`font-display text-[1.6rem]/[1.2] font-bold tabular-nums ${name.startsWith('Server') && n ? 'text-six' : ''}`}>{n ?? '-'}</dd></div>)}
          </dl>
        </div>
      </section>
      {error && <p className={`${errorText} px-4 pt-4 wide:px-gutter`} role="alert">{error}</p>}
      <div className="grid items-start gap-4 pt-4 wide:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)] wide:px-gutter wide:pt-6">
        <section className={panel} aria-labelledby="matches-h">
          <h2 id="matches-h" className={`${heading} mb-1`}>Matches</h2>
          <ul>{matches.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line py-3 last:border-0">
              <span className="min-w-[13rem] flex-1">
                <Link to={`/?match=${m.id}`} className="font-semibold">{m.title}</Link>
                <small className="block text-muted">{m.feed ? 'Real match' : 'Simulator'}{m.status !== 'upcoming' && `, ${m.battingTeam} ${m.score.runs}/${m.score.wickets} (${m.score.overs})`}, {data?.watching[m.id] ?? 0} watching</small>
              </span>
              <span className={`rounded-[10px] px-3 py-1 text-[.9rem] font-semibold ${m.running ? 'bg-mint' : 'bg-mist'}`}>{statusOf(m)}</span>
              {m.id === 'demo' ? <small className="min-w-[7rem] text-center text-muted">Always on</small>
                : m.feed && m.status === 'completed' ? <Link to={`/?match=${m.id}`} className="min-w-[7rem] text-center">Open</Link>
                : <button className={`${quiet()} min-w-[7rem]`} disabled={busy === m.id} onClick={() => act(m)} aria-label={`${m.running ? 'Pause' : 'Start'} ${m.title}`}>{m.running ? 'Pause' : m.status === 'upcoming' ? 'Start' : m.status === 'completed' ? 'Play again' : 'Resume'}</button>}
            </li>
          ))}</ul>
        </section>
        <section className={panel} aria-labelledby="people-h">
          <h2 id="people-h" className={`${heading} mb-1`}>Newest accounts</h2>
          <ul>{data?.newest.map((u) => <li key={u.id} className="flex justify-between gap-3 border-b border-line py-2 last:border-0"><span className="truncate">{u.name}</span><span className="text-muted">{u.role === 'admin' ? 'Admin' : 'Fan'}</span></li>)}</ul>
        </section>
      </div>
    </main>
  );
}
