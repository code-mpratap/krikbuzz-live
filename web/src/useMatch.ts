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
  /** When the scorer or data feed of a real match was last heard from, by this device's clock. */
  heardAt: number;
  /** Fans on this match right now, over all servers. */
  watching: number | null;
}
type Action =
  | { type: 'load'; match: MatchView; balls: Ball[]; summaries: InningsSummary[] }
  | { type: 'socket'; msg: any }
  | { type: 'chat'; messages: ChatMessage[] }
  | { type: 'leaders'; leaders: LeaderRow[] };

const empty: MatchData = { match: null, balls: [], chat: [], leaders: null, summaries: [], lastOver: null, heardAt: 0, watching: null };
const heard = (match: MatchView | null | undefined, before: number) => (match?.feed ? Date.now() - match.feed.quietMs : before);
const mergeChat = (a: ChatMessage[], b: ChatMessage[]) =>
  [...new Map([...a, ...b].map((m) => [m.id, m])).values()].sort((x, y) => x.id - y.id).slice(-100);

function reduce(s: MatchData, a: Action): MatchData {
  if (a.type === 'load') {
    // Loading again after a correction: keep any ball that arrived over the socket in the meantime.
    const end = a.balls.at(-1);
    const newer = end ? s.balls.filter((b) => b.seq > end.seq && b.round === end.round) : [];
    return { ...s, match: newer.length ? s.match : a.match, balls: [...a.balls, ...newer], summaries: a.summaries, heardAt: heard(a.match, s.heardAt) };
  }
  if (a.type === 'chat') return { ...s, chat: mergeChat(s.chat, a.messages) };
  if (a.type === 'leaders') return { ...s, leaders: a.leaders };
  const m = a.msg;
  switch (m.type) {
    case 'ball': {
      const { match, watching, ...ball } = m as Ball & { match?: MatchView; watching?: number };
      const last = s.balls.at(-1);
      if (last && ball.seq <= last.seq) return s;
      const sameRound = !last || last.round === ball.round;
      return { ...s, match: match ?? s.match, balls: sameRound ? [...s.balls, ball] : [ball], heardAt: heard(match, s.heardAt), watching: watching ?? s.watching };
    }
    case 'commentary': return { ...s, balls: s.balls.map((b) => (b.seq === m.seq ? { ...b, commentary: m.text, commentaryHi: m.textHi } : b)) };
    case 'snapshot': return { ...s, match: m.match, heardAt: heard(m.match, s.heardAt), watching: m.watching ?? s.watching };
    case 'feed': return { ...s, heardAt: Date.now() - m.quietMs };
    case 'correction': {
      const fixed = new Map((m.balls as Ball[]).map((b) => [b.seq, b]));
      const innings = m.balls[0].innings;
      return { ...s, match: m.match, balls: s.balls.map((b) => fixed.get(b.seq) ?? b), summaries: s.summaries.filter((x) => x.innings < innings), heardAt: heard(m.match, s.heardAt) };
    }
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
    let revision = 0;
    let reload: ReturnType<typeof setTimeout> | undefined;
    const saved = `krikbuzz.match.${id}`;

    const connect = () => {
      if (closed) return;
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?matchId=${encodeURIComponent(id)}&since=${lastSeq}`);
      ws.onopen = () => { tries = 0; setConnection('live'); };
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'ball') lastSeq = Math.max(lastSeq, msg.seq);
        // A correction we did not see happened while we were away: read the balls again, at a random moment so fans do not all ask at once.
        const seen = msg.match?.revision ?? revision;
        const missedOne = msg.type === 'correction' ? seen !== revision + 1 : seen !== revision;
        revision = seen;
        dispatch({ type: 'socket', msg });
        if (missedOne && !reload) reload = setTimeout(() => { reload = undefined; load().catch(() => { revision = -1; }); }, Math.random() * 1500);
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

    const load = async () => {
      const { match, summaries } = await api<{ match: MatchView; summaries: InningsSummary[] }>(`/matches/${id}`);
      const { balls } = await api<{ balls: Ball[] }>(`/matches/${id}/balls?since=${Math.max(0, match.roundStartSeq - 1)}`);
      if (closed) return;
      // A new round can start between the two requests.
      const current = balls.filter((b) => b.round === (balls.at(-1)?.round ?? 0));
      lastSeq = Math.max(lastSeq, balls.at(-1)?.seq ?? match.lastSeq);
      revision = match.revision;
      dispatch({ type: 'load', match, balls: current, summaries });
    };

    (async () => {
      setError(null);
      try {
        await load();
        if (closed) return;
        connect();
        api<{ messages: ChatMessage[] }>(`/matches/${id}/chat`).then((r) => dispatch({ type: 'chat', messages: r.messages }), () => {});
        api<{ leaderboard: LeaderRow[] }>(`/matches/${id}/leaderboard`).then((r) => dispatch({ type: 'leaders', leaders: r.leaderboard }), () => {});
      } catch (e) {
        if (closed) return;
        const copy = JSON.parse(localStorage.getItem(saved) ?? 'null') as MatchData | null;
        if (copy?.match && (e as ApiError).status !== 404) {
          dispatch({ type: 'load', match: copy.match, balls: copy.balls, summaries: copy.summaries });
          lastSeq = copy.balls.at(-1)?.seq ?? 0;
          revision = copy.match.revision ?? 0;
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
      clearTimeout(reload);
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
