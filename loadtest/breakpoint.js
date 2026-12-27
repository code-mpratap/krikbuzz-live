/**
 * Breakpoint test with k6: fans keep joining until the app breaks a rule, then the run stops and says how many there were.
 *   k6 run loadtest/breakpoint.js
 *   k6 run -e MAX=8000 -e RAMP=300 loadtest/breakpoint.js
 *
 * Do not run this against a live app that people are using: it is meant to break it.
 * Nobody reconnects here. fans.js also drops everyone at once, which is harder, so its limit is lower.
 */
import http from 'k6/http';
import exec from 'k6/execution';
import { Trend } from 'k6/metrics';
import { setTimeout } from 'k6/timers';
import { WebSocket } from 'k6/websockets';

const URL = (__ENV.URL || 'http://localhost:3000').replace(/\/$/, '');
const MAX = Number(__ENV.MAX || 8000);
const RAMP = Number(__ENV.RAMP || 300) * 1000;
const VUS = Math.ceil(MAX / 100);
const delay = new Trend('ball_delay', true);
const gap = new Trend('gap_between_balls', true);

export const options = {
  scenarios: { fans: { executor: 'per-vu-iterations', vus: VUS, iterations: 1, maxDuration: `${RAMP / 1000 + 60}s`, gracefulStop: '5s' } },
  summaryTrendStats: ['med', 'p(99)', 'max'],
};

export function setup() {
  const sent = Date.now();
  const res = http.get(`${URL}/api/health`);
  return { start: Date.now(), clockGap: Number(res.headers['X-Server-Time']) - (sent + Date.now()) / 2 };
}

export default function ({ start, clockGap }) {
  const fansNow = () => Math.min(MAX, Math.round((MAX * (Date.now() - start)) / RAMP));
  const broke = (why) => exec.test.abort(`BROKE at about ${fansNow()} fans: ${why}`);
  for (let i = exec.scenario.iterationInTest; i < MAX; i += VUS) {
    setTimeout(() => {
      const ws = new WebSocket(`${URL.replace(/^http/, 'ws')}/ws?matchId=demo`);
      let last = 0;
      let done = false;
      ws.onerror = () => { if (!done) broke('a connection failed'); };
      ws.onmessage = ({ data }) => {
        const m = JSON.parse(data);
        if (m.type !== 'ball' || done) return;
        const late = Date.now() + clockGap - m.ts;
        delay.add(late);
        if (late > 1000) broke(`a ball took ${Math.round(late)} ms to arrive`);
        if (i === 0 && last) {
          gap.add(m.ts - last);
          if (m.ts - last > 3000) broke(`${m.ts - last} ms between two balls`);
        }
        last = m.ts;
      };
      setTimeout(() => { done = true; ws.close(); }, Math.max(0, start + RAMP + 10000 - Date.now()));
    }, Math.max(0, start + (RAMP * i) / MAX - Date.now()));
  }
}
