import type { MatchView } from '../../shared/types.ts';

/** Kit colours: the whole match centre wears the batting side's. */
export const KITS: Record<string, { color: string; on: string }> = {
  MUM: { color: '#1d3fd1', on: '#ffffff' },
  CHE: { color: '#ffb400', on: '#241900' },
  DEL: { color: '#c81e3a', on: '#ffffff' },
  KOL: { color: '#5b2bbd', on: '#ffffff' },
};
export const kitOf = (m: MatchView, team: string) => KITS[m.teams.find((t) => t.name === team)?.short ?? ''] ?? KITS.MUM;
export const shortOf = (m: MatchView, team: string) => m.teams.find((t) => t.name === team)?.short ?? team;
