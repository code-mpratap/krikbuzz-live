// Proves an error in the app can be found in Grafana, while monitoring runs: LOKI_URL=http://127.0.0.1:3110 npx tsx monitoring/check.ts
import { log, sendLogs } from '../server/log.ts';

const mark = `check ${Date.now()}`;
log.error('check', new Error(`${mark}, reported by someone@example.com`));
const query = new URLSearchParams({ query: `{app="krikbuzz", level="error"} | json | message=~"${mark}.*"` });
for (let i = 0; i < 30; i++) {
  await sendLogs();
  // Through Grafana, so its connection to Loki is checked too.
  const res = await fetch(`http://127.0.0.1:3001/api/datasources/proxy/uid/loki/loki/api/v1/query_range?${query}`).catch(() => null);
  const text = res?.ok ? await res.text() : '';
  if (text.includes(mark)) {
    if (text.includes('someone@example.com')) throw new Error('an email address reached the logs');
    console.log('The error is in Grafana, without the email address.');
    process.exit(0);
  }
  await new Promise((r) => setTimeout(r, 2000));
}
console.error('The error did not arrive in Grafana.');
process.exit(1);
