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
export const kitOf = (m: MatchView, team: string) => KITS[m.teams.find((t) => t.name === team)?.short ?? ''] ?? KITS.MUM;
export const shortOf = (m: MatchView, team: string) => m.teams.find((t) => t.name === team)?.short ?? team;
