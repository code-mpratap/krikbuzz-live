import { useEffect, useRef, useState } from 'react';
import { BUCKETS, type Bucket, type OverSlot } from '../../shared/types.ts';
import { api, type Session } from './api.ts';
import { band, errorText, frame, heading, panel, pill, primary, quiet } from './ui.ts';
import type { MatchData } from './useMatch.ts';

interface Props { id: string; session: Session | null; needLogin: () => void }
interface Prediction extends OverSlot { id: number; bucket: Bucket; points: number | null; actualRuns: number | null }
const title = `${heading} ${band} mb-[.4rem]`;
const entry = 'mt-2 flex gap-2';
const listRow = 'flex items-baseline gap-3 border-b border-line py-[.45rem]';
const RANGE_COLOURS = ['bg-tint', 'bg-mint', 'bg-six'];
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
    <section className={`${panel} ${frame}`} aria-labelledby="predict-h">
      <h2 id="predict-h" className={title}>Predict the next over</h2>
      {slot ? (
        <>
          <p>{data.match!.round !== slot.round ? 'Next match, over ' : data.match!.innings !== slot.innings ? 'Next innings, over ' : 'Over '}<b>{slot.over}</b>: how many runs? {data.match!.feed && data.match!.running ? 'Closes when the over before it ends.' : 'Locks at its first ball.'}</p>
          <div className="mt-3 mb-2 grid grid-cols-3 gap-2" role="group" aria-label={`Runs in over ${slot.over}`}>
            {BUCKETS.map((b, i) => (
              <button
                key={b} aria-pressed={choice?.bucket === b} disabled={busy || !!choice} onClick={() => pick(b)}
                className={`min-h-[84px] rounded-[16px] font-display text-[2rem]/none font-extrabold inset-ring-night hover:not-disabled:inset-ring-3 active:not-disabled:scale-96 ${choice?.bucket === b ? 'bg-team text-on-team' : busy || choice ? 'bg-mist text-muted' : RANGE_COLOURS[i]}`}
              >{b}</button>
            ))}
          </div>
          <p className="text-muted" role="status">{choice ? `You said ${choice.bucket}. Good luck.` : '10 points for the right range, 3 for the one next to it.'}</p>
        </>
      ) : <p className="text-muted">Predictions are closed for this match.</p>}
      {running && <p className="mt-[.6rem] rounded-[12px] bg-night px-[.8rem] py-2 text-white">Over {last!.over} is on. You said <b>{running.bucket}</b>, <b>{soFar}</b> so far.</p>}
      {latest && lastOver && same(latest, lastOver) && <p key={latest.id} className={`mt-[.6rem] flex animate-[bump_.5s_cubic-bezier(.2,1.8,.4,1)] items-center gap-[.6rem] rounded-[12px] px-[.9rem] py-[.3rem] font-semibold ${latest.points === 10 ? 'bg-six' : latest.points === 3 ? 'bg-mint' : 'bg-mist'}`} role="status"><strong className="font-display text-[2.2rem]/[1.1] font-extrabold">+{latest.points}</strong> {latest.points === 10 ? 'Spot on!' : latest.points === 3 ? 'So close.' : 'Not this time.'} Over {latest.over} went for {latest.actualRuns}.</p>}
      {error && <p className={errorText} role="alert">{error}</p>}
      {mine.some((p) => p.points !== null) && (
        <ul className="mt-[.6rem]" aria-label="Your recent predictions">
          {mine.filter((p) => p.points !== null).slice(0, 4).map((p) => (
            <li key={p.id} className={`${listRow} justify-between`}><span>Over {p.over}: said {p.bucket}, {p.actualRuns === null ? 'not bowled' : `got ${p.actualRuns}`}</span><b>+{p.points}</b></li>
          ))}
        </ul>
      )}
      <h3 className="mt-5 mb-[.3rem] font-display text-[1.2rem]/[1.2] font-bold">Leaderboard <small className="font-sans text-[.88rem] font-normal text-muted">last 24 hours</small></h3>
      {data.leaders === null ? <p className="text-muted">Loading…</p> : !data.leaders.length ? <p className="text-muted">No scores yet. The board updates when an over ends.</p> : (
        <ol>
          {data.leaders.slice(0, 10).map((l) => <li key={l.userId} className={`${listRow} ${l.userId === session?.user.id ? '-mx-2 bg-cream px-2' : ''}`}><span className="w-[1.6rem] font-display text-[1.15rem]/none font-extrabold">{l.rank}</span><span className="min-w-0 flex-1 truncate font-semibold">{l.name}</span><span className="text-muted">{l.correct}/{l.predictions} right</span><b className="min-w-10 text-right font-display text-[1.3rem]/none font-extrabold">{l.points}</b></li>)}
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
    <section className={`${panel} ${frame}`} aria-labelledby="chat-h">
      <h2 id="chat-h" className={title}>Fan chat</h2>
      <div className="my-2 flex h-[max(170px,calc(100dvh-650px))] flex-col items-start gap-[.4rem] overflow-y-auto wide:h-[min(46vh,380px)]" ref={list} role="log" aria-label="Messages" tabIndex={0} onScroll={(e) => { const t = e.currentTarget; pinned.current = t.scrollHeight - t.scrollTop - t.clientHeight < 40; }}>
        {data.chat.length ? data.chat.map((c) => <p key={c.id} className={`max-w-[88%] px-[.8rem] py-[.3rem] wrap-anywhere ${c.userId === session?.user.id ? 'self-end rounded-[16px_4px_16px_16px] bg-team text-on-team' : 'rounded-[4px_16px_16px_16px] bg-mist'}`}><b className="block text-[.85rem]">{c.name}</b> {c.text}</p>) : <p className="text-muted">No messages yet. Say hello.</p>}
      </div>
      {error && <p className={errorText} role="alert">{error}</p>}
      <div className="flex gap-[.4rem] overflow-x-auto py-[.2rem]" role="group" aria-label="Quick cheers">{CHEERS.map((c) => <button key={c} className={`${pill} active:scale-96`} disabled={busy} onClick={() => send(c)}>{c}</button>)}</div>
      <form className={entry} onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <input aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} maxLength={280} placeholder="Message other fans" autoComplete="off" />
        <button className={primary} disabled={busy}>Send</button>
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
    <section className={`${panel} ${frame}`} aria-labelledby="ask-h">
      <h2 id="ask-h" className={title}>Ask the match</h2>
      <p className="text-muted">Answers come only from this match's recorded balls.</p>
      <form className={entry} onSubmit={(e) => { e.preventDefault(); void ask(q); }}>
        <input aria-label="Your question" value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="Who is the top scorer?" autoComplete="off" />
        {Speech && <button type="button" className={quiet(listening)} aria-pressed={listening} disabled={listening || busy} onClick={speak}>{listening ? 'Listening' : 'Speak'}</button>}
        <button className={primary} disabled={busy}>{busy ? 'Asking' : 'Ask'}</button>
      </form>
      {error && <p className={errorText} role="alert">{error}</p>}
      <div aria-live="polite">{log.map((x, i) => <div key={log.length - i} className="border-b border-line py-[.7rem]"><p className="text-muted">{x.q}</p><p className="text-[1.15rem] font-semibold">{x.a}</p></div>)}</div>
      {!log.length && <div className="mt-3 flex flex-wrap gap-2">{EXAMPLES.map((x) => <button key={x} className={pill} onClick={() => ask(x)}>{x}</button>)}</div>}
    </section>
  );
}
