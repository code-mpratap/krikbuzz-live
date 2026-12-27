import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { collectDefaultMetrics, Gauge, Histogram, register } from 'prom-client';
import { config } from './config.ts';
import { HttpError } from './errors.ts';

// CPU, memory and event loop delay of this process.
collectDefaultMetrics();

export const connectedFans = new Gauge({
  name: 'krikbuzz_connected_fans', help: 'Fans connected to this instance, by match.', labelNames: ['match'],
});
const ballGap = new Histogram({
  name: 'krikbuzz_ball_gap_seconds', help: 'Time between one ball and the next. The limit is 3 seconds.', buckets: [1, 2, 2.6, 2.8, 3, 4, 6, 10, 30],
});

/** A longer gap means the match was paused or the server was off, not that it was slow. */
const PAUSED_MS = 30_000;
export function recordBallGap(ms: number) {
  if (ms > 0 && ms <= PAUSED_MS) ballGap.observe(ms / 1000);
}

const digest = (s: string) => createHash('sha256').update(s).digest();

/** Compares the request's bearer token with ours without giving away, by timing, how much of it was right. */
export const sameSecret = (req: Request, secret: string) =>
  timingSafeEqual(digest(req.get('authorization') ?? ''), digest(`Bearer ${secret}`));

/** Numbers for Prometheus. They are not public: in production a token is needed, and without one set the page does not exist. */
export async function metricsPage(req: Request, res: Response) {
  if (!config.metricsToken && config.production) throw new HttpError(404, 'NOT_FOUND', 'Not found.');
  if (config.metricsToken && !sameSecret(req, config.metricsToken)) {
    throw new HttpError(401, 'UNAUTHORIZED', 'A metrics token is needed.');
  }
  res.set({ 'Content-Type': register.contentType, 'Cache-Control': 'no-store' }).send(await register.metrics());
}
