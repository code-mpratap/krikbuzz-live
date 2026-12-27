import { createServer } from 'node:http';
import { buildLibrary, commentOn } from './ai/commentary.ts';
import { summarise } from './ai/summary.ts';
import { createApp } from './app.ts';
import { seedAdmin } from './auth.ts';
import { config } from './config.ts';
import { initDb, pool } from './db.ts';
import { startHub } from './hub.ts';
import { initPush, notifyWicket } from './push.ts';
import { prune, resumeMatches, seedMatches, setHooks, stopMatches } from './matches.ts';

const logError = (what: string) => (e: Error) => console.error(`${what}:`, e.message);

await initDb();
await seedAdmin();
await seedMatches();
await initPush();

const server = createServer(createApp());
const closeHub = startHub(server);
setHooks({
  onBall: (ball) => {
    commentOn(ball);
    notifyWicket(ball).catch(logError('push'));
  },
  onInningsEnd: (id, round, innings) => { summarise(id, round, innings).catch(logError('summary')); },
});
server.listen(config.port, () => console.log(`Krikbuzz Live on http://localhost:${config.port}`));

await resumeMatches();
buildLibrary().catch(logError('commentary library'));
prune().catch(logError('prune'));
setInterval(() => prune().catch(logError('prune')), 3_600_000).unref();

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    stopMatches();
    closeHub();
    server.close(() => pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
