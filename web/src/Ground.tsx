import { useEffect, useRef } from 'react';
import type { Ball, MatchView } from '../../shared/types.ts';
import { kitOf } from './teams.ts';

// The batter stands at the top of the pitch facing down the screen, so a right-hander's off side is on the left.
export const BAT = { x: 200, y: 122 };
const BOWL = { x: 200, y: 196 };
export const OVAL = { x: 200, y: 155, rx: 172, ry: 122 };
const AIM: Record<string, [number, number]> = {
  point: [-1, -0.05], cover: [-1, 0.42], 'mid-off': [-0.42, 1], 'long-off': [-0.62, 1], 'third man': [-0.75, -0.8],
  'square leg': [1, -0.05], midwicket: [1, 0.42], 'mid-on': [0.42, 1], 'long-on': [0.62, 1], 'fine leg': [0.75, -0.8],
};
/** The keeper first, the bowler last. Nobody stands where a four crosses the rope, or it would look like a stop. */
const FIELDERS: [number, number][] = [[200, 92], [64, 122], [88, 196], [152, 214], [118, 74], [338, 128], [306, 196], [250, 218], [286, 74], [200, 262], [191, 206]];
const FLIGHT_MS = 1050;
/** Out to the ball and back again, before the next one is bowled. */
const FIELDING_MS = 2300;

const STUMPS: [number, string][] = [[196, '[--r:-75deg] [--x:-14px]'], [200, '[--r:25deg] [--x:2px]'], [204, '[--r:80deg] [--x:15px]']];

/** Where the ball ends up: a share of the distance from the bat to the rope in the direction of its zone. */
export function landing(b: Ball) {
  const [dx, dy] = AIM[b.zone] ?? [0, 1];
  const px = BAT.x - OVAL.x, py = BAT.y - OVAL.y;
  const A = (dx / OVAL.rx) ** 2 + (dy / OVAL.ry) ** 2;
  const B = 2 * ((px * dx) / OVAL.rx ** 2 + (py * dy) / OVAL.ry ** 2);
  const C = (px / OVAL.rx) ** 2 + (py / OVAL.ry) ** 2 - 1;
  const rope = (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A);
  const share = b.batRuns === 6 ? 1.13 : b.batRuns === 4 ? 1 : b.batRuns === 3 ? 0.9 : b.batRuns === 2 ? 0.75 : b.batRuns === 1 ? 0.55
    : b.wicket?.kind === 'caught' ? 0.7 : b.wicket?.kind === 'run out' ? 0.4 : b.extraType === 'bye' || b.extraType === 'legbye' ? 0.35 : 0.2;
  return { x: BAT.x + dx * rope * share, y: BAT.y + dy * rope * share };
}
const atStumps = (b: Ball) => !!b.wicket && ['bowled', 'lbw', 'stumped'].includes(b.wicket.kind);
/** Who moves, and how far. The nearest goes to the ball and the next nearest backs up. Nobody moves for a ball that hit the stumps or pads. */
function fielding(b: Ball, end: { x: number; y: number }) {
  if (b.wicket && ['bowled', 'lbw'].includes(b.wicket.kind)) return [];
  const near = FIELDERS.map(([x, y], i) => ({ i, dx: end.x - x, dy: end.y - y })).sort((a, z) => Math.hypot(a.dx, a.dy) - Math.hypot(z.dx, z.dy));
  // A boundary beats the fielder, who pulls up short of the rope.
  const share = b.batRuns >= 4 ? 0.7 : 1;
  return [{ ...near[0], share }, { ...near[1], share: 0.3 }];
}
const eventOf = (b: Ball | undefined) => (!b ? null : b.wicket ? 'out' : b.batRuns === 6 ? 'six' : b.batRuns === 4 ? 'four' : null);
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Ground({ m, balls, size }: { m: MatchView; balls: Ball[]; size?: 'small' | 'full' }) {
  const last = balls.at(-1);
  const ball = useRef<SVGGElement>(null);
  const trail = useRef<SVGLineElement>(null);
  const men = useRef<(SVGCircleElement | null)[]>([]);
  const first = useRef<number | null>(null);
  if (last && first.current === null) first.current = last.seq;
  const fresh = !!last && last.seq !== first.current; // Nothing replays for the ball that was already there on opening.
  const event = eventOf(last);
  // A scorer may not say where the ball went. Then no path is drawn, rather than a made-up one.
  const end = !last || (!last.zone && !atStumps(last) && last.extraType !== 'wide') ? null : (atStumps(last) || last.extraType === 'wide' ? { x: BAT.x + (last.extraType === 'wide' ? -14 : 0), y: BAT.y - 22 } : landing(last));

  useEffect(() => {
    if (!last || !end || !fresh || calm()) return;
    const at = (p: { x: number; y: number }, scale = 1) => `translate(${p.x}px, ${p.y}px) scale(${scale})`;
    const mid = { x: (BAT.x + end.x) / 2, y: (BAT.y + end.y) / 2 };
    const high = last.batRuns === 6 ? 3 : last.wicket?.kind === 'caught' ? 2.2 : 1.1;
    const a = ball.current?.animate([
      { transform: at(BOWL), offset: 0, easing: 'linear' },
      { transform: at(BAT), offset: 0.3, easing: 'cubic-bezier(.1,.6,.5,1)' },
      { transform: at(mid, high), offset: 0.62, easing: 'cubic-bezier(.4,.1,.8,.8)' },
      { transform: at(end), offset: 1 },
    ], { duration: FLIGHT_MS });
    // A catch is taken as the ball comes down. Along the ground, the fielder gets there a moment later.
    const there = (last.wicket?.kind === 'caught' ? FLIGHT_MS : FLIGHT_MS + 200) / FIELDING_MS;
    const runs = fielding(last, end).map(({ i, dx, dy, share }) => {
      const out = `translate(${dx * share}px, ${dy * share}px) scale(${share < 0.5 ? 1 : 1.35})`;
      return men.current[i]?.animate([
        { transform: 'none', offset: 0 }, { transform: 'none', offset: (FLIGHT_MS * 0.3) / FIELDING_MS, easing: 'cubic-bezier(.3,0,.4,1)' },
        { transform: out, offset: there }, { transform: out, offset: 0.72, easing: 'ease-in-out' }, { transform: 'none', offset: 1 },
      ], { duration: FIELDING_MS });
    });
    const t = trail.current?.animate([{ strokeDashoffset: 1, offset: 0 }, { strokeDashoffset: 1, offset: 0.3 }, { strokeDashoffset: 0, offset: 1 }], { duration: FLIGHT_MS });
    return () => { a?.cancel(); t?.cancel(); for (const r of runs) r?.cancel(); };
  }, [last?.seq]);

  const boundaries = balls.filter((b) => b.innings === m.innings && b.batRuns >= 4 && b.zone && b !== last);
  const batting = kitOf(m, m.battingTeam).color;
  const fieldingKit = kitOf(m, m.bowlingTeam).color;
  const tone = event === 'out' ? '#fff' : event ? '#ffe14d' : '#fff';

  const roar = event && fresh && event !== 'out' ? 'animate-roar' : '';

  return (
    <div className={`relative mx-auto w-full overflow-x-clip ${size === 'full' ? '' : 'max-w-[620px]'}`}>
      <svg className="block w-full overflow-visible" viewBox="0 0 400 310" role="img" aria-label={last ? `${last.zone ? `Last ball went towards ${last.zone}. ` : ''}${balls.filter((b) => b.innings === m.innings && b.batRuns >= 4).length} boundaries this innings.` : 'The ground, before play'}>
        <defs>
          <clipPath id="oval"><ellipse cx={OVAL.x} cy={OVAL.y} rx={OVAL.rx} ry={OVAL.ry} /></clipPath>
        </defs>
        <g key={event && fresh ? `roar${last!.seq}` : 'still'} className="fill-none stroke-4 [stroke-dasharray:.1_6] [stroke-linecap:round]">
          <ellipse cx="200" cy="155" rx="195" ry="147" fill="#1a2350" />
          <ellipse cx="200" cy="155" rx="190" ry="141" stroke={batting} className={roar} />
          <ellipse cx="200" cy="155" rx="185" ry="135" stroke="#fff" className={roar && `${roar} [animation-delay:.95s]`} />
          <ellipse cx="200" cy="155" rx="180" ry="129" stroke={fieldingKit} className={roar} />
        </g>
        <g clipPath="url(#oval)">
          <rect width="400" height="310" fill="#1f9a50" />
          {Array.from({ length: 8 }, (_, i) => <rect key={i} x={i * 50} width="25" height="310" fill="#26a85a" />)}
          <ellipse cx="200" cy="158" rx="98" ry="76" fill="none" stroke="#fff" strokeOpacity=".55" strokeDasharray="5 5" />
        </g>
        <ellipse cx={OVAL.x} cy={OVAL.y} rx={OVAL.rx - 3} ry={OVAL.ry - 3} fill="none" stroke="#fff" strokeWidth="3" />
        {boundaries.map((b) => { const p = landing(b); return <line key={b.seq} x1={BAT.x} y1={BAT.y} x2={p.x} y2={p.y} stroke={b.batRuns === 6 ? '#ffe14d' : '#fff'} strokeOpacity=".38" strokeWidth="1.5" />; })}
        <rect x="188" y="112" width="24" height="92" rx="2" fill="#dcbf85" />
        <path d="M184 122h32M184 194h32" stroke="#fff" strokeWidth="1.5" />
        {FIELDERS.map(([x, y], i) => <circle key={i} ref={(e) => { men.current[i] = e; }} data-fielder className="origin-center [transform-box:fill-box]" cx={x} cy={y} r="5" fill={fieldingKit} stroke="#fff" strokeWidth="1.5" />)}
        <circle cx="209" cy="198" r="5" fill={batting} stroke="#fff" strokeWidth="1.5" />
        <circle cx="207" cy="122" r="5.5" fill={batting} stroke="#fff" strokeWidth="2" />
        <g key={`s${last?.seq}`} className="stroke-white stroke-[2.2] [stroke-linecap:round]">
          {STUMPS.map(([x, flight]) => <path key={x} d={`M${x} 105v11`} className={`origin-bottom [transform-box:fill-box] ${event === 'out' && fresh ? `animate-fly ${flight}` : ''}`} />)}
        </g>
        {last && end && (
          <g key={last.seq}>
            <line ref={trail} x1={BAT.x} y1={BAT.y} x2={end.x} y2={end.y} stroke={tone} strokeWidth="3" strokeLinecap="round" pathLength={1} strokeDasharray="1" />
            <g ref={ball} style={{ transform: `translate(${end.x}px, ${end.y}px)` }}><circle r="5" fill="#d3122a" stroke="#fff" strokeWidth="1.5" /></g>
          </g>
        )}
      </svg>
      {event && fresh && (
        <div key={last!.seq} className="pointer-events-none absolute inset-0 grid animate-shout place-content-center text-center opacity-0 motion-reduce:hidden" aria-hidden="true">
          <strong className={`font-display font-extrabold tracking-[-.03em] [paint-order:stroke_fill] ${size === 'small' ? 'text-[3rem]/[.8] [-webkit-text-stroke-width:5px]' : 'text-[clamp(5rem,26vw,9rem)]/[.8] [-webkit-text-stroke-width:10px] wide:text-[8rem]'} ${event === 'six' ? 'text-six' : 'text-white'} ${event === 'out' ? '[-webkit-text-stroke-color:var(--color-ball)]' : '[-webkit-text-stroke-color:var(--color-night)]'}`}>{event === 'six' ? 'Six!' : event === 'four' ? 'Four!' : 'Out!'}</strong>
          <span className={`justify-self-center rounded-[20px] px-[.9rem] py-[.1rem] font-bold text-white ${size === 'small' ? 'mt-2 text-[.75rem]' : 'mt-4'} ${event === 'out' ? 'bg-ball' : 'bg-night'}`}>{event === 'out' ? `${last!.wicket!.playerOut}, ${last!.wicket!.kind}` : last!.batter}</span>
        </div>
      )}
    </div>
  );
}
