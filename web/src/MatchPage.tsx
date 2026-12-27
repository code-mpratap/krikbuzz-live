import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { plainLine, type Lang } from '../../shared/commentary.ts';
import { buildScorecard, oversText, type InningsCard } from '../../shared/cricket.ts';
import type { Ball, MatchView } from '../../shared/types.ts';
import { api, type Session } from './api.ts';
import { Scorer } from './Scorer.tsx';
import { Ground } from './Ground.tsx';
import { Ask, Chat, Predict } from './Panels.tsx';
import { kitOf, shortOf } from './teams.ts';
import { errorText, heading, panel, primary, quiet, state, stateTitle } from './ui.ts';
import { WicketAlerts } from './WicketAlerts.tsx';
import { useMatch, type Connection, type MatchData } from './useMatch.ts';

const TABLE = 'mb-[.6rem] w-full tabular-nums [&_abbr]:no-underline [&_td]:border-b [&_td]:border-line [&_td]:px-[.3rem] [&_td]:py-[.45rem] [&_td]:text-right'
  + ' [&_th]:border-b [&_th]:border-line [&_th]:px-[.3rem] [&_th]:py-[.45rem] [&_th]:text-right [&_th:first-child]:text-left'
  + ' [&_thead_th]:text-[.88rem] [&_thead_th]:font-normal [&_thead_th]:text-muted [&_tbody_th]:font-semibold';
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

  if (error) return <main className="pb-24 wide:pb-12"><div className={state} role="alert"><h2 className={stateTitle}>We could not load this match</h2><p>{error}</p><button className={primary} onClick={retry}>Try again</button></div></main>;
  if (!m) return <main className="pb-24 wide:pb-12" aria-busy="true"><p className="sr-only">Loading match</p><div className="h-[420px] animate-beat bg-[#c3caea]" /><div className="mx-4 my-3 h-[72px] animate-beat rounded-[12px] bg-line" /><div className="mx-4 my-3 h-[72px] animate-beat rounded-[12px] bg-line" /></main>;

  const main = tab === 'Scorecard' ? <Scorecard data={data} /> : <><WicketAlerts id={id} session={session} needLogin={needLogin} /><Feed data={data} session={session} onStarted={onStarted} /></>;
  const side = { Predict: <Predict data={data} id={id} session={session} needLogin={needLogin} />, Chat: <Chat data={data} id={id} session={session} needLogin={needLogin} />, Ask: <Ask id={id} session={session} needLogin={needLogin} /> };
  const tabs = (list: readonly Tab[], label: string, current: Tab) => (
    <nav className="fixed inset-x-0 bottom-0 z-5 flex bg-paper px-[.3rem] pt-[.3rem] pb-[max(.3rem,env(safe-area-inset-bottom))] shadow-[0_-2px_14px_rgb(26_35_80/.14)] wide:static wide:mb-3 wide:gap-2 wide:bg-transparent wide:p-0 wide:shadow-none" aria-label={label}>
      {list.map((t) => (
        <button
          key={t} aria-current={t === current ? 'true' : undefined} onClick={() => { setTab(t); if (!wide) scrollTo(0, 0); }}
          className="grid min-h-[56px] flex-1 justify-items-center gap-[.1rem] rounded-[14px] py-[.3rem] text-[.84rem]/[1.2] font-semibold text-muted aria-[current]:bg-team aria-[current]:font-bold aria-[current]:text-on-team wide:flex wide:min-h-[46px] wide:flex-none wide:items-center wide:gap-2 wide:px-[1.1rem] wide:py-0 wide:text-[1rem]"
        >
          <svg className="size-[24px] fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[t]} /></svg>{t}
        </button>
      ))}
    </nav>
  );

  const kit = kitOf(m, m.battingTeam);
  const lastChat = data.chat.at(-1);
  return (
    <main className="pb-24 wide:pb-12" style={{ '--team': kit.color, '--on-team': kit.on } as CSSProperties}>
      <Scoreboard m={m} balls={data.balls} connection={connection} heardAt={data.heardAt} compact={!wide && tab !== 'Live'} />
      {wide ? (
        <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(330px,1fr)] items-start gap-6 px-gutter py-5">
          {/* When content above changes, the browser keeps one thing still on the screen. It must be the right side, not this growing list. */}
          <div className="[overflow-anchor:none]">{tabs(['Live', 'Scorecard'], 'Match', tab === 'Scorecard' ? 'Scorecard' : 'Live')}{main}</div>
          <div className="grid gap-4">{side.Predict}{side.Ask}{side.Chat}</div>
        </div>
      ) : (
        <>
          {tab === 'Live' && lastChat && <button className="block w-full truncate bg-tint px-4 py-[.65rem] text-left" onClick={() => setTab('Chat')}><b>{lastChat.name}</b> {lastChat.text}</button>}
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
/** A ball as a small round badge. On a red wicket row the colours swap, so it stays visible. */
const Chip = ({ b, onRed = false, className = '' }: { b: Ball; onRed?: boolean; className?: string }) => (
  <span className={`inline-grid h-[36px] min-w-[36px] flex-none place-items-center rounded-[18px] px-[.45rem] pt-[.1rem] font-display text-[1.1rem]/none font-extrabold ${className} ${
    b.wicket ? (onRed ? 'bg-white text-ball' : 'bg-ball text-white') : b.batRuns === 6 ? 'bg-six text-ink' : b.batRuns === 4 ? 'bg-grass text-white' : b.extraType ? 'inset-ring-2 inset-ring-current' : 'bg-tint text-ink'}`}><span aria-hidden="true">{chipText(b)}</span><span className="sr-only">{describe(b)}</span></span>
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

const Player = ({ name, note, figure, detail, facing = false, className = '' }: { name: string; note?: string; figure: string | number; detail: string | number; facing?: boolean; className?: string }) => (
  <div className={`flex items-baseline justify-between gap-2 ${className}`}>
    <dt className={`leading-[1.2] ${facing ? 'font-bold' : ''}`}>{name}{note && <small className="block">{note}</small>}</dt>
    <dd className="font-display text-[1.3rem]/[1.3] font-extrabold whitespace-nowrap tabular-nums">{figure} <small className="font-sans text-[.85rem] font-normal">({detail})</small></dd>
  </div>
);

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

  const rate = 'font-display text-[1.35rem]/none font-extrabold tabular-nums wide:text-[1.8rem]';
  return (
    <section className="bg-team text-on-team transition-colors duration-800 wide:grid wide:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] wide:items-center wide:gap-8 wide:px-gutter wide:py-5" aria-label="Scoreboard">
      <div className={`px-4 wide:p-0 ${compact ? 'pt-2 pb-[.3rem]' : 'pt-[.9rem] pb-2'}`}>
        <div className="flex items-baseline justify-between gap-4">
          <h1 className="text-[.95rem] font-semibold wide:text-[1.05rem]">{m.title}</h1>
          <span className={`text-right text-[.9rem] font-semibold ${connection === 'live' ? 'before:mr-[6px] before:inline-block before:size-[9px] before:animate-beat before:rounded-full before:bg-current' : ''}`} role="status">{connection === 'live' && !m.running ? (upcoming ? 'Not started' : m.status === 'completed' ? 'Finished' : 'Paused') : connection === 'live' && delayed ? 'Updates from the ground are delayed' : STATUS[connection]}</span>
        </div>
        {!compact && <p className="mt-2 font-display text-[1.35rem]/[1.2] font-bold wide:mt-5 wide:text-[1.9rem]">{m.battingTeam}{upcoming ? ' bat first' : ''}</p>}
        <div className="flex items-end justify-between gap-4">
          <span className={`origin-bottom-left animate-bump font-display leading-[.95] font-extrabold tracking-[-.03em] tabular-nums ${compact ? 'text-[3.4rem]' : 'text-[clamp(5rem,25vw,7.5rem)] wide:text-[clamp(8rem,13vw,11rem)]'}`} key={m.score.runs * 100 + m.score.wickets}>{m.score.runs}<i className="text-[.58em] tracking-normal not-italic">/{m.score.wickets}</i></span>
          <span className={`text-right whitespace-nowrap wide:text-[1.1rem] ${compact ? 'pb-[.4rem] leading-tight' : 'pb-[.9rem] leading-normal'}`}><b className={rate}>{m.score.overs}</b> overs<br /><b className={rate}>{m.score.runRate.toFixed(2)}</b> run rate</span>
        </div>
        {chasing ? (
          <div>
            <p className="font-semibold"><b className="font-display text-[1.3rem]/none font-extrabold">{need}</b> needed from <b className="font-display text-[1.3rem]/none font-extrabold">{left}</b> balls, {((need * 6) / Math.max(1, left)).toFixed(2)} an over</p>
            {!compact && <div className="relative mt-[.35rem] mb-[.3rem] h-[14px] rounded-[7px] bg-on-team/25" role="img" aria-label={`${m.score.runs} of ${m.target} runs made, ${allBalls - left} of ${allBalls} balls used`}>
              <span className="block h-full rounded-[7px] bg-on-team transition-[width] duration-500" style={{ width: `${Math.min(100, (m.score.runs / m.target!) * 100)}%` }} />
              <i className="absolute -top-[4px] -ml-[2px] h-[22px] w-[4px] rounded-[2px] bg-ball ring-2 ring-white transition-[left] duration-500" style={{ left: `${((allBalls - left) / allBalls) * 100}%` }} />
            </div>}
            <small className="hidden wide:inline">Bar: runs made. Marker: balls used. Target {m.target}.</small>
          </div>
        ) : (
          <p className="font-semibold">{m.result ?? (upcoming ? `Starts when the admin begins it, at ${m.venue}`
            : m.status === 'innings_break' ? `Innings break. ${m.bowlingTeam} need ${m.target} to win.` : `First innings at ${m.venue}`)}</p>
        )}
        {!compact && m.status === 'live' && last && (
          <dl className="mt-[.6rem] grid grid-cols-[1fr_1fr] gap-x-5 gap-y-[.1rem] wide:mt-5">
            {[m.striker, m.nonStriker].map((n, i) => (
              <Player key={n} name={n} note={i ? undefined : 'on strike'} facing={!i} figure={bat(n)?.runs ?? 0} detail={bat(n)?.balls ?? 0} />
            ))}
            {m.bowler && <Player name={m.bowler} note="bowling" className="col-span-full" figure={`${bowl?.wickets ?? 0}/${bowl?.runs ?? 0}`} detail={oversText(bowl?.legal ?? 0)} />}
          </dl>
        )}
      </div>
      <div className="flex flex-col px-2 pb-[.8rem] wide:p-0">
        {!compact && <Ground m={m} balls={balls} />}
        {over.length > 0 && (
          // On a phone this sits above the ground, where the bottom tabs cannot cover it.
          <div className="mt-[.3rem] mb-[.6rem] flex min-h-[52px] w-full max-w-[620px] flex-wrap items-center gap-[.35rem] rounded-[26px] bg-night py-[.4rem] pr-2 pl-[.9rem] text-white max-wide:order-first wide:mx-auto wide:mt-[.6rem] wide:mb-0" aria-label={`Over ${last!.over}`}>
            <span className="mr-[.2rem] font-semibold">Over {last!.over}</span>
            {over.map((b) => <Chip key={b.seq} b={b} className={b === last ? 'animate-land' : ''} />)}
            <b className="ml-auto px-[.6rem] font-display text-[1.5rem]/none font-extrabold">{over.reduce((t, b) => t + b.runs, 0)}</b>
          </div>
        )}
      </div>
      <p className="sr-only" aria-live="polite">{last && (last.wicket || last.batRuns >= 4) ? `${describe(last)}. ${last.battingTeam} ${last.score.runs} for ${last.score.wickets}` : ''}</p>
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
    <article className={`${panel} mb-3`}>
      <h2 className={`${heading} mb-[.4rem]`}>Run race</h2>
      <svg className="block w-full max-w-[640px]" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={cards.map((c) => `${c.team} ${c.runs} after ${oversText(c.legal)} overs`).join('. ')}>
        {[0, 5, 10, 15, 20].filter((o) => o <= m.oversLimit).map((o) => { const x = 26 + (o / m.oversLimit) * (W - 80); return <g key={o}><path d={`M${x} 6V${H - 18}`} stroke="#dfe3ee" /><text className="fill-muted font-sans text-[10px] font-semibold" x={x} y={H - 4} textAnchor="middle">{o}</text></g>; })}
        {lines.map(({ c, pts, end, wickets }, i) => {
          const kit = kitOf(m, c.team);
          return (
            <g key={c.innings}>
              <polyline points={pts.map((p) => p.join()).join(' ')} fill="none" stroke={kit.color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
              {wickets.map(([x, y], k) => <circle key={k} cx={x} cy={y} r="3.6" fill="#fff" stroke="#d3122a" strokeWidth="2" />)}
              <text className="fill-ink font-display text-[12px] font-extrabold" x={end[0] + 7} y={end[1] + 4 + (i ? 12 : clash ? -9 : 0)}>{shortOf(m, c.team)} {c.runs}</text>
            </g>
          );
        })}
      </svg>
      <p className="text-muted">Total after each over. Red rings are overs with a wicket.</p>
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
    <div className={data.balls.length ? 'px-4 py-3' : 'w-full'}>
      {!(m.feed && m.status === 'completed') && <button className={quiet()} onClick={() => act(m.running ? 'pause' : 'simulate')}>{label}</button>}
      {error && <p className={errorText} role="alert">{error}</p>}
      {m.feed && (m.running || m.status === 'completed') && <Scorer m={m} balls={data.balls} />}
    </div>
  );
  if (!data.balls.length) return <div className={state}><h2 className={stateTitle}>No balls yet</h2><p>Commentary starts with the first delivery.</p>{admin}</div>;
  const language = 'min-h-[44px] rounded-[22px] bg-tint px-4 font-bold aria-pressed:bg-night aria-pressed:text-white';
  const shown = [...data.balls].reverse().slice(0, all ? undefined : 36);
  const summaries = data.summaries.filter((s) => s.round === m.round);
  return (
    <section aria-label="Ball by ball">
      {admin}
      {summaries.map((s) => (
        <article className="bg-night p-4 text-white wide:mb-3 wide:rounded-[20px]" key={s.innings}>
          <h2 className={`${heading} mb-[.4rem]`}>Innings {s.innings} summary</h2><p>{s.summary}</p><ul className="mt-2 list-disc pl-[1.2rem]">{s.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
        </article>
      ))}
      <div className="flex gap-[.4rem] px-4 py-2" role="group" aria-label="Commentary language">
        <button className={language} aria-pressed={lang === 'en'} onClick={() => speak('en')}>English</button>
        <button className={language} aria-pressed={lang === 'hi'} onClick={() => speak('hi')} lang="hi">हिंदी</button>
      </div>
      <ol className="relative wide:max-h-[85vh] wide:overflow-y-auto wide:rounded-[20px]" tabIndex={0} aria-label="Balls, newest first">
        {shown.map((b) => (
          <li key={b.seq} className={`grid grid-cols-[2.5rem_44px_1fr] items-start gap-2 border-b border-line px-4 py-[.7rem] ${b.wicket ? 'bg-ball text-white' : b.batRuns === 6 ? 'bg-cream' : b.batRuns === 4 ? 'bg-[#e4f6ea]' : 'bg-paper'}`}>
            <span className={`font-display text-[1.05rem]/[36px] font-bold tabular-nums ${b.wicket ? '' : 'text-muted'}`}>{b.over - 1}.{b.ballInOver}</span>
            <Chip b={b} onRed className="justify-self-center" />
            <p lang={lang} className={`pt-[.35rem] wrap-anywhere ${b.wicket || b.batRuns === 6 || b.batRuns === 4 ? 'font-semibold' : ''}`}>{(lang === 'hi' ? b.commentaryHi : b.commentary) ?? plainLine(b, lang)}{b.legal && b.ballInOver === 6 && <small className={`mt-[.3rem] block font-semibold ${b.wicket ? '' : 'text-muted'}`}>{lang === 'hi' ? `ओवर ${b.over} समाप्त` : `End of over ${b.over}`}: {b.battingTeam} {b.score.runs}/{b.score.wickets}</small>}</p>
          </li>
        ))}
      </ol>
      {!all && data.balls.length > 36 && <button className={`${quiet()} m-4`} onClick={() => setAll(true)}>Show all {data.balls.length} balls</button>}
    </section>
  );
}

function Scorecard({ data }: { data: MatchData }) {
  const cards = useMemo(() => buildScorecard(data.balls), [data.balls]);
  if (!cards.length) return <div className={state}><h2 className={stateTitle}>No scorecard yet</h2><p>It fills in from the first ball.</p></div>;
  return (
    <section aria-label="Scorecard">
      <RunRace m={data.match!} cards={cards} />
      {[...cards].reverse().map((c) => (
        <article className={`${panel} mb-3`} key={c.innings}>
          <h2 className={`${heading} mb-[.4rem] flex justify-between gap-4 border-b-5`} style={{ borderColor: kitOf(data.match!, c.team).color }}>{c.team} <span>{c.runs}/{c.wickets} ({oversText(c.legal)})</span></h2>
          <table className={TABLE}>
            <thead><tr><th scope="col">Batter</th><th scope="col"><abbr title="Runs">R</abbr></th><th scope="col"><abbr title="Balls">B</abbr></th><th scope="col">4s</th><th scope="col">6s</th><th scope="col"><abbr title="Strike rate">SR</abbr></th></tr></thead>
            <tbody>{c.batting.map((b) => <tr key={b.name}><th scope="row">{b.name}<small className="block font-normal text-muted">{b.out ?? 'not out'}</small></th><td><b>{b.runs}</b></td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{b.balls ? ((b.runs * 100) / b.balls).toFixed(0) : '-'}</td></tr>)}</tbody>
          </table>
          <p className="text-muted">Extras: {c.extras}</p>
          <table className={TABLE}>
            <thead><tr><th scope="col">Bowler</th><th scope="col"><abbr title="Overs">O</abbr></th><th scope="col"><abbr title="Runs">R</abbr></th><th scope="col"><abbr title="Wickets">W</abbr></th><th scope="col"><abbr title="Economy">Econ</abbr></th></tr></thead>
            <tbody>{c.bowling.map((b) => <tr key={b.name}><th scope="row">{b.name}</th><td>{oversText(b.legal)}</td><td>{b.runs}</td><td><b>{b.wickets}</b></td><td>{b.legal ? ((b.runs * 6) / b.legal).toFixed(1) : '-'}</td></tr>)}</tbody>
          </table>
        </article>
      ))}
    </section>
  );
}
