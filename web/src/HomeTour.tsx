import { useEffect, useRef, useState, type ReactNode } from 'react';
import { plainLine, type Lang } from '../../shared/commentary.ts';
import { buildScorecard } from '../../shared/cricket.ts';
import type { Ball, MatchResult, MatchView } from '../../shared/types.ts';
import { Chip, LiveTables, RunRace } from './MatchSections.tsx';
import { figures } from './Result.tsx';
import { shortOf } from './teams.ts';

const Lines = ({ balls, lang }: { balls: Ball[]; lang: Lang }) => (
  <ol>{balls.slice(-6).reverse().map((b) => (
    <li key={b.seq} className={`flex items-start gap-3 border-b border-line px-4 py-3 ${b.wicket ? 'bg-ball text-white' : ''}`}>
      <Chip b={b} onRed /><p lang={lang} className="pt-1">{(lang === 'hi' ? b.commentaryHi : b.commentary) ?? plainLine(b, lang)}</p>
    </li>
  ))}</ol>
);
const Big = ({ children }: { children: ReactNode }) => <p className="font-display text-[1.6rem]/[1.15] font-extrabold">{children}</p>;

interface Data { m: MatchView; balls: Ball[]; result?: MatchResult }
/** What the app can do. Each screen is drawn from the match that is on now, not from a saved picture. */
const STEPS: { name: string; text: string; screen: (d: Data) => ReactNode }[] = [
  { name: 'Follow', text: 'Every ball reaches you moments after it is bowled. Lose your signal, and the ones you missed are filled in.', screen: ({ balls }) => <Lines balls={balls} lang="en" /> },
  { name: 'हिंदी में', text: 'Switch the commentary to Hindi with one tap. It stays that way next time.', screen: ({ balls }) => <Lines balls={balls} lang="hi" /> },
  { name: 'Read the game', text: 'Partnership, required rate, fall of wickets and the run race, worked out from every ball.', screen: ({ m, balls }) => <><LiveTables m={m} balls={balls} narrow /><RunRace m={m} cards={buildScorecard(balls)} /></> },
  {
    name: 'Predict', text: 'Say how many runs the next over brings. The right range is worth 10 points on the leaderboard.', screen: ({ m }) => (
      <div className="p-4"><Big>{m.nextOver ? `Over ${m.nextOver.over}: how many runs?` : 'How many runs?'}</Big>
        <div className="mt-4 grid gap-3 text-center font-display text-[2.2rem]/[5rem] font-extrabold"><p className="rounded-[16px] bg-tint">0-5</p><p className="rounded-[16px] bg-mint">6-10</p><p className="rounded-[16px] bg-six">11+</p></div></div>
    ),
  },
  {
    name: 'Ask', text: 'Type or say a question. The answer comes only from the balls of this match.', screen: ({ balls }) => {
      const best = buildScorecard(balls).flatMap((c) => c.batting).sort((a, b) => b.runs - a.runs)[0];
      return <div className="grid gap-3 p-4"><p className="justify-self-end rounded-[18px] rounded-br-[4px] bg-night px-4 py-2 text-white">Who is the top scorer?</p>{best && <p className="mr-6 justify-self-start rounded-[18px] rounded-bl-[4px] bg-tint px-4 py-2">{best.name}, with {best.runs} off {best.balls} balls.</p>}</div>;
    },
  },
  {
    name: 'Honour the best', text: 'Each match ends with a player of the match, picked by a fixed rule: a point a run, 25 a wicket.', screen: ({ result }) => (
      result?.player ? <div className="grid justify-items-center gap-2 px-4 py-10 text-center"><Trophy /><Big>{result.player.name}</Big><p>{result.player.team}</p><p className="rounded-full bg-six px-4 py-1 font-bold">{figures(result.player)}</p><p className="text-muted">{result.result}</p></div>
        : <p className="p-6 text-center text-muted">The first match is still being played.</p>
    ),
  },
];
const Trophy = () => <svg className="size-[84px] fill-six stroke-night stroke-2 [stroke-linejoin:round]" viewBox="0 0 48 48"><path d="M14 10H6c0 8 4 12 9 12M34 10h8c0 8-4 12-9 12" fill="none" /><path d="M14 6h20v12c0 7-4 12-10 12s-10-5-10-12zM21 30h6v6h-6zM15 36h18v6H15z" /></svg>;

function Phone({ m, children }: { m: MatchView; children: ReactNode }) {
  return (
    <div className="mx-auto h-[600px] w-[320px] overflow-hidden rounded-[44px] border-[10px] border-night bg-paper text-[.92rem] shadow-[0_18px_50px_rgb(26_35_80/.25)]">
      <div className="bg-team px-4 pt-5 pb-3 text-on-team">
        <p className="font-semibold">{shortOf(m, m.battingTeam)}</p>
        <p className="font-display text-[2.6rem]/none font-extrabold tabular-nums">{m.score.runs}/{m.score.wickets} <span className="font-sans text-[1rem] font-normal">{m.score.overs} overs</span></p>
      </div>
      {children}
    </div>
  );
}

export function Tour(data: Data) {
  const [on, setOn] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    // The step that crosses the middle of the window is the one on the phone.
    const watch = new IntersectionObserver((seen) => { for (const e of seen) if (e.isIntersecting) setOn([...list.current!.children].indexOf(e.target)); }, { rootMargin: '-50% 0px -50% 0px' });
    for (const li of list.current!.children) watch.observe(li);
    return () => watch.disconnect();
  }, []);
  return (
    <section id="features" className="bg-paper px-4 py-14 wide:px-gutter wide:pt-20 wide:pb-10" aria-labelledby="features-h">
      <h2 id="features-h" className="max-w-[16ch] font-display text-[clamp(2rem,5vw,3.4rem)]/[1.05] font-extrabold text-balance">One ball bowled. So much to do with it.</h2>
      <div className="wide:grid wide:grid-cols-[1fr_360px] wide:gap-16">
        <ol ref={list} className="max-wide:mt-8 max-wide:grid max-wide:gap-12">
          {STEPS.map((s, i) => (
            <li key={s.name} className={`border-l-4 pl-5 transition-colors duration-300 wide:flex wide:min-h-[62vh] wide:flex-col wide:justify-center wide:pl-10 ${i === on ? 'wide:border-team' : 'wide:border-line'} max-wide:border-0 max-wide:pl-0`}>
              <h3 className={`font-display text-[2rem]/[1.1] font-extrabold transition-colors duration-300 wide:text-[3.6rem] ${i === on ? '' : 'wide:text-[#868db0]'}`}>{s.name}</h3>
              <p className="mt-2 max-w-[34ch] text-[1.1rem] text-muted wide:text-[1.25rem]">{s.text}</p>
              <div className="mt-4 max-h-[400px] overflow-hidden rounded-[20px] border-2 border-line wide:hidden" aria-hidden="true" inert>{s.screen(data)}</div>
            </li>
          ))}
        </ol>
        <div className="max-wide:hidden" aria-hidden="true" inert><div className="sticky top-[max(1rem,calc(50vh-300px))]"><Phone m={data.m}>{STEPS[on].screen(data)}</Phone></div></div>
      </div>
    </section>
  );
}
