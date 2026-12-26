import type { MatchView } from '../../shared/types.ts';

/** Kit colours: the whole match centre wears the batting side's. */
export const KITS: Record<string, { color: string; on: string }> = {
  MUM: { color: '#1d3fd1', on: '#ffffff' },
  CHE: { color: '#ffb400', on: '#241900' },
  DEL: { color: '#c81e3a', on: '#ffffff' },
  KOL: { color: '#5b2bbd', on: '#ffffff' },
  BLR: { color: '#00707f', on: '#ffffff' },
  HYD: { color: '#ff7a1a', on: '#2a1000' },
  JAI: { color: '#c71f74', on: '#ffffff' },
  LUC: { color: '#8fd3ff', on: '#0b2233' },
};
/** For teams an admin creates. */
const SPARE = [{ color: '#0b6b3a', on: '#ffffff' }, { color: '#f7d33c', on: '#2a2000' }];
export const kitOf = (m: MatchView, team: string) => {
  const i = m.teams.findIndex((t) => t.name === team);
  return KITS[m.teams[i]?.short] ?? SPARE[Math.max(0, i)];
};
export const shortOf = (m: MatchView, team: string) => m.teams.find((t) => t.name === team)?.short ?? team;
