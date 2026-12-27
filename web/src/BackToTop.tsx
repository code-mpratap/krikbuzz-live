import { quiet } from './ui.ts';

export const toTop = () => scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
/** Waits at the end of a long page. */
export const BackToTop = ({ className = quiet() }: { className?: string }) => (
  <button className={`${className} inline-flex items-center gap-2`} onClick={toTop}>
    <svg className="size-[18px] fill-none stroke-current stroke-[2.5] [stroke-linecap:round] [stroke-linejoin:round]" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V5M5 12l7-7 7 7" /></svg>Back to top
  </button>
);
