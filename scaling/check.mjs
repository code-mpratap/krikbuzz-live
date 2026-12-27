// Proves the setup works while it runs: node scaling/check.mjs
// 60 fans join through the load balancer, a third server is added, then one server is killed. Nobody may miss a ball.
import { execFileSync } from 'node:child_process';
import WebSocket from 'ws';

const compose = (...args) => execFileSync('docker', ['compose', '-f', 'scaling/docker-compose.yml', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (line) => console.log(process.env.GITHUB_ACTIONS ? `::notice title=Load balancer::${line}` : line);
const fail = (line) => { console.log(process.env.GITHUB_ACTIONS ? `::error title=Load balancer::${line}` : `FAILED: ${line}`); process.exit(1); };

function join() {
  const fan = { seqs: [], server: '', drops: 0 };
  const connect = () => {
    const last = fan.seqs.at(-1);
    fan.ws = new WebSocket(`ws://127.0.0.1:8080/ws?matchId=demo${last ? `&since=${last}` : ''}`);
    fan.ws.on('upgrade', (res) => { fan.server = String(res.headers['x-served-by']).split(', ').at(-1); });
    fan.ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.type === 'ball') fan.seqs.push(m.seq); });
    fan.ws.on('error', () => {});
    fan.ws.on('close', () => { fan.drops++; setTimeout(connect, 300 + Math.random() * 700); });
  };
  connect();
  return fan;
}
const spread = (fans) => fans.reduce((n, f) => ({ ...n, [f.server]: (n[f.server] ?? 0) + 1 }), {});
const check = (fans, when) => {
  const newest = Math.max(...fans.map((f) => f.seqs.at(-1) ?? 0));
  for (const f of fans) {
    if (f.seqs.length < 2) fail(`${when}: a fan got ${f.seqs.length} balls`);
    if (f.seqs.some((s, i) => i && s !== f.seqs[i - 1] + 1)) fail(`${when}: a fan missed or repeated a ball: ${f.seqs}`);
    if (newest - f.seqs.at(-1) > 1) fail(`${when}: a fan is behind, at ball ${f.seqs.at(-1)} of ${newest}`);
  }
};

const fans = Array.from({ length: 60 }, join);
await wait(12_000);
check(fans, 'two servers');
if (Object.keys(spread(fans)).length !== 2) fail(`expected two servers, got ${JSON.stringify(spread(fans))}`);
say(`60 fans over 2 servers: ${Object.values(spread(fans)).join(' + ')}`);

compose('up', '-d', '--no-build', '--no-recreate', '--wait', '--scale', 'app=3');
await wait(8_000);
const late = Array.from({ length: 30 }, join);
await wait(8_000);
check([...fans, ...late], 'three servers');
const added = Object.keys(spread(late)).find((s) => !(s in spread(fans)));
if (!added) fail(`the third server got no fans: ${JSON.stringify(spread(late))}`);
if (fans.some((f) => f.drops)) fail('adding a server disconnected someone');
say(`Third server added while the match ran: it took ${spread(late)[added]} of the 30 new fans, and nobody was disconnected`);

const all = [...fans, ...late];
const victim = fans[0].server;
const id = compose('ps', '-q', 'app').trim().split('\n').find((c) =>
  victim.startsWith(`${execFileSync('docker', ['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', c], { encoding: 'utf8' }).trim()}:`));
if (!id) fail(`no container has the address ${victim}`);
const onIt = all.filter((f) => f.server === victim).length;
execFileSync('docker', ['kill', id]);
await wait(15_000);
check(all, 'one server killed');
if (all.filter((f) => f.drops).length !== onIt || all.some((f) => f.server === victim)) fail('fans of the killed server did not all move');
say(`One server killed: its ${onIt} fans moved to the others and got every ball in order`);
process.exit(0);
