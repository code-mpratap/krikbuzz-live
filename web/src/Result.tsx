import { useEffect, useRef, useState } from 'react';
import type { MatchResult, MatchView } from '../../shared/types.ts';
import { api } from './api.ts';

/** Read again whenever `when` changes, at a random moment so that a full ground does not ask at once. */
export function useResults(when: string) {
  const [results, setResults] = useState<MatchResult[] | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (!when) return;
    const t = setTimeout(() => {
      api<{ results: MatchResult[] }>('/results').then((r) => setResults(r.results), () => {});
    }, first.current ? 0 : Math.random() * 3000);
    first.current = false;
    return () => clearTimeout(t);
  }, [when]);
  return results;
}
export const roundsOf = (matches: MatchView[]) => matches.map((m) => `${m.id}:${m.round}:${m.status === 'completed'}:${m.revision}`).join();

export const figures = (p: NonNullable<MatchResult['player']>) =>
  [p.runs || !p.wickets ? `${p.runs} off ${p.balls}` : '', p.wickets ? `${p.wickets}/${p.conceded}` : ''].filter(Boolean).join(' and ');

export function Player({ result }: { result: MatchResult }) {
  if (!result.player) return null;
  return <p><small className="block text-muted">Player of the match</small><b>{result.player.name}</b> {figures(result.player)}</p>;
}
