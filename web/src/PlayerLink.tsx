import { createContext, useContext } from 'react';

/** Opens a player's card. The match page provides it. Anywhere else a name is only text. */
export const OpenPlayer = createContext<((name: string) => void) | null>(null);

/** A player's name as a button. With `row`, the button covers the nearest `relative` box, so a click anywhere in it counts. */
export function PlayerLink({ name, row = false }: { name: string; row?: boolean }) {
  const open = useContext(OpenPlayer);
  if (!open) return <>{name}</>;
  return <button type="button" className={`text-left ${row ? 'after:absolute after:inset-0 hover:after:bg-night/5 active:after:bg-night/10' : 'py-1 hover:underline'}`} aria-haspopup="dialog" onClick={() => open(name)}>{name}</button>;
}
