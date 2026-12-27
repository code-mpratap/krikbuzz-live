import type { ReactNode } from 'react';

/** Moves inside the app without loading the page again. App listens for popstate. */
export function go(to: string) {
  history.pushState(null, '', to);
  dispatchEvent(new PopStateEvent('popstate'));
  scrollTo(0, 0);
}
/** A real link, so it can also be opened in a new tab. */
export function Link({ to, className, children, current }: { to: string; className?: string; children: ReactNode; current?: boolean }) {
  return (
    <a href={to} className={className} aria-current={current ? 'page' : undefined} onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      go(to);
    }}>{children}</a>
  );
}
