/**
 * Soak test with k6: the same crowd as fans.js for a long time, while watching that the server's memory does not keep growing.
 *   k6 run -e HOLD=600 -e FANS=500 -e METRICS_TOKEN=... loadtest/soak.js
 * HOLD is in seconds and counts twice: before and after everyone reconnects.
 * To fit hours of balls into minutes, start the server with BALL_INTERVAL_MS=250.
 */
import http from 'k6/http';
import { sleep } from 'k6';
import { Trend } from 'k6/metrics';
import crowd, { active, options as fans, setup } from './fans.js';

const URL = (__ENV.URL || 'http://localhost:3000').replace(/\/$/, '');
const HOLD = Number(__ENV.HOLD || 0);
if (HOLD < 120) throw new Error('Set HOLD to at least 120 seconds. A short run says nothing about memory.');
const growth = new Trend('memory_growth_percent');
const heap = new Trend('memory_used_mb');

export { active, setup };
export default crowd;
export const options = {
  ...fans,
  scenarios: { ...fans.scenarios, memory: { ...fans.scenarios.active, exec: 'memory', vus: 1 } },
  thresholds: { ...fans.thresholds, memory_growth_percent: ['max<25'] },
};

/** Memory goes up and down as it is cleaned, so compare the lowest point early on with the lowest point near the end. */
export function memory({ start }) {
  const read = () => {
    const res = http.get(`${URL}/metrics`, { headers: { Authorization: `Bearer ${__ENV.METRICS_TOKEN || ''}` } });
    const used = /^nodejs_heap_size_used_bytes (\S+)/m.exec(res.body);
    if (!used) throw new Error(`/metrics answered ${res.status}. Is METRICS_TOKEN right?`);
    return Number(used[1]) / 1e6;
  };
  const from = start + 15000 + HOLD * 200; // Skip the warm-up: everyone joining, and the first fifth.
  const until = start + 15000 + HOLD * 2000;
  const early = [], late = [];
  while (Date.now() < until) {
    const now = Date.now();
    const mb = read();
    heap.add(mb);
    if (now >= from && now < from + HOLD * 500) early.push(mb);
    if (now >= until - HOLD * 500) late.push(mb);
    sleep(3);
  }
  const [a, b] = [Math.min(...early), Math.min(...late)];
  console.log(`lowest memory early on ${a.toFixed(1)} MB, near the end ${b.toFixed(1)} MB`);
  growth.add(Math.max(0, (b / a - 1) * 100));
}
