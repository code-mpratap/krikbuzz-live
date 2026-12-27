/**
 * Load test with k6 (https://k6.io).
 *   k6 run loadtest/fans.js
 *   k6 run -e URL=https://your-app -e FANS=500 loadtest/fans.js
 *
 * Fans join gradually and stay connected. Halfway through, all of them drop at once and return with their last seq,
 * the way a crowd does when a network comes back. Like the real client, each waits a random moment and tries again if refused. The run fails if any threshold below is missed.
 */
import http from 'k6/http';
import { Counter, Rate, Trend } from 'k6/metrics';
import { setTimeout } from 'k6/timers';
import { WebSocket } from 'k6/websockets';

const URL = (__ENV.URL || 'http://localhost:3000').replace(/\/$/, '');
const MATCH = __ENV.MATCH || 'demo';
const FANS = Number(__ENV.FANS || 50);
const RAMP = Number(__ENV.RAMP || 15) * 1000;
const HOLD = Number(__ENV.HOLD || 30) * 1000;
const AWAY = 6000; // How long everyone is offline: at least two balls are missed.

const delay = new Trend('ball_delay', true);
const missed = new Counter('balls_missed');
const connected = new Rate('connected');
const resumed = new Rate('resumed_without_gap');
const refused = new Counter('reconnects_refused'); // Not a failure by itself: the fan tries again.
const backAfter = new Trend('time_to_reconnect', true);

export const options = {
  scenarios: { fans: { executor: 'per-vu-iterations', vus: FANS, iterations: 1, maxDuration: `${(RAMP + HOLD * 2 + AWAY) / 1000 + 60}s`, gracefulStop: '5s' } },
  thresholds: {
    ball_delay: ['p(99)<1000'],
    balls_missed: ['count==0'],
    connected: ['rate>0.99'],
    resumed_without_gap: ['rate==1'],
  },
  summaryTrendStats: ['min', 'med', 'p(95)', 'p(99)', 'max'],
};

/** The server's clock and ours differ, so work out the gap from the quickest of several round trips. */
export function setup() {
  let best = { trip: Infinity, clockGap: 0 };
  for (let i = 0; i < 10; i++) {
    const sent = Date.now();
    const res = http.get(`${URL}/api/health`);
    const trip = Date.now() - sent;
    const server = Number(res.headers['X-Server-Time']);
    if (!server) throw new Error(`${URL} did not answer /api/health with X-Server-Time`);
    if (trip < best.trip) best = { trip, clockGap: server - (sent + trip / 2) };
  }
  console.log(`round trip ${best.trip} ms, server clock ${Math.round(best.clockGap)} ms from ours`);
  return { clockGap: best.clockGap, start: Date.now() };
}

export default function ({ clockGap, start }) {
  const at = (ms, fn) => setTimeout(fn, Math.max(0, start + ms - Date.now()));
  let last = 0;

  let back = false;
  const join = (since, leaveAt, tries = 0) => {
    const ws = new WebSocket(`${URL.replace(/^http/, 'ws')}/ws?matchId=${MATCH}${since ? `&since=${since}` : ''}`);
    let live = false;
    let opened = false;
    let first = since > 0;
    ws.onopen = () => {
      opened = true;
      if (since) backAfter.add(Date.now() - (start + RAMP + HOLD + AWAY));
      else connected.add(true);
    };
    ws.onerror = () => {
      if (opened) return;
      if (!since) return connected.add(false);
      refused.add(1);
      retry(leaveAt, tries + 1);
    };
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.type === 'snapshot') live = true; // Sent once the replay is over. Replayed balls are old, so they are not timed.
      if (m.type !== 'ball') return;
      if (first) { resumed.add(m.seq === since + 1); first = false; back = true; }
      if (last && m.seq !== last + 1) missed.add(Math.max(1, m.seq - last - 1));
      last = m.seq;
      if (live) delay.add(Date.now() + clockGap - m.ts);
    };
    at(leaveAt, () => ws.close());
  };

  // The same back-off as web/src/useMatch.ts.
  const retry = (leaveAt, tries) => setTimeout(() => {
    if (Date.now() < start + leaveAt) join(last, leaveAt, tries);
  }, Math.random() * Math.min(10000, 500 * 2 ** tries) + 200);

  at((RAMP * (__VU - 1)) / FANS, () => join(0, RAMP + HOLD));
  const end = RAMP + HOLD * 2 + AWAY;
  at(RAMP + HOLD + AWAY, () => retry(end, 0));
  at(end, () => { if (!back) resumed.add(false); });
}
