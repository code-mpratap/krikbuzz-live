import { useEffect, useRef, useState } from 'react';
import { BUCKETS, type Bucket, type OverSlot } from '../../shared/types.ts';
import { api, type Session } from './api.ts';
import type { MatchData } from './useMatch.ts';

interface Props { id: string; session: Session | null; needLogin: () => void }
interface Prediction extends OverSlot { id: number; bucket: Bucket; points: number | null; actualRuns: number | null }
const same = (a: OverSlot, b: OverSlot) => a.round === b.round && a.innings === b.innings && a.over === b.over;

export function Predict({ data, id, session, needLogin }: Props & { data: MatchData }) {
  const [mine, setMine] = useState<Prediction[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const slot = data.match?.nextOver;
  const lastOver = data.lastOver;
  useEffect(() => {
    if (!session) { setMine([]); return; }
    let stale = false;
    api<{ predictions: Prediction[] }>(`/matches/${id}/predictions/me`).then((r) => { if (!stale) setMine(r.predictions); }, () => {});
    return () => { stale = true; };
  }, [id, session, lastOver]);
  useEffect(() => setError(''), [slot?.over, slot?.innings]);

  const last = data.balls.at(-1);
  const running = last && mine.find((p) => p.points === null && same(p, last));
  const soFar = last ? data.balls.filter((b) => same(b, last)).reduce((t, b) => t + b.runs, 0) : 0;
  const latest = mine.find((p) => p.points !== null);
  const choice = slot && mine.find((p) => same(p, slot));
  const pick = async (bucket: Bucket) => {
    if (!session) return needLogin();
    if (!slot) return;
    setBusy(true);
    setError('');
    try {
      const r = await api<{ prediction: Prediction }>(`/matches/${id}/predictions`, { body: { innings: slot.innings, over: slot.over, bucket } });
      setMine((m) => [r.prediction, ...m]);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  return (
    <section className="panel" aria-labelledby="predict-h">
      <h2 id="predict-h">Predict the next over</h2>
      {slot ? (
        <>
          <p>{data.match!.round !== slot.round ? 'Next match, over ' : data.match!.innings !== slot.innings ? 'Next innings, over ' : 'Over '}<b>{slot.over}</b>: how many runs? {data.match!.feed && data.match!.running ? 'Closes when the over before it ends.' : 'Locks at its first ball.'}</p>
          <div className="buckets" role="group" aria-label={`Runs in over ${slot.over}`}>
            {BUCKETS.map((b) => <button key={b} aria-pressed={choice?.bucket === b} disabled={busy || !!choice} onClick={() => pick(b)}>{b}</button>)}
          </div>
          <p className="muted" role="status">{choice ? `You said ${choice.bucket}. Good luck.` : '10 points for the right range, 3 for the one next to it.'}</p>
        </>
      ) : <p className="muted">Predictions are closed for this match.</p>}
      {running && <p className="running">Over {last!.over} is on. You said <b>{running.bucket}</b>, <b>{soFar}</b> so far.</p>}
      {latest && lastOver && same(latest, lastOver) && <p key={latest.id} className={`won p${latest.points}`} role="status"><strong>+{latest.points}</strong> {latest.points === 10 ? 'Spot on!' : latest.points === 3 ? 'So close.' : 'Not this time.'} Over {latest.over} went for {latest.actualRuns}.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {mine.some((p) => p.points !== null) && (
        <ul className="results" aria-label="Your recent predictions">
          {mine.filter((p) => p.points !== null).slice(0, 4).map((p) => (
            <li key={p.id}><span>Over {p.over}: said {p.bucket}, {p.actualRuns === null ? 'not bowled' : `got ${p.actualRuns}`}</span><b>+{p.points}</b></li>
          ))}
        </ul>
      )}
      <h3>Leaderboard <small className="muted">last 24 hours</small></h3>
      {data.leaders === null ? <p className="muted">Loading…</p> : !data.leaders.length ? <p className="muted">No scores yet. The board updates when an over ends.</p> : (
        <ol className="leaders">
          {data.leaders.slice(0, 10).map((l) => <li key={l.userId} className={l.userId === session?.user.id ? 'me' : ''}><span className="rank">{l.rank}</span><span className="name">{l.name}</span><span className="muted">{l.correct}/{l.predictions} right</span><b>{l.points}</b></li>)}
        </ol>
      )}
    </section>
  );
}

const CHEERS = ['Chhakka! 🔥', 'Howzat?!', 'Shabash 👏', 'Arre yaar 😭'];

export function Chat({ data, id, session, needLogin }: Props & { data: MatchData }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  useEffect(() => { if (pinned.current && list.current) list.current.scrollTop = list.current.scrollHeight; }, [data.chat]);

  const send = async (message: string) => {
    if (!session) return needLogin();
    if (!message.trim()) return;
    setBusy(true);
    setError('');
    pinned.current = true;
    try { await api(`/matches/${id}/chat`, { body: { text: message } }); if (message === text) setText(''); } catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  return (
    <section className="panel" aria-labelledby="chat-h">
      <h2 id="chat-h">Fan chat</h2>
      <div className="chat" ref={list} role="log" aria-label="Messages" tabIndex={0} onScroll={(e) => { const t = e.currentTarget; pinned.current = t.scrollHeight - t.scrollTop - t.clientHeight < 40; }}>
        {data.chat.length ? data.chat.map((c) => <p key={c.id} className={c.userId === session?.user.id ? 'me' : ''}><b>{c.name}</b> {c.text}</p>) : <p className="muted">No messages yet. Say hello.</p>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="cheers" role="group" aria-label="Quick cheers">{CHEERS.map((c) => <button key={c} disabled={busy} onClick={() => send(c)}>{c}</button>)}</div>
      <form className="entry" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <input aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} maxLength={280} placeholder="Message other fans" autoComplete="off" />
        <button className="button" disabled={busy}>Send</button>
      </form>
    </section>
  );
}

const EXAMPLES = ['Who is the top scorer?', 'What is the run rate?', 'Who has most wickets?'];

export function Ask({ id, session, needLogin }: Props) {
  const [q, setQ] = useState('');
  const [log, setLog] = useState<{ q: string; a: string }[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const Speech = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

  const ask = async (question: string, aloud = false) => {
    if (!session) return needLogin();
    if (!question.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await api<{ answer: string }>(`/matches/${id}/ask`, { body: { question } });
      setLog((l) => [{ q: question, a: r.answer }, ...l].slice(0, 6));
      setQ('');
      if (aloud && 'speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(r.answer));
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const speak = () => {
    if (!session) return needLogin();
    const rec = new Speech();
    rec.lang = 'en-IN';
    rec.onresult = (e: any) => { const said = e.results[0][0].transcript; setQ(said); void ask(said, true); };
    rec.onerror = (e: any) => setError(e.error === 'not-allowed' ? 'Allow the microphone to ask by voice.' : 'I did not catch that. Try again.');
    rec.onend = () => setListening(false);
    setListening(true);
    setError('');
    rec.start();
  };
  return (
    <section className="panel" aria-labelledby="ask-h">
      <h2 id="ask-h">Ask the match</h2>
      <p className="muted">Answers come only from this match's recorded balls.</p>
      <form className="entry" onSubmit={(e) => { e.preventDefault(); void ask(q); }}>
        <input aria-label="Your question" value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="Who is the top scorer?" autoComplete="off" />
        {Speech && <button type="button" className="button quiet" aria-pressed={listening} disabled={listening || busy} onClick={speak}>{listening ? 'Listening' : 'Speak'}</button>}
        <button className="button" disabled={busy}>{busy ? 'Asking' : 'Ask'}</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      <div aria-live="polite" className="answers">{log.map((x, i) => <div key={log.length - i}><p className="q">{x.q}</p><p>{x.a}</p></div>)}</div>
      {!log.length && <div className="examples">{EXAMPLES.map((x) => <button key={x} onClick={() => ask(x)}>{x}</button>)}</div>}
    </section>
  );
}
