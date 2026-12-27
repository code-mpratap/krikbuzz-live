import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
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

export const ballDelivery = new Histogram({
  name: 'krikbuzz_ball_delivery_seconds', help: "From a ball being bowled to it leaving this server for one fan. The fan's own internet is not included.", buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5],
});
export const apiTime = new Histogram({
  name: 'krikbuzz_api_seconds', help: 'Time to answer an API request.', labelNames: ['method', 'route', 'status'], buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
});
export const databaseTime = new Histogram({
  name: 'krikbuzz_database_seconds', help: 'Time the app waited for MySQL, including for a free connection.', labelNames: ['kind'], buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 5],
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
export function metricsAuth(req: Request, _res: Response, next: NextFunction) {
  if (!config.metricsToken && config.production) throw new HttpError(404, 'NOT_FOUND', 'Not found.');
  if (config.metricsToken && !sameSecret(req, config.metricsToken)) {
    throw new HttpError(401, 'UNAUTHORIZED', 'A metrics token is needed.');
  }
  next();
}
export async function metricsPage(_req: Request, res: Response) {
  res.set({ 'Content-Type': register.contentType, 'Cache-Control': 'no-store' }).send(await register.metrics());
}
