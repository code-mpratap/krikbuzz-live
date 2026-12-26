/** npm run loadtest -- https://your-app 50 30     (url, clients, seconds) */
import { WebSocket } from 'ws';

const [url = 'http://localhost:3000', clients = '50', seconds = '30'] = process.argv.slice(2);
const wsUrl = `${url.replace(/^http/, 'ws').replace(/\/$/, '')}/ws?matchId=demo`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const seen: number[][] = [];
const arrivals = new Map<number, number[]>();
let failed = 0;

const sockets = Array.from({ length: Number(clients) }, (_, i) => {
  seen[i] = [];
  const ws = new WebSocket(wsUrl);
  ws.on('error', () => { failed++; });
  ws.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.type !== 'ball') return;
    seen[i].push(m.seq);
    arrivals.set(m.seq, [...(arrivals.get(m.seq) ?? []), Date.now()]);
  });
  return ws;
});
await wait(Number(seconds) * 1000);
sockets.forEach((s) => s.close());

const spread = [...arrivals.values()].filter((a) => a.length > 1).map((a) => Math.max(...a) - Math.min(...a)).sort((a, b) => a - b);
const gaps = seen.filter((s) => s.some((x, i) => i > 0 && x !== s[i - 1] + 1)).length;
console.log({ clients: Number(clients), failed, balls: arrivals.size, clientsWithGaps: gaps, slowestClientBehindFastestMs: { median: spread[spread.length >> 1], max: spread.at(-1) } });
process.exit(failed || gaps || !arrivals.size ? 1 : 0);
