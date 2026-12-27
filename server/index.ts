import { createServer } from 'node:http';
import { buildLibrary, commentOn } from './ai/commentary.ts';
import { summarise } from './ai/summary.ts';
import { createApp } from './app.ts';
import { seedAdmin } from './auth.ts';
import { config } from './config.ts';
import { initDb, pool } from './db.ts';
import { startHub } from './hub.ts';
import { log, sendLogs } from './log.ts';
import { initPush, notifyWicket } from './push.ts';
import { watchTraffic } from './resources.ts';
import { prune, resumeMatches, seedMatches, setHooks, stopMatches } from './matches.ts';

const logError = (what: string) => (e: Error) => log.error(what, e);

// Something nobody planned for: write it down, then stop. The host starts a fresh copy, and the match continues from the database.
process.on('uncaughtException', async (e) => {
  log.error('crash', e);
  await sendLogs();
  process.exit(1);
});

await initDb();
await seedAdmin();
await seedMatches();
await initPush();

const server = createServer(createApp());
watchTraffic(server);
const closeHub = startHub(server);
setHooks({
  onBall: (ball) => {
    commentOn(ball);
    notifyWicket(ball).catch(logError('push'));
  },
  onCorrection: (ball, newWicket) => {
    commentOn(ball);
    if (newWicket) notifyWicket(ball).catch(logError('push'));
  },
  onInningsEnd: (id, round, innings) => { summarise(id, round, innings).catch(logError('summary')); },
});
// A long queue for new connections, so a crowd returning together waits a moment instead of being refused.
server.listen({ port: config.port, backlog: 4096 }, () => log.info('start', `Krikbuzz Live on http://localhost:${config.port}`));

await resumeMatches();
buildLibrary().catch(logError('commentary'));
prune().catch(logError('prune'));
setInterval(() => prune().catch(logError('prune')), 3_600_000).unref();

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    stopMatches();
    closeHub();
    void sendLogs();
    server.close(() => pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
