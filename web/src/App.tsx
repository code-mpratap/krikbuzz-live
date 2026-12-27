import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { MatchView } from '../../shared/types.ts';
import { AdminDashboard } from './AdminDashboard.tsx';
import { api, loadSession, saveSession, type Session } from './api.ts';
import { FanDashboard } from './FanDashboard.tsx';
import { Home } from './Home.tsx';
import { go, Link } from './Link.tsx';
import { MatchPage } from './MatchPage.tsx';
import { NewMatch } from './NewMatch.tsx';
import { shortOf } from './teams.ts';
import { bright, dialog, dialogTitle, errorText, label, link, primary, row, state, stateTitle } from './ui.ts';

type Route = { page: 'home' | 'dashboard' | 'admin' } | { page: 'match'; id: string };
const routeFromUrl = (): Route => {
  const id = new URLSearchParams(location.search).get('match');
  if (id) return { page: 'match', id };
  return { page: location.pathname === '/dashboard' ? 'dashboard' : location.pathname === '/admin' ? 'admin' : 'home' };
};
const homeOf = (s: Session) => (s.user.role === 'admin' ? '/admin' : '/dashboard');

export function App() {
  const [session, setSession] = useState<Session | null>(loadSession);
  const [auth, setAuth] = useState<'login' | 'signup' | null>(null);
  const [creating, setCreating] = useState(false);
  const [matches, setMatches] = useState<MatchView[]>([]);
  const [route, setRoute] = useState(routeFromUrl);
  const id = route.page === 'match' ? route.id : null;

  const refresh = () => api<{ matches: MatchView[] }>('/matches').then((r) => setMatches(r.matches), () => {});
  useEffect(() => {
    void refresh();
    const poll = setInterval(() => { if (!document.hidden) void refresh(); }, id ? 10_000 : 4000);
    return () => clearInterval(poll);
  }, [id]);
  useEffect(() => {
    const expired = () => { setSession(null); setAuth('login'); };
    // A dialog belongs to the page it was opened on, so leaving that page closes it.
    const back = () => { setRoute(routeFromUrl()); setCreating(false); setAuth(null); };
    window.addEventListener('session-expired', expired);
    window.addEventListener('popstate', back);
    return () => { window.removeEventListener('session-expired', expired); window.removeEventListener('popstate', back); };
  }, []);

  const open = (next: string) => go(`/?match=${next}`);
  const signedIn = (s: Session | null) => {
    saveSession(s);
    setSession(s);
    setAuth(null);
    // From the home page, each role lands on its own dashboard. In a match, stay there.
    if (s && route.page === 'home') go(homeOf(s));
    if (!s && !id) go('/');
  };
  const admin = session?.user.role === 'admin';
  // The server checks the role again on every request. This only decides what to show.
  const closed = (title: string, text: string, action: ReactNode) => <main className={state}><h1 className={stateTitle}>{title}</h1><p>{text}</p>{action}</main>;
  const logIn = <button className={primary} onClick={() => setAuth('login')}>Log in</button>;

  return (
    <>
      <header className="flex items-center justify-between gap-4 bg-night px-4 pt-[max(.45rem,env(safe-area-inset-top))] pb-[.45rem] text-white wide:px-gutter [&_:focus-visible]:outline-six">
        <Link to="/" current={route.page === 'home'} className="font-display text-[1.45rem]/[1.2] font-extrabold whitespace-nowrap">Krikbuzz Live</Link>
        {session
          ? <div className="flex min-w-0 items-center gap-3"><span className="truncate max-wide:hidden">{session.user.name}</span><Link to={homeOf(session)} current={route.page === (admin ? 'admin' : 'dashboard')} className={`${link} font-bold no-underline aria-[current]:underline`}>{admin ? 'Admin' : 'Dashboard'}</Link><button className={link} onClick={() => signedIn(null)}>Log out</button></div>
          : <button className={bright} onClick={() => setAuth('login')}>Log in</button>}
      </header>
      {id && matches.length > 1 && (
        <nav className="flex gap-1 overflow-x-auto bg-night px-2 wide:px-gutter [&_:focus-visible]:outline-six" aria-label="Matches">
          {matches.map((m) => (
            <button
              key={m.id} aria-current={m.id === id ? 'page' : undefined} onClick={() => open(m.id)}
              className="min-h-[44px] rounded-t-[12px] px-[.8rem] py-[.45rem] font-bold whitespace-nowrap text-[#c3caea] aria-[current]:bg-[#303c80] aria-[current]:text-white"
            >
              {m.teams[0].short} v {m.teams[1].short}
              <small className="ml-[.4rem] font-normal">{m.status === 'upcoming' ? 'Not started' : m.status === 'completed' ? 'Finished' : !m.running ? 'Paused' : `${shortOf(m, m.battingTeam)} ${m.score.runs}/${m.score.wickets}`}</small>
            </button>
          ))}
        </nav>
      )}
      {id ? <MatchPage key={id} id={id} session={session} needLogin={() => setAuth('signup')} onStarted={refresh} />
        : route.page === 'home' ? <Home matches={matches} session={session} onJoin={() => setAuth('signup')} />
        : !session ? closed('Log in to see this page', 'Your dashboard is only for you.', logIn)
        : route.page === 'dashboard' ? <FanDashboard session={session} matches={matches} />
        : admin ? <AdminDashboard matches={matches} onChange={refresh} onNew={() => setCreating(true)} />
        : closed('This page is for admins', 'Your account is a fan account, so your points and predictions are on your own dashboard.', <Link to="/dashboard" className={`${primary} inline-grid place-items-center no-underline`}>Open my dashboard</Link>)}
      {creating && admin && <NewMatch onClose={() => setCreating(false)} onCreated={(m) => { setCreating(false); void refresh(); open(m.id); }} />}
      {auth && <AuthDialog start={auth} onDone={signedIn} onClose={() => setAuth(null)} />}
    </>
  );
}

function AuthDialog({ start, onDone, onClose }: { start: 'login' | 'signup'; onDone: (s: Session) => void; onClose: () => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>(start);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onDone(await api<Session>(`/auth/${mode}`, { body: Object.fromEntries(new FormData(e.currentTarget)) }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <dialog className={`${dialog} w-[min(420px,calc(100vw-2rem))]`} ref={(d) => { if (d && !d.open) d.showModal(); }} onClose={onClose} aria-labelledby="auth-title">
      <form className="grid gap-3" onSubmit={submit}>
        <h2 id="auth-title" className={dialogTitle}>{mode === 'signup' ? 'Create your fan account' : 'Log in'}</h2>
        <p className="text-muted">You need an account to predict overs, chat and ask questions.</p>
        {mode === 'signup' && <label className={label}>Name<input name="name" autoComplete="nickname" maxLength={60} required /></label>}
        <label className={label}>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label className={label}>Password<input name="password" type="password" minLength={mode === 'signup' ? 8 : 1} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required aria-describedby={mode === 'signup' ? 'pw-hint' : undefined} /></label>
        {mode === 'signup' && <small id="pw-hint" className="text-muted">At least 8 characters.</small>}
        {error && <p className={errorText} role="alert">{error}</p>}
        <button className={primary} disabled={busy}>{busy ? 'One moment…' : mode === 'signup' ? 'Create account' : 'Log in'}</button>
        <div className={row}>
          <button type="button" className={link} onClick={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setError(''); }}>{mode === 'signup' ? 'I already have an account' : 'Create an account'}</button>
          <button type="button" className={link} onClick={onClose}>Not now</button>
        </div>
      </form>
    </dialog>
  );
}
