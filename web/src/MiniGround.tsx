import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Ball, MatchView } from '../../shared/types.ts';
import { FullButton } from './FullGround.tsx';
import { Ground } from './Ground.tsx';
import { shortOf } from './teams.ts';

const EDGE = 8;
/** Less movement than this is a click with an unsteady hand, not a drag. */
const DRAG = 6;
const STEP: Record<string, [number, number]> = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] };

/** The ground in a small window, for as long as the big one (`stage`) is scrolled out of sight. */
export function MiniGround({ m, balls, stage, onOpen, onFull }: { m: MatchView; balls: Ball[]; stage: HTMLElement | null; onOpen: () => void; onFull: () => void }) {
  const [away, setAway] = useState(false);
  // Null is the usual corner. Once a fan has moved it, it stays there the next time too.
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);

  useEffect(() => {
    if (!stage) return;
    const watch = new IntersectionObserver(([e]) => setAway(e.intersectionRatio < 0.3), { threshold: 0.3 });
    watch.observe(stage);
    return () => watch.disconnect();
  }, [stage]);

  const put = (x: number, y: number) => {
    const { offsetWidth: w, offsetHeight: h } = box.current!;
    setSpot({ x: Math.max(EDGE, Math.min(x, document.documentElement.clientWidth - w - EDGE)), y: Math.max(EDGE, Math.min(y, innerHeight - h - EDGE)) });
  };
  useEffect(() => {
    const again = () => { if (spot && box.current) put(spot.x, spot.y); }; // A smaller window must not leave it outside.
    again();
    addEventListener('resize', again);
    return () => removeEventListener('resize', again);
  }, [spot?.x, spot?.y, away]);

  if (!away || !balls.length) return null;
  const grab = (down: PointerEvent<HTMLDivElement>) => {
    if (down.button) return;
    const r = down.currentTarget.getBoundingClientRect();
    dragged.current = false;
    // On the window, because a fast mouse leaves the small box before the box can follow.
    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== down.pointerId || (!dragged.current && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < DRAG)) return;
      dragged.current = true;
      if (box.current) put(e.clientX - (down.clientX - r.left), e.clientY - (down.clientY - r.top));
    };
    const drop = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', drop);
      removeEventListener('pointercancel', drop);
      setTimeout(() => { dragged.current = false; }); // After the click that the browser sends for a drag.
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', drop);
    addEventListener('pointercancel', drop);
  };
  return (
    <div
      ref={box} onPointerDown={grab} onClickCapture={(e) => { if (dragged.current) e.stopPropagation(); }}
      className={`fixed z-10 w-[190px] cursor-grab touch-none overflow-hidden rounded-[16px] bg-night text-white shadow-[0_10px_34px_rgb(26_35_80/.45)] ring-2 ring-white select-none active:cursor-grabbing motion-safe:animate-pop wide:w-[280px] ${spot ? '' : 'right-3 bottom-[5.4rem] wide:right-6 wide:bottom-6'}`}
      style={spot ? { left: spot.x, top: spot.y } : undefined}
    >
      <button
        className="block w-full cursor-[inherit] p-2 text-left" aria-label={`${m.battingTeam} ${m.score.runs} for ${m.score.wickets}. Go up to the ground`} title="Drag to move. Click to go up." onClick={onOpen}
        onKeyDown={(e) => {
          const by = STEP[e.key];
          if (!by) return;
          e.preventDefault();
          const r = box.current!.getBoundingClientRect();
          put(r.left + by[0], r.top + by[1]);
        }}
      >
        <Ground m={m} balls={balls} size="small" />
        <span className="mt-1 flex items-baseline justify-between px-1 font-display leading-tight font-extrabold tabular-nums"><span>{shortOf(m, m.battingTeam)} {m.score.runs}/{m.score.wickets}</span><small className="font-sans font-normal">{m.score.overs} overs</small></span>
        {m.status === 'live' && <span className="mt-1 block border-t border-white/20 px-1 pt-1 text-[.78rem] leading-snug"><span className="block truncate"><b>{m.striker}</b> on strike</span>{m.bowler && <span className="block truncate text-[#c3caea]">{m.bowler} bowling</span>}</span>}
      </button>
      <FullButton onClick={onFull} className="absolute top-0 right-0" />
    </div>
  );
}
