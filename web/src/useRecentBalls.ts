import { useEffect, useState } from 'react';
import type { Ball, MatchView } from '../../shared/types.ts';
import { api } from './api.ts';

/** The balls of the current round, topped up when the match list says there are new ones. The home page needs no socket for this. */
export function useRecentBalls(m: MatchView | undefined) {
  const [balls, setBalls] = useState<Ball[]>([]);
  const [revision, setRevision] = useState(0);
  const key = m && `${m.id}:${m.lastSeq}:${m.revision}`;
  useEffect(() => {
    if (!m) return;
    let stale = false;
    const have = balls.at(-1);
    // A correction changes old balls, so then everything is read again.
    const since = have?.matchId === m.id && have.round === m.round && revision === m.revision ? have.seq : Math.max(0, m.roundStartSeq - 1);
    api<{ balls: Ball[] }>(`/matches/${m.id}/balls?since=${since}`).then((r) => {
      if (stale) return;
      setRevision(m.revision);
      setBalls((old) => [...old.filter((b) => b.matchId === m.id && b.seq <= since), ...r.balls].filter((b) => b.round === m.round));
    }, () => {});
    return () => { stale = true; };
  }, [key]);
  return balls;
}
