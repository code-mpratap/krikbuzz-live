import { useEffect, useRef, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { Ball, MatchView } from '../../shared/types.ts';
import { Ground } from './Ground.tsx';
import { TvBar } from './MatchSections.tsx';

const EXPAND = 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5';
export const FullButton = ({ onClick, className = '' }: { onClick: () => void; className?: string }) => (
  <button className={`grid size-[44px] flex-none place-items-center rounded-[12px] bg-night/75 text-white hover:bg-[#303c80] ${className}`} aria-label="Full screen" title="Full screen" onClick={onClick}>
    <svg className="size-[22px] fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]" viewBox="0 0 24 24" aria-hidden="true"><path d={EXPAND} /></svg>
  </button>
);

/**
 * The ground over the whole window, and over the whole display where the browser allows it. An iPhone does not, so there
 * it only fills the page.
 */
export function FullGround({ m, balls, caption, lang, style, onClose }: { m: MatchView; balls: Ball[]; caption?: string; lang: string; style: CSSProperties; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = box.current!, page = document.getElementById('root')!, before = document.activeElement as HTMLElement | null;
    page.inert = true;
    document.documentElement.style.overflow = 'hidden';
    el.querySelector('button')!.focus();
    el.requestFullscreen?.().catch(() => {});
    const left = () => { if (!document.fullscreenElement) close.current(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    document.addEventListener('fullscreenchange', left);
    addEventListener('keydown', key);
    return () => {
      document.removeEventListener('fullscreenchange', left);
      removeEventListener('keydown', key);
      if (document.fullscreenElement) void document.exitFullscreen();
      page.inert = false;
      document.documentElement.style.overflow = '';
      before?.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div ref={box} style={style} className="fixed inset-0 z-20 flex h-[100dvh] flex-col overflow-y-auto bg-night text-white" role="dialog" aria-modal="true" aria-label={`${m.title}, full screen`}>
      <div className="flex items-center justify-between gap-4 px-4 pt-[max(.5rem,env(safe-area-inset-top))]">
        <p className="font-semibold">{m.title}</p>
        <button className="min-h-[44px] rounded-[12px] px-3 font-bold whitespace-nowrap hover:bg-[#303c80]" onClick={onClose}>Exit full screen</button>
      </div>
      <div className="grid flex-1 place-items-center px-2"><div className="w-[min(100%,calc((100dvh-11.5rem)*1.29))]"><Ground m={m} balls={balls} size="full" /></div></div>
      {caption && <p className="mx-auto my-2 line-clamp-2 max-w-[70ch] px-4 text-center text-[1.1rem] font-semibold" lang={lang}>{caption}</p>}
      <TvBar m={m} balls={balls} score />
    </div>,
    document.body,
  );
}
