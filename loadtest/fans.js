/**
 * Load test with k6 (https://k6.io).
 *   k6 run loadtest/fans.js
 *   k6 run -e URL=https://your-app -e FANS=500 loadtest/fans.js
 *
 * Fans join gradually and stay connected. Halfway through, all of them drop at once and return with their last seq,
 * the way a crowd does when a network comes back. Like the real client, each waits a random moment and tries again if refused.
 * Meanwhile a few signed-in fans log in, predict and chat. The run fails if any threshold below is missed.
 *
 * k6 discards messages that arrive before it marks a connection open, so a rare skip right after a reconnect can be k6's own.
 * Above about 8,000 fans from one machine, add --local-ips with several addresses, or it runs out of ports.
 */
import http from 'k6/http';
import { sleep } from 'k6';
import exec from 'k6/execution';
import { Counter, Rate, Trend } from 'k6/metrics';
import { setTimeout } from 'k6/timers';
import { WebSocket } from 'k6/websockets';

const URL = (__ENV.URL || 'http://localhost:3000').replace(/\/$/, '');
const MATCH = __ENV.MATCH || 'demo';
const FANS = Number(__ENV.FANS || 50);
const RAMP = Number(__ENV.RAMP || 15) * 1000;
const HOLD = Number(__ENV.HOLD || 30) * 1000;
const AWAY = 6000; // How long everyone is offline: at least two balls are missed.
const END = RAMP + HOLD * 2 + AWAY;
const PER_VU = 100; // Fans that share one k6 worker, to save memory.
const VUS = Math.ceil(FANS / PER_VU);

const delay = new Trend('ball_delay', true);
const gap = new Trend('gap_between_balls', true);
const missed = new Counter('balls_missed');
const connected = new Rate('connected');
const dropped = new Counter('dropped_by_server');
const upToDate = new Rate('up_to_date'); // Has the latest ball when leaving. Catches fans whose balls are stuck on the way.
const resumed = new Rate('resumed_without_gap');
const refused = new Counter('reconnects_refused'); // Not a failure by itself: the fan tries again.
const backAfter = new Trend('time_to_reconnect', true);
const actionOk = new Rate('actions_ok');
const actionTime = new Trend('action_time', true);

const maxDuration = `${END / 1000 + 60}s`;
export const options = {
  scenarios: {
    fans: { executor: 'per-vu-iterations', vus: VUS, iterations: 1, maxDuration, gracefulStop: '5s' },
    active: { executor: 'per-vu-iterations', exec: 'active', vus: 5, iterations: 1, maxDuration, gracefulStop: '5s' },
  },
  thresholds: {
    ball_delay: ['p(99)<1000', 'max<1000'],
    gap_between_balls: ['max<=3000'],
    balls_missed: ['count==0'],
    connected: ['rate>0.99'],
    dropped_by_server: ['count==0'],
    up_to_date: ['rate==1'],
    resumed_without_gap: ['rate==1'],
    actions_ok: ['rate==1'],
    action_time: ['p(95)<1000'],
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

export default function (shared) {
  const worker = exec.scenario.iterationInTest;
  for (let i = worker; i < FANS; i += VUS) fan(i, shared);
}

function fan(index, { clockGap, start }) {
  const at = (ms, fn) => setTimeout(fn, Math.max(0, start + ms - Date.now()));
  let last = 0;
  let lastTs = 0;
  let joined = false;
  let back = false;

  const join = (since, leaveAt, tries = 0) => {
    const ws = new WebSocket(`${URL.replace(/^http/, 'ws')}/ws?matchId=${MATCH}${since ? `&since=${since}` : ''}`);
    let live = false;
    let opened = false;
    let leaving = false;
    let first = since > 0;
    ws.onopen = () => {
      opened = true;
      if (since) backAfter.add(Date.now() - (start + RAMP + HOLD + AWAY));
      else joined = true;
    };
    ws.onclose = () => { if (opened && !leaving) dropped.add(1); };
    ws.onerror = () => {
      if (opened || !since) return;
      refused.add(1);
      retry(leaveAt, tries + 1);
    };
    ws.onmessage = ({ data }) => {
      if (leaving) return;
      const m = JSON.parse(data);
      if (m.type === 'snapshot') live = true; // Sent once the replay is over. Replayed balls are old, so they are not timed.
      if (m.type !== 'ball') return;
      if (first) { resumed.add(m.seq === since + 1); first = false; back = true; }
      if (last && m.seq !== last + 1) {
        missed.add(Math.max(1, m.seq - last - 1));
        console.warn(`fan ${index}: got ball ${m.seq} after ${last} (joined with since=${since}, try ${tries}, ${live ? 'live' : 'replay'}, ${Date.now() - start} ms)`);
      }
      if (index === 0 && lastTs) gap.add(m.ts - lastTs);
      last = m.seq;
      lastTs = m.ts;
      if (live) delay.add(Date.now() + clockGap - m.ts);
    };
    at(leaveAt, () => {
      leaving = true;
      // A ball is due every 3 seconds and may take 1 to arrive.
      if (opened) upToDate.add(Date.now() + clockGap - lastTs < 4000);
      ws.close();
    });
  };

  // The same back-off as web/src/useMatch.ts.
  const retry = (leaveAt, tries) => setTimeout(() => {
    if (Date.now() < start + leaveAt) join(last, leaveAt, tries);
  }, Math.random() * Math.min(10000, 500 * 2 ** tries) + 200);

  at((RAMP * index) / FANS, () => join(0, RAMP + HOLD));
  at(RAMP + HOLD, () => connected.add(joined));
  at(RAMP + HOLD + AWAY, () => retry(END, 0));
  at(END, () => {
    if (back) return;
    resumed.add(false);
    console.warn(`fan ${index}: no ball after reconnecting, last was ${last}`);
  });
}

/** Signs up, then logs in, predicts and chats until the end. Together these fans send about one message a second. */
export function active({ start }) {
  const call = (method, path, body, token, allowed) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = http.request(method, `${URL}/api${path}`, body ? JSON.stringify(body) : null, { headers });
    const ok = allowed.includes(res.status);
    if (!ok) console.warn(`${method} ${path}: ${res.status} ${String(res.body).slice(0, 120)}`);
    actionOk.add(ok);
    actionTime.add(res.timings.duration);
    return ok ? res.json() : {};
  };
  const login = { email: `load-${Date.now()}-${__VU}@example.com`, password: `load-${Math.random()}` };
  call('POST', '/auth/signup', { ...login, name: `Load ${__VU}` }, null, [200, 201]);
  const { token } = call('POST', '/auth/login', login, null, [200]);
  // Never idle for 5 seconds: Node closes an idle connection then, which would look like a failure.
  for (let n = 1; Date.now() < start + END - 6000; n++) {
    call('POST', `/matches/${MATCH}/chat`, { text: `Good over, number ${n}` }, token, [201]);
    sleep(2.5);
    if (n % 2) {
      const { match } = call('GET', `/matches/${MATCH}`, null, null, [200]);
      // 409: this over already has a prediction, or it started a moment ago.
      if (match && match.nextOver) call('POST', `/matches/${MATCH}/predictions`, { ...match.nextOver, bucket: '6-10' }, token, [201, 409]);
    } else call('GET', `/matches/${MATCH}/leaderboard`, null, null, [200]);
    sleep(2.5);
  }
}
