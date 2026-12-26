import { useEffect, useReducer, useState } from 'react';
import type { Ball, ChatMessage, InningsSummary, LeaderRow, MatchView, OverSlot } from '../../shared/types.ts';
import { api, ApiError } from './api.ts';

export type Connection = 'connecting' | 'live' | 'reconnecting' | 'offline';
export interface MatchData {
  match: MatchView | null;
  /** Every ball of the current round, in order. */
  balls: Ball[];
  chat: ChatMessage[];
  leaders: LeaderRow[] | null;
  summaries: InningsSummary[];
  lastOver: (OverSlot & { runs: number }) | null;
}
type Action =
  | { type: 'load'; match: MatchView; balls: Ball[]; summaries: InningsSummary[] }
  | { type: 'socket'; msg: any }
  | { type: 'chat'; messages: ChatMessage[] }
  | { type: 'leaders'; leaders: LeaderRow[] };

const empty: MatchData = { match: null, balls: [], chat: [], leaders: null, summaries: [], lastOver: null };
const mergeChat = (a: ChatMessage[], b: ChatMessage[]) =>
  [...new Map([...a, ...b].map((m) => [m.id, m])).values()].sort((x, y) => x.id - y.id).slice(-100);

function reduce(s: MatchData, a: Action): MatchData {
  if (a.type === 'load') return { ...s, match: a.match, balls: a.balls, summaries: a.summaries };
  if (a.type === 'chat') return { ...s, chat: mergeChat(s.chat, a.messages) };
  if (a.type === 'leaders') return { ...s, leaders: a.leaders };
  const m = a.msg;
  switch (m.type) {
    case 'ball': {
      const { match, ...ball } = m as Ball & { match?: MatchView };
      const last = s.balls.at(-1);
      if (last && ball.seq <= last.seq) return s;
      const sameRound = !last || last.round === ball.round;
      return { ...s, match: match ?? s.match, balls: sameRound ? [...s.balls, ball] : [ball] };
    }
    case 'commentary': return { ...s, balls: s.balls.map((b) => (b.seq === m.seq ? { ...b, commentary: m.text } : b)) };
    case 'snapshot': return { ...s, match: m.match };
    case 'chat': return { ...s, chat: mergeChat(s.chat, [m.message]) };
    case 'leaderboard': return { ...s, leaders: m.leaderboard };
    case 'over_result': return { ...s, lastOver: m };
    case 'innings_summary': return { ...s, summaries: [m, ...s.summaries.filter((x) => x.round !== m.round || x.innings !== m.innings)].slice(0, 2) };
    default: return s;
  }
}

export function useMatch(id: string) {
  const [data, dispatch] = useReducer(reduce, empty);
  const [connection, setConnection] = useState<Connection>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout>;
    let tries = 0;
    let lastSeq = 0;
    const saved = `krikbuzz.match.${id}`;

    const connect = () => {
      if (closed) return;
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?matchId=${encodeURIComponent(id)}&since=${lastSeq}`);
      ws.onopen = () => { tries = 0; setConnection('live'); };
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'ball') lastSeq = Math.max(lastSeq, msg.seq);
        dispatch({ type: 'socket', msg });
      };
      ws.onclose = () => {
        if (closed) return;
        setConnection(navigator.onLine ? 'reconnecting' : 'offline');
        // Random delay, so a whole stadium does not reconnect in the same instant.
        timer = setTimeout(connect, Math.random() * Math.min(10_000, 500 * 2 ** tries++) + 200);
      };
    };
    const wake = () => { if (!closed && ws?.readyState === WebSocket.CLOSED) { clearTimeout(timer); tries = 0; connect(); } };
    const dropped = () => setConnection('offline');

    (async () => {
      setError(null);
      try {
        const { match, summaries } = await api<{ match: MatchView; summaries: InningsSummary[] }>(`/matches/${id}`);
        const { balls } = await api<{ balls: Ball[] }>(`/matches/${id}/balls?since=${Math.max(0, match.roundStartSeq - 1)}`);
        if (closed) return;
        // A new round can start between the two requests.
        const current = balls.filter((b) => b.round === (balls.at(-1)?.round ?? 0));
        lastSeq = balls.at(-1)?.seq ?? match.lastSeq;
        dispatch({ type: 'load', match, balls: current, summaries });
        connect();
        api<{ messages: ChatMessage[] }>(`/matches/${id}/chat`).then((r) => dispatch({ type: 'chat', messages: r.messages }), () => {});
        api<{ leaderboard: LeaderRow[] }>(`/matches/${id}/leaderboard`).then((r) => dispatch({ type: 'leaders', leaders: r.leaderboard }), () => {});
      } catch (e) {
        if (closed) return;
        const copy = JSON.parse(localStorage.getItem(saved) ?? 'null') as MatchData | null;
        if (copy?.match && (e as ApiError).status !== 404) {
          dispatch({ type: 'load', match: copy.match, balls: copy.balls, summaries: copy.summaries });
          lastSeq = copy.balls.at(-1)?.seq ?? 0;
          setConnection('offline');
          connect();
        } else setError((e as Error).message);
      }
    })();
    window.addEventListener('online', wake);
    window.addEventListener('offline', dropped);
    document.addEventListener('visibilitychange', wake);
    return () => {
      closed = true;
      clearTimeout(timer);
      ws?.close();
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', dropped);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [id, attempt]);

  // Kept for the offline scorecard.
  useEffect(() => {
    if (!data.match || !data.balls.length) return;
    try { localStorage.setItem(`krikbuzz.match.${id}`, JSON.stringify({ match: data.match, balls: data.balls, summaries: data.summaries })); } catch { /* storage full */ }
  }, [id, data.match, data.balls, data.summaries]);

  return { data, connection, error, retry: () => setAttempt((a) => a + 1) };
}
