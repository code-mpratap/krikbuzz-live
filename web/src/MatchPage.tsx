import { useEffect, useMemo, useState } from 'react';
import { buildScorecard, oversText } from '../../shared/cricket.ts';
import type { Ball, MatchView } from '../../shared/types.ts';
import { api, type Session } from './api.ts';
import { Ask, Chat, Predict } from './Panels.tsx';
import { useMatch, type Connection, type MatchData } from './useMatch.ts';

const TABS = ['Live', 'Scorecard', 'Predict', 'Chat', 'Ask'] as const;
type Tab = (typeof TABS)[number];

export function MatchPage({ id, session, needLogin, onStarted }: { id: string; session: Session | null; needLogin: () => void; onStarted: () => void }) {
  const { data, connection, error, retry } = useMatch(id);
  const [tab, setTab] = useState<Tab>('Live');
  const wide = useWide();
  const m = data.match;

  if (error) return <main className="page"><div className="state" role="alert"><h2>We could not load this match</h2><p>{error}</p><button className="button" onClick={retry}>Try again</button></div></main>;
  if (!m) return <main className="page" aria-busy="true"><p className="sr">Loading match</p><div className="skeleton board" /><div className="skeleton" /><div className="skeleton" /></main>;

  const main = tab === 'Scorecard' ? <Scorecard data={data} /> : <Feed data={data} session={session} onStarted={onStarted} />;
  const side = { Predict: <Predict data={data} id={id} session={session} needLogin={needLogin} />, Chat: <Chat data={data} id={id} session={session} needLogin={needLogin} />, Ask: <Ask id={id} session={session} needLogin={needLogin} /> };
  const tabs = (list: readonly Tab[], label: string, current: Tab) => (
    <nav className="tabs" aria-label={label}>
      {list.map((t) => <button key={t} aria-current={t === current ? 'true' : undefined} onClick={() => setTab(t)}>{t}</button>)}
    </nav>
  );

  return (
    <main className="page">
      <Scoreboard m={m} balls={data.balls} connection={connection} />
      {wide ? (
        <div className="columns">
          <div>{tabs(['Live', 'Scorecard'], 'Match', tab === 'Scorecard' ? 'Scorecard' : 'Live')}{main}</div>
          <div className="side">{side.Predict}{side.Ask}{side.Chat}</div>
        </div>
      ) : (
        <>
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

const chipText = (b: Ball) => (b.wicket ? 'W' : b.extraType === 'wide' ? 'Wd' : b.extraType === 'noball' ? `Nb${b.batRuns || ''}` : b.extraType === 'bye' ? 'B1' : b.extraType === 'legbye' ? 'Lb1' : String(b.batRuns));
const describe = (b: Ball) => (b.wicket ? `wicket, ${b.wicket.playerOut} ${b.wicket.kind}` : b.extraType ? `${b.extraType}, ${b.runs}` : b.runs === 0 ? 'no run' : `${b.runs} run${b.runs > 1 ? 's' : ''}`);
const Chip = ({ b }: { b: Ball }) => (
  <span className={`chip ${b.wicket ? 'w' : b.batRuns >= 4 ? 'b' : b.extraType ? 'x' : ''}`}><span aria-hidden="true">{chipText(b)}</span><span className="sr">{describe(b)}</span></span>
);

const STATUS: Record<Connection, string> = { connecting: 'Connecting', live: 'Live', reconnecting: 'Reconnecting. You will get every ball you missed.', offline: 'Offline. Showing the last saved score.' };

function Scoreboard({ m, balls, connection }: { m: MatchView; balls: Ball[]; connection: Connection }) {
  const last = balls.at(-1);
  const over = last ? balls.filter((b) => b.innings === last.innings && b.over === last.over) : [];
  const card = useMemo(() => buildScorecard(balls).find((c) => c.innings === m.innings), [balls, m.innings]);
  const bat = (n: string) => card?.batting.find((b) => b.name === n);
  const bowl = card?.bowling.find((b) => b.name === m.bowler);
  const need = m.target ? m.target - m.score.runs : 0;
  const left = m.oversLimit * 6 - (card?.legal ?? 0);
  const upcoming = m.status === 'upcoming';

  return (
    <section className="board" aria-label="Scoreboard">
      <div className="board-top">
        <h1>{m.title}</h1>
        <span className={`status ${connection}`} role="status">{connection === 'live' && (upcoming || m.status === 'completed') ? (upcoming ? 'Not started' : 'Finished') : STATUS[connection]}</span>
      </div>
      <div className="total">
        <div>
          <span className="team">{m.battingTeam}</span>
          <span className="runs" key={last?.seq}>{m.score.runs}<i>/</i>{m.score.wickets}</span>
        </div>
        <dl>
          <div><dt>Overs</dt><dd>{m.score.overs}</dd></div>
          <div><dt>Run rate</dt><dd>{m.score.runRate.toFixed(2)}</dd></div>
          {m.target && <div><dt>Target</dt><dd>{m.target}</dd></div>}
        </dl>
      </div>
      <p className="note">
        {m.result ?? (upcoming ? `Starts when the admin begins it. ${m.venue}`
          : m.status === 'innings_break' ? `Innings break. ${m.bowlingTeam} need ${m.target}.`
          : m.innings === 2 ? `Need ${need} from ${left} balls at ${((need * 6) / Math.max(1, left)).toFixed(2)} an over`
          : `First innings at ${m.venue}`)}
      </p>
      {!upcoming && m.status === 'live' && (
        <div className="crease">
          <span><b>{m.striker}*</b> {bat(m.striker)?.runs ?? 0} ({bat(m.striker)?.balls ?? 0})</span>
          <span><b>{m.nonStriker}</b> {bat(m.nonStriker)?.runs ?? 0} ({bat(m.nonStriker)?.balls ?? 0})</span>
          {m.bowler && <span><b>{m.bowler}</b> {bowl?.wickets ?? 0}/{bowl?.runs ?? 0} ({oversText(bowl?.legal ?? 0)})</span>}
        </div>
      )}
      {over.length > 0 && <div className="over" aria-label={`Over ${last!.over}`}><span className="over-no">Over {last!.over}</span>{over.map((b) => <Chip key={b.seq} b={b} />)}</div>}
      <p className="sr" aria-live="polite">{last && (last.wicket || last.batRuns >= 4) ? `${describe(last)}. ${last.battingTeam} ${last.score.runs} for ${last.score.wickets}` : ''}</p>
    </section>
  );
}

function Feed({ data, session, onStarted }: { data: MatchData; session: Session | null; onStarted: () => void }) {
  const [all, setAll] = useState(false);
  const [error, setError] = useState('');
  const m = data.match!;
  const start = async () => {
    setError('');
    try { await api(`/matches/${m.id}/simulate`, { method: 'POST' }); onStarted(); } catch (e) { setError((e as Error).message); }
  };
  const canStart = session?.user.role === 'admin' && (m.status === 'upcoming' || m.status === 'completed');
  const admin = canStart && <><button className="button" onClick={start}>Start match</button>{error && <p className="error" role="alert">{error}</p>}</>;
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
      <ol className="feed">
        {shown.map((b) => (
          <li key={b.seq} className={b.wicket ? 'wicket' : ''}>
            <span className="ball-no">{b.over - 1}.{b.ballInOver}</span>
            <Chip b={b} />
            <p>{b.commentary ?? `${b.bowler} to ${b.batter}, ${describe(b)}.`}{b.legal && b.ballInOver === 6 && <small>End of over {b.over}: {b.battingTeam} {b.score.runs}/{b.score.wickets}</small>}</p>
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
      {[...cards].reverse().map((c) => (
        <article className="card" key={c.innings}>
          <h2>{c.team} <span>{c.runs}/{c.wickets} ({oversText(c.legal)})</span></h2>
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
