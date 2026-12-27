import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { plainLine, type Lang } from '../../shared/commentary.ts';
import { buildScorecard, oversText, type InningsCard } from '../../shared/cricket.ts';
import type { Ball, MatchView } from '../../shared/types.ts';
import { api, type Session } from './api.ts';
import { Scorer } from './Scorer.tsx';
import { Ground } from './Ground.tsx';
import { Ask, Chat, Predict } from './Panels.tsx';
import { kitOf, shortOf } from './teams.ts';
import { WicketAlerts } from './WicketAlerts.tsx';
import { useMatch, type Connection, type MatchData } from './useMatch.ts';

const TABS = ['Live', 'Scorecard', 'Predict', 'Chat', 'Ask'] as const;
type Tab = (typeof TABS)[number];
const ICONS: Record<Tab, string> = {
  Live: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M8 5c3 4 3 10 0 14M16 5c-3 4-3 10 0 14',
  Scorecard: 'M4 5h16v14H4zM4 10h16M10 10v9',
  Predict: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
  Chat: 'M4 5h16v11H10l-5 4v-4H4z',
  Ask: 'M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 17.5v.1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
};

export function MatchPage({ id, session, needLogin, onStarted }: { id: string; session: Session | null; needLogin: () => void; onStarted: () => void }) {
  const { data, connection, error, retry } = useMatch(id);
  const [tab, setTab] = useState<Tab>('Live');
  const wide = useWide();
  const m = data.match;

  if (error) return <main className="page"><div className="state" role="alert"><h2>We could not load this match</h2><p>{error}</p><button className="button" onClick={retry}>Try again</button></div></main>;
  if (!m) return <main className="page" aria-busy="true"><p className="sr">Loading match</p><div className="skeleton tall" /><div className="skeleton" /><div className="skeleton" /></main>;

  const main = tab === 'Scorecard' ? <Scorecard data={data} /> : <><WicketAlerts id={id} session={session} needLogin={needLogin} /><Feed data={data} session={session} onStarted={onStarted} /></>;
  const side = { Predict: <Predict data={data} id={id} session={session} needLogin={needLogin} />, Chat: <Chat data={data} id={id} session={session} needLogin={needLogin} />, Ask: <Ask id={id} session={session} needLogin={needLogin} /> };
  const tabs = (list: readonly Tab[], label: string, current: Tab) => (
    <nav className="tabs" aria-label={label}>
      {list.map((t) => <button key={t} aria-current={t === current ? 'true' : undefined} onClick={() => { setTab(t); if (!wide) scrollTo(0, 0); }}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[t]} /></svg>{t}</button>)}
    </nav>
  );

  const kit = kitOf(m, m.battingTeam);
  const lastChat = data.chat.at(-1);
  return (
    <main className="page" style={{ '--team': kit.color, '--on-team': kit.on } as CSSProperties}>
      <Scoreboard m={m} balls={data.balls} connection={connection} heardAt={data.heardAt} compact={!wide && tab !== 'Live'} />
      {wide ? (
        <div className="columns">
          <div>{tabs(['Live', 'Scorecard'], 'Match', tab === 'Scorecard' ? 'Scorecard' : 'Live')}{main}</div>
          <div className="side">{side.Predict}{side.Ask}{side.Chat}</div>
        </div>
      ) : (
        <>
          {tab === 'Live' && lastChat && <button className="glimpse" onClick={() => setTab('Chat')}><b>{lastChat.name}</b> {lastChat.text}</button>}
          {tab === 'Live' || tab === 'Scorecard' ? main : side[tab]}
          {tabs(TABS, 'Sections', tab)}
        </>
      )}
    </main>
  );
}

function useWide() {
  const q = '(min-width: 900px)';
  const [wide, setWide] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const l = matchMedia(q);
    const f = () => setWide(l.matches);
    l.addEventListener('change', f);
    return () => l.removeEventListener('change', f);
  }, []);
  return wide;
}

const chipText = (b: Ball) => (b.wicket ? 'W' : b.extraType === 'wide' ? `Wd${b.extras > 1 ? b.extras : ''}` : b.extraType === 'noball' ? `Nb${b.batRuns || ''}` : b.extraType === 'bye' ? `B${b.extras}` : b.extraType === 'legbye' ? `Lb${b.extras}` : String(b.batRuns));
const describe = (b: Ball) => (b.wicket ? `wicket, ${b.wicket.playerOut} ${b.wicket.kind}` : b.extraType ? `${b.extraType}, ${b.runs}` : b.runs === 0 ? 'no run' : `${b.runs} run${b.runs > 1 ? 's' : ''}`);
const Chip = ({ b }: { b: Ball }) => (
  <span className={`chip ${b.wicket ? 'w' : b.batRuns === 6 ? 'b six' : b.batRuns === 4 ? 'b' : b.extraType ? 'x' : ''}`}><span aria-hidden="true">{chipText(b)}</span><span className="sr">{describe(b)}</span></span>
);

/** A real match goes quiet for up to a minute between balls, so only a longer silence is worth telling fans about. */
function useDelayed(m: MatchView, heardAt: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!m.feed) return;
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, [!m.feed]);
  return !!m.feed && m.running && now - heardAt > 60_000;
}

const STATUS: Record<Connection, string> = { connecting: 'Connecting', live: 'Live', reconnecting: 'Reconnecting. You will get every ball you missed.', offline: 'Offline. Showing the last saved score.' };

function Scoreboard({ m, balls, connection, heardAt, compact }: { m: MatchView; balls: Ball[]; connection: Connection; heardAt: number; compact: boolean }) {
  const delayed = useDelayed(m, heardAt);
  const last = balls.at(-1);
  const over = last ? balls.filter((b) => b.innings === last.innings && b.over === last.over) : [];
  const card = useMemo(() => buildScorecard(balls).find((c) => c.innings === m.innings), [balls, m.innings]);
  const bat = (n: string) => card?.batting.find((b) => b.name === n);
  const bowl = card?.bowling.find((b) => b.name === m.bowler);
  const need = m.target ? m.target - m.score.runs : 0;
  const allBalls = m.oversLimit * 6;
  const left = allBalls - (card?.legal ?? 0);
  const upcoming = m.status === 'upcoming';
  const chasing = m.innings === 2 && m.target !== null && m.status === 'live';

  return (
    <section className={compact ? 'hero compact' : 'hero'} aria-label="Scoreboard">
      <div className="score">
        <div className="score-top">
          <h1>{m.title}</h1>
          <span className={`status ${connection}`} role="status">{connection === 'live' && !m.running ? (upcoming ? 'Not started' : m.status === 'completed' ? 'Finished' : 'Paused') : connection === 'live' && delayed ? 'Updates from the ground are delayed' : STATUS[connection]}</span>
        </div>
        <p className="team">{m.battingTeam}{upcoming ? ' bat first' : ''}</p>
        <div className="total">
          <span className="runs" key={m.score.runs * 100 + m.score.wickets}>{m.score.runs}<i>/{m.score.wickets}</i></span>
          <span className="overs"><b>{m.score.overs}</b> overs<br /><b>{m.score.runRate.toFixed(2)}</b> run rate</span>
        </div>
        {chasing ? (
          <div className="chase">
            <p><b>{need}</b> needed from <b>{left}</b> balls, {((need * 6) / Math.max(1, left)).toFixed(2)} an over</p>
            <div className="bar" role="img" aria-label={`${m.score.runs} of ${m.target} runs made, ${allBalls - left} of ${allBalls} balls used`}>
              <span style={{ width: `${Math.min(100, (m.score.runs / m.target!) * 100)}%` }} />
              <i style={{ left: `${((allBalls - left) / allBalls) * 100}%` }} />
            </div>
            <small>Bar: runs made. Marker: balls used. Target {m.target}.</small>
          </div>
        ) : (
          <p className="note">{m.result ?? (upcoming ? `Starts when the admin begins it, at ${m.venue}`
            : m.status === 'innings_break' ? `Innings break. ${m.bowlingTeam} need ${m.target} to win.` : `First innings at ${m.venue}`)}</p>
        )}
        {m.status === 'live' && last && (
          <dl className="crease">
            {[m.striker, m.nonStriker].map((n, i) => (
              <div key={n} className={i ? '' : 'facing'}><dt>{n}{!i && <small>on strike</small>}</dt><dd>{bat(n)?.runs ?? 0} <small>({bat(n)?.balls ?? 0})</small></dd></div>
            ))}
            {m.bowler && <div className="bowling"><dt>{m.bowler}<small>bowling</small></dt><dd>{bowl?.wickets ?? 0}/{bowl?.runs ?? 0} <small>({oversText(bowl?.legal ?? 0)})</small></dd></div>}
          </dl>
        )}
      </div>
      <div className="field">
        {!compact && <Ground m={m} balls={balls} />}
        {over.length > 0 && <div className="over" aria-label={`Over ${last!.over}`}><span className="over-no">Over {last!.over}</span>{over.map((b) => <Chip key={b.seq} b={b} />)}<b className="over-sum">{over.reduce((t, b) => t + b.runs, 0)}</b></div>}
      </div>
      <p className="sr" aria-live="polite">{last && (last.wicket || last.batRuns >= 4) ? `${describe(last)}. ${last.battingTeam} ${last.score.runs} for ${last.score.wickets}` : ''}</p>
    </section>
  );
}

/** Both innings on one chart: total runs at the end of each over. */
function RunRace({ m, cards }: { m: MatchView; cards: InningsCard[] }) {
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
    <article className="card">
      <h2>Run race</h2>
      <svg className="race" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={cards.map((c) => `${c.team} ${c.runs} after ${oversText(c.legal)} overs`).join('. ')}>
        {[0, 5, 10, 15, 20].filter((o) => o <= m.oversLimit).map((o) => { const x = 26 + (o / m.oversLimit) * (W - 80); return <g key={o}><path d={`M${x} 6V${H - 18}`} stroke="#dfe3ee" /><text x={x} y={H - 4} textAnchor="middle">{o}</text></g>; })}
        {lines.map(({ c, pts, end, wickets }, i) => {
          const kit = kitOf(m, c.team);
          return (
            <g key={c.innings}>
              <polyline points={pts.map((p) => p.join()).join(' ')} fill="none" stroke={kit.color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
              {wickets.map(([x, y], k) => <circle key={k} cx={x} cy={y} r="3.6" fill="#fff" stroke="#d3122a" strokeWidth="2" />)}
              <text className="end" x={end[0] + 7} y={end[1] + 4 + (i ? 12 : clash ? -9 : 0)}>{shortOf(m, c.team)} {c.runs}</text>
            </g>
          );
        })}
      </svg>
      <p className="muted">Total after each over. Red rings are overs with a wicket.</p>
    </article>
  );
}

function Feed({ data, session, onStarted }: { data: MatchData; session: Session | null; onStarted: () => void }) {
  const [all, setAll] = useState(false);
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('krikbuzz.lang') === 'hi' ? 'hi' : 'en'));
  const speak = (l: Lang) => { setLang(l); localStorage.setItem('krikbuzz.lang', l); };
  const [error, setError] = useState('');
  const m = data.match!;
  const act = async (what: 'simulate' | 'pause') => {
    setError('');
    try { await api(`/matches/${m.id}/${what}`, { method: 'POST' }); onStarted(); } catch (e) { setError((e as Error).message); }
  };
  const label = m.running ? 'Pause match' : m.status === 'upcoming' ? 'Start match' : m.status === 'completed' ? 'Play again' : 'Resume match';
  const admin = session?.user.role === 'admin' && m.id !== 'demo' && (
    <div className="admin">
      {!(m.feed && m.status === 'completed') && <button className="button quiet" onClick={() => act(m.running ? 'pause' : 'simulate')}>{label}</button>}
      {error && <p className="error" role="alert">{error}</p>}
      {m.feed && (m.running || m.status === 'completed') && <Scorer m={m} balls={data.balls} />}
    </div>
  );
  if (!data.balls.length) return <div className="state"><h2>No balls yet</h2><p>Commentary starts with the first delivery.</p>{admin}</div>;
  const shown = [...data.balls].reverse().slice(0, all ? undefined : 36);
  const summaries = data.summaries.filter((s) => s.round === m.round);
  return (
    <section aria-label="Ball by ball">
      {admin}
      {summaries.map((s) => (
        <article className="summary" key={s.innings}>
          <h2>Innings {s.innings} summary</h2><p>{s.summary}</p><ul>{s.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
        </article>
      ))}
      <div className="langs" role="group" aria-label="Commentary language">
        <button aria-pressed={lang === 'en'} onClick={() => speak('en')}>English</button>
        <button aria-pressed={lang === 'hi'} onClick={() => speak('hi')} lang="hi">हिंदी</button>
      </div>
      <ol className="feed">
        {shown.map((b) => (
          <li key={b.seq} className={b.wicket ? 'wicket' : b.batRuns === 6 ? 'six' : b.batRuns === 4 ? 'four' : ''}>
            <span className="ball-no">{b.over - 1}.{b.ballInOver}</span>
            <Chip b={b} />
            <p lang={lang}>{(lang === 'hi' ? b.commentaryHi : b.commentary) ?? plainLine(b, lang)}{b.legal && b.ballInOver === 6 && <small>{lang === 'hi' ? `ओवर ${b.over} समाप्त` : `End of over ${b.over}`}: {b.battingTeam} {b.score.runs}/{b.score.wickets}</small>}</p>
          </li>
        ))}
      </ol>
      {!all && data.balls.length > 36 && <button className="button quiet" onClick={() => setAll(true)}>Show all {data.balls.length} balls</button>}
    </section>
  );
}

function Scorecard({ data }: { data: MatchData }) {
  const cards = useMemo(() => buildScorecard(data.balls), [data.balls]);
  if (!cards.length) return <div className="state"><h2>No scorecard yet</h2><p>It fills in from the first ball.</p></div>;
  return (
    <section aria-label="Scorecard">
      <RunRace m={data.match!} cards={cards} />
      {[...cards].reverse().map((c) => (
        <article className="card" key={c.innings}>
          <h2 style={{ borderColor: kitOf(data.match!, c.team).color }}>{c.team} <span>{c.runs}/{c.wickets} ({oversText(c.legal)})</span></h2>
          <table>
            <thead><tr><th scope="col">Batter</th><th scope="col"><abbr title="Runs">R</abbr></th><th scope="col"><abbr title="Balls">B</abbr></th><th scope="col">4s</th><th scope="col">6s</th><th scope="col"><abbr title="Strike rate">SR</abbr></th></tr></thead>
            <tbody>{c.batting.map((b) => <tr key={b.name}><th scope="row">{b.name}<small>{b.out ?? 'not out'}</small></th><td><b>{b.runs}</b></td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{b.balls ? ((b.runs * 100) / b.balls).toFixed(0) : '-'}</td></tr>)}</tbody>
          </table>
          <p className="muted">Extras: {c.extras}</p>
          <table>
            <thead><tr><th scope="col">Bowler</th><th scope="col"><abbr title="Overs">O</abbr></th><th scope="col"><abbr title="Runs">R</abbr></th><th scope="col"><abbr title="Wickets">W</abbr></th><th scope="col"><abbr title="Economy">Econ</abbr></th></tr></thead>
            <tbody>{c.bowling.map((b) => <tr key={b.name}><th scope="row">{b.name}</th><td>{oversText(b.legal)}</td><td>{b.runs}</td><td><b>{b.wickets}</b></td><td>{b.legal ? ((b.runs * 6) / b.legal).toFixed(1) : '-'}</td></tr>)}</tbody>
          </table>
        </article>
      ))}
    </section>
  );
}
