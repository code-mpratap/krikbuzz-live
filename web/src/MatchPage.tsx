import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { plainLine, type Lang } from '../../shared/commentary.ts';
import { buildScorecard } from '../../shared/cricket.ts';
import type { Ball, MatchResult, MatchView } from '../../shared/types.ts';
import { api, type Session } from './api.ts';
import { storyOf } from '../../shared/story.ts';
import { Scorer } from './Scorer.tsx';
import { Ground } from './Ground.tsx';
import { Ask, Chat, Predict } from './Panels.tsx';
import { Chip, describe, Graphs, LiveTables, OverBand, Overs, Scorecard, Squads } from './MatchSections.tsx';
import { Player as BestPlayer, roundsOf, useResults } from './Result.tsx';
import { kitOf } from './teams.ts';
import { errorText, heading, panel, primary, quiet, state, stateTitle } from './ui.ts';
import { WicketAlerts } from './WicketAlerts.tsx';
import { useMatch, type Connection, type MatchData } from './useMatch.ts';

/** The parts of a match, above the content. */
const VIEWS = ['Live', 'Scorecard', 'Overs', 'Graphs', 'Squads'] as const;
type View = (typeof VIEWS)[number];
/** On a phone the panels beside the match become tabs at the bottom. */
const TABS = ['Match', 'Predict', 'Chat', 'Ask'] as const;
type Tab = (typeof TABS)[number];
const ICONS: Record<Tab, string> = {
  Match: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M8 5c3 4 3 10 0 14M16 5c-3 4-3 10 0 14',
  Predict: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
  Chat: 'M4 5h16v11H10l-5 4v-4H4z',
  Ask: 'M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 17.5v.1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
};

export function MatchPage({ id, session, needLogin, onStarted }: { id: string; session: Session | null; needLogin: () => void; onStarted: () => void }) {
  const { data, connection, error, retry } = useMatch(id);
  const [tab, setTab] = useState<Tab>('Match');
  const [view, setView] = useState<View>(() => (new URLSearchParams(location.search).get('tab') === 'scorecard' ? 'Scorecard' : 'Live'));
  const wide = useWide();
  const m = data.match;
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('krikbuzz.lang') === 'hi' ? 'hi' : 'en'));
  const speak = (l: Lang) => { setLang(l); localStorage.setItem('krikbuzz.lang', l); };
  const story = useMemo(() => storyOf(data.balls, m?.oversLimit ?? 20), [data.balls, m?.oversLimit]);
  const result = useResults(m ? roundsOf([m]) : '')?.find((r) => r.matchId === id);

  if (error) return <main className="pb-24 wide:pb-12"><div className={state} role="alert"><h2 className={stateTitle}>We could not load this match</h2><p>{error}</p><button className={primary} onClick={retry}>Try again</button></div></main>;
  if (!m) return <main className="pb-24 wide:pb-12" aria-busy="true"><p className="sr-only">Loading match</p><div className="h-[420px] animate-beat bg-[#c3caea]" /><div className="mx-4 my-3 h-[72px] animate-beat rounded-[12px] bg-line" /><div className="mx-4 my-3 h-[72px] animate-beat rounded-[12px] bg-line" /></main>;

  const main = view === 'Scorecard' ? <Scorecard m={m} balls={data.balls} />
    : view === 'Overs' ? <Overs m={m} balls={data.balls} />
    : view === 'Graphs' ? <Graphs m={m} balls={data.balls} />
    : view === 'Squads' ? <Squads m={m} balls={data.balls} />
    : <><LiveTables m={m} balls={data.balls} />{result && <LastResult result={result} now={m.status === 'completed'} />}<WicketAlerts id={id} session={session} needLogin={needLogin} /><Feed data={data} story={story} lang={lang} speak={speak} session={session} onStarted={onStarted} /></>;
  const views = (
    <nav className="flex overflow-x-auto border-b border-line bg-paper px-2 wide:px-gutter" aria-label="Match">
      {VIEWS.map((v) => <button key={v} aria-current={v === view ? 'true' : undefined} onClick={() => setView(v)} className="min-h-[48px] border-b-4 border-transparent px-[.8rem] font-semibold whitespace-nowrap text-muted hover:text-ink aria-[current]:border-team aria-[current]:font-bold aria-[current]:text-ink wide:px-4">{v}</button>)}
    </nav>
  );
  const side = { Predict: <Predict data={data} id={id} session={session} needLogin={needLogin} />, Chat: <Chat data={data} id={id} session={session} needLogin={needLogin} />, Ask: <Ask id={id} session={session} needLogin={needLogin} /> };
  const tabs = (
    <nav className="fixed inset-x-0 bottom-0 z-5 flex bg-paper px-[.3rem] pt-[.3rem] pb-[max(.3rem,env(safe-area-inset-bottom))] shadow-[0_-2px_14px_rgb(26_35_80/.14)]" aria-label="Sections">
      {TABS.map((t) => (
        <button
          key={t} aria-current={t === tab ? 'true' : undefined} onClick={() => { setTab(t); scrollTo(0, 0); }}
          className="grid min-h-[56px] flex-1 justify-items-center gap-[.1rem] rounded-[14px] py-[.3rem] text-[.84rem]/[1.2] font-semibold text-muted aria-[current]:bg-team aria-[current]:font-bold aria-[current]:text-on-team"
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
      <Scoreboard m={m} balls={data.balls} connection={connection} heardAt={data.heardAt} watching={data.watching} compact={view !== 'Live' || (!wide && tab !== 'Match')} />
      {(wide || tab === 'Match') && views}
      {wide ? (
        <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(330px,1fr)] items-start gap-6 px-gutter py-5">
          {/* When content above changes, the browser keeps one thing still on the screen. It must be the right side, not this growing list. */}
          <div className="[overflow-anchor:none]">{main}</div>
          <div className="grid gap-4">{side.Predict}{side.Ask}{side.Chat}</div>
        </div>
      ) : (
        <>
          {tab === 'Match' && view === 'Live' && lastChat && <button className="block w-full truncate bg-tint px-4 py-[.65rem] text-left" onClick={() => setTab('Chat')}><b>{lastChat.name}</b> {lastChat.text}</button>}
          {tab === 'Match' ? main : side[tab]}
          {tabs}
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

function Scoreboard({ m, balls, connection, heardAt, watching, compact }: { m: MatchView; balls: Ball[]; connection: Connection; heardAt: number; watching: number | null; compact: boolean }) {
  const delayed = useDelayed(m, heardAt);
  const last = balls.at(-1);
  const over = last ? balls.filter((b) => b.innings === last.innings && b.over === last.over) : [];
  const card = useMemo(() => buildScorecard(balls).find((c) => c.innings === m.innings), [balls, m.innings]);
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
        {!compact && (
          <div className="mt-2 flex items-baseline justify-between gap-4 wide:mt-5">
            <p className="font-display text-[1.35rem]/[1.2] font-bold wide:text-[1.9rem]">{m.battingTeam}{upcoming ? ' bat first' : ''}</p>
            {connection === 'live' && watching !== null && <span className="text-[.9rem] whitespace-nowrap">{watching.toLocaleString('en-IN')} watching</span>}
          </div>
        )}
        {!compact && m.innings === 2 && m.firstInnings && <p className="mt-1">{m.bowlingTeam} <b>{m.firstInnings.runs}/{m.firstInnings.wickets}</b> ({m.firstInnings.overs})</p>}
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
      </div>
      <div className="flex flex-col px-2 pb-[.8rem] wide:p-0">
        {!compact && <Ground m={m} balls={balls} />}
        {over.length > 0 && (
          // On a phone this sits above the ground, where the bottom tabs cannot cover it.
          <div className="mt-[.3rem] mb-[.6rem] flex min-h-[52px] w-full max-w-[620px] items-center gap-[.35rem] rounded-[26px] bg-night py-[.4rem] pr-2 pl-[.9rem] text-white max-wide:order-first wide:mx-auto wide:mt-[.6rem] wide:mb-0" aria-label={`Over ${last!.over}`}>
            <span className="mr-[.2rem] font-semibold whitespace-nowrap">Over {last!.over}</span>
            <span className="flex min-w-0 flex-wrap gap-[.3rem]">{over.map((b) => <Chip key={b.seq} b={b} className={b === last ? 'animate-land' : ''} />)}</span>
            <b className="ml-auto px-[.6rem] font-display text-[1.5rem]/none font-extrabold">{over.reduce((t, b) => t + b.runs, 0)}</b>
          </div>
        )}
      </div>
      <p className="sr-only" aria-live="polite">{last && (last.wicket || last.batRuns >= 4) ? `${describe(last)}. ${last.battingTeam} ${last.score.runs} for ${last.score.wickets}` : ''}</p>
    </section>
  );
}

/** The simulated matches start again at once, so this keeps the last result in view. */
function LastResult({ result, now }: { result: MatchResult; now: boolean }) {
  return (
    <section className={`${panel} mb-3 max-wide:mt-3`} aria-label={now ? 'Result' : 'Last match'}>
      <h2 className={heading}>{now ? result.result : `Last match: ${result.result}`}</h2>
      <div className="mt-2 flex flex-wrap gap-x-8 gap-y-2">
        {result.innings.map((i) => <p key={i.team}><small className="block text-muted">{i.team}</small><b>{i.runs}/{i.wickets}</b> ({i.overs})</p>)}
        <BestPlayer result={result} />
      </div>
    </section>
  );
}

function Feed({ data, story, lang, speak, session, onStarted }: { data: MatchData; story: ReturnType<typeof storyOf>; lang: Lang; speak: (l: Lang) => void; session: Session | null; onStarted: () => void }) {
  const [all, setAll] = useState(false);
  const [highlights, setHighlights] = useState(false);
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
  const balls = highlights ? data.balls.filter((b) => b.wicket || b.batRuns === 4 || b.batRuns === 6) : data.balls;
  const shown = [...balls].reverse().slice(0, all ? undefined : 36);
  const summaries = data.summaries.filter((s) => s.round === m.round);
  return (
    <section aria-label="Ball by ball">
      {admin}
      {summaries.map((s) => (
        <article className="bg-night p-4 text-white wide:mb-3 wide:rounded-[20px]" key={s.innings}>
          <h2 className={`${heading} mb-[.4rem]`}>Innings {s.innings} summary</h2><p>{s.summary}</p><ul className="mt-2 list-disc pl-[1.2rem]">{s.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
        </article>
      ))}
      <div className="flex flex-wrap justify-between gap-[.4rem] px-4 py-2">
      <div className="flex gap-[.4rem]" role="group" aria-label="Commentary language">
        <button className={language} aria-pressed={lang === 'en'} onClick={() => speak('en')}>English</button>
        <button className={language} aria-pressed={lang === 'hi'} onClick={() => speak('hi')} lang="hi">हिंदी</button>
      </div>
      <button className={language} aria-pressed={highlights} onClick={() => setHighlights(!highlights)}>Highlights</button>
      </div>
      {!shown.length && <p className="px-4 py-3 text-muted">No fours, sixes or wickets yet.</p>}
      <ol className="relative wide:max-h-[85vh] wide:overflow-y-auto wide:rounded-[20px]" tabIndex={0} aria-label="Balls, newest first">
        {shown.map((b) => (
          <li key={b.seq}>
            {!highlights && b.legal && b.ballInOver === 6 && <OverBand b={b} balls={data.balls} lang={lang} />}
            <div className={`grid grid-cols-[2.5rem_44px_1fr] items-start gap-2 border-b border-line px-4 py-[.7rem] ${b.wicket ? 'bg-ball text-white' : b.batRuns === 6 ? 'bg-cream' : b.batRuns === 4 ? 'bg-[#e4f6ea]' : 'bg-paper'}`}>
            <span className={`font-display text-[1.05rem]/[36px] font-bold tabular-nums ${b.wicket ? '' : 'text-muted'}`}>{b.over - 1}.{b.ballInOver}</span>
            <Chip b={b} onRed className="justify-self-center" />
            <p lang={lang} className={`pt-[.35rem] wrap-anywhere ${b.wicket || b.batRuns === 6 || b.batRuns === 4 ? 'font-semibold' : ''}`}>{(lang === 'hi' ? b.commentaryHi : b.commentary) ?? plainLine(b, lang)}{story.has(b.seq) && <span className="mt-[.15rem] block font-bold">{story.get(b.seq)![lang]}</span>}</p>
            </div>
          </li>
        ))}
      </ol>
      {!all && balls.length > 36 && <button className={`${quiet()} m-4`} onClick={() => setAll(true)}>Show all {balls.length} balls</button>}
    </section>
  );
}
