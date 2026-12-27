import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { SHOTS, ZONES } from '../shared/engine.ts';
import { BUCKETS } from '../shared/types.ts';
import { askMatch } from './ai/ask.ts';
import { latestSummaries } from './ai/summary.ts';
import { login, requireAdmin, requireAuth, signup } from './auth.ts';
import { postChat, recentChat } from './chat.ts';
import { config } from './config.ts';
import { adminOverview, fanDashboard } from './dashboard.ts';
import { HttpError } from './errors.ts';
import { log } from './log.ts';
import { receive } from './feed.ts';
import { ballsSince, createMatch, getMatchRow, listMatches, pause, simulate, toView } from './matches.ts';
import { leaderboard, myPredictions, predict } from './predictions.ts';
import { apiTime, metricsAuth, metricsPage, sameSecret } from './metrics.ts';
import { readResources } from './resources.ts';
import { recentResults } from './results.ts';
import { pushKey, subscribeToWickets, unsubscribeFromWickets } from './push.ts';
import { rateLimit } from './ratelimit.ts';

const parse = <T>(schema: z.ZodType<T>, input: unknown): T => {
  const r = schema.safeParse(input ?? {});
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  throw new HttpError(400, 'INVALID_INPUT', `${issue.path.join('.') || 'body'}: ${issue.message}`);
};
const email = z.string().trim().toLowerCase().max(190).pipe(z.email('Enter a valid email address.'));
const Signup = z.object({ email, password: z.string().min(8, 'Use at least 8 characters.').max(200), name: z.string().trim().min(1, 'Enter your name.').max(60) });
const Login = z.object({ email, password: z.string().min(1, 'Enter your password.').max(200) });
const Prediction = z.object({ innings: z.number().int().min(1).max(2), over: z.number().int().min(1).max(50), bucket: z.enum(BUCKETS as ['0-5', '6-10', '11+']) });
const Chat = z.object({ text: z.string().trim().min(1, 'Write a message.').max(280, 'Keep it under 280 characters.') });
const Ask = z.object({ question: z.string().trim().min(1, 'Ask a question.').max(300, 'Keep it under 300 characters.') });
// Names end up in commentary, so only letters and ordinary name punctuation are allowed.
const personName = z.string().trim().min(2, 'Every name needs at least 2 letters.').max(40, 'Keep names under 40 characters.').regex(/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u, 'Names can only have letters, spaces, dots, hyphens and apostrophes.');
const unique = (xs: string[]) => new Set(xs.map((x) => x.toLowerCase())).size === xs.length;
const NewMatch = z.object({
  teams: z.array(z.object({
    name: personName,
    short: z.string().trim().toUpperCase().regex(/^[A-Z]{2,4}$/, 'Use 2 to 4 letters.'),
    players: z.array(personName).length(11, 'Pick exactly 11 players.'),
  })).length(2, 'A match needs two teams.')
    .refine((t) => unique(t.map((x) => x.name)) && unique(t.map((x) => x.short)), 'The two teams need different names and short names.')
    .refine((t) => unique(t.flatMap((x) => x.players)), 'A player can only be picked once.'),
  venue: z.string().trim().min(2, 'Enter a venue.').max(120),
  oversLimit: z.number().int().min(1).max(20).default(20),
  start: z.boolean().default(false),
  /** true: balls come from a scorer or a data feed instead of the simulator. */
  feed: z.boolean().default(false),
});
const eventId = z.string().min(1).max(80);
const FeedBall = z.object({
  innings: z.number().int().min(1).max(2).optional(), over: z.number().int().min(1).max(20).optional(), ball: z.number().int().min(1).max(6).optional(),
  batter: personName, nonStriker: personName, bowler: personName,
  batRuns: z.number().int().min(0).max(6).default(0),
  extraType: z.enum(['wide', 'noball', 'bye', 'legbye']).nullable().default(null), extras: z.number().int().min(0).max(7).default(0),
  wicket: z.object({ kind: z.enum(['bowled', 'caught', 'lbw', 'stumped', 'run out']), playerOut: personName, fielder: personName.nullable().default(null) }).nullable().default(null),
  nextBatter: personName.nullable().default(null),
  shot: z.enum([...new Set(Object.values(SHOTS).flat())] as [string, ...string[]]).nullable().default(null),
  zone: z.enum(ZONES as [string, ...string[]]).nullable().default(null),
  text: z.string().trim().min(1).max(300).nullable().default(null), textHi: z.string().trim().min(1).max(400).nullable().default(null),
});
export type FeedBallInput = z.infer<typeof FeedBall>;
const Feed = z.discriminatedUnion('type', [
  FeedBall.extend({ type: z.literal('ball'), id: eventId }),
  FeedBall.extend({ type: z.literal('correction'), id: eventId, replaces: eventId.optional(), seq: z.number().int().min(1).optional() })
    .refine((c) => (c.replaces === undefined) !== (c.seq === undefined), 'Say which ball to correct, with either replaces or seq.'),
  z.object({ type: z.literal('heartbeat') }),
]);
export type FeedMessage = z.infer<typeof Feed>;
const Subscription = z.object({ endpoint: z.string().max(1000), keys: z.object({ p256dh: z.string().regex(/^[\w-]{80,100}=*$/), auth: z.string().regex(/^[\w-]{16,40}=*$/) }) });
const Endpoint = z.object({ endpoint: z.string().max(1000) });
const Since = z.coerce.number().int().min(0).max(4_000_000_000).default(0);

const SLOW_MS = 1000;

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    // One id ties a failed request on a fan's screen to its log line.
    const requestId = randomUUID();
    const started = Date.now();
    res.locals.requestId = requestId;
    res.on('finish', () => {
      const ms = Date.now() - started;
      // The route's pattern, not the address, so every match shares one line. A request refused before its route counts as "other".
      if (req.originalUrl.startsWith('/api/')) apiTime.observe({ method: req.method, route: req.route ? `/api${req.route.path}` : 'other', status: res.statusCode }, ms / 1000);
      if (ms > SLOW_MS) log.warn('slow request', `${req.method} ${req.baseUrl}${req.path} took ${ms} ms`, { requestId, status: res.statusCode, ms });
    });
    res.set({
      'X-Request-Id': requestId, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws: wss:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'",
    });
    next();
  });
  app.use(express.json({ limit: '10kb' }));

  const api = express.Router();
  const id = (req: Request) => String(req.params.id);

  api.get('/health', (_req, res) => { res.set('X-Server-Time', String(Date.now())).json({ status: 'ok' }); });
  api.post('/auth/signup', async (req, res) => {
    const b = parse(Signup, req.body);
    res.status(201).json(await signup(b.email, b.password, b.name));
  });
  api.post('/auth/login', async (req, res) => {
    const b = parse(Login, req.body);
    res.json(await login(b.email, b.password, req.ip ?? ''));
  });
  api.get('/auth/me', requireAuth, (req, res) => { res.json({ user: req.user }); });

  api.get('/me/dashboard', requireAuth, async (req, res) => { res.json(await fanDashboard(req.user!.id)); });
  // Everything under /admin needs the admin role, including routes added later.
  api.use('/admin', requireAuth, requireAdmin);
  api.get('/admin/overview', async (_req, res) => { res.json(await adminOverview()); });

  // A data company sends the feed token. A person scoring by hand is a logged-in admin.
  const feedAuth = async (req: Request, res: Response, next: NextFunction) => {
    if (config.feedToken && sameSecret(req, config.feedToken)) return next();
    await requireAuth(req, res, () => {});
    requireAdmin(req, res, next);
  };

  api.get('/matches', async (_req, res) => { res.json({ matches: await listMatches() }); });
  api.get('/results', async (_req, res) => { res.json({ results: await recentResults() }); });
  // The feed token can open a match too, but only one that it will report itself.
  api.post('/matches', (req, res, next) => (req.body?.feed === true ? feedAuth(req, res, next) : requireAuth(req, res, () => requireAdmin(req, res, next))), async (req, res) => { res.status(201).json({ match: await createMatch(parse(NewMatch, req.body)) }); });
  api.get('/matches/:id', async (req, res) => {
    res.json({ match: toView(await getMatchRow(id(req))), summaries: await latestSummaries(id(req)) });
  });
  api.get('/matches/:id/balls', async (req, res) => {
    await getMatchRow(id(req));
    res.json({ balls: await ballsSince(id(req), parse(Since, req.query.since === undefined ? 0 : req.query.since)) });
  });
  api.post('/matches/:id/simulate', requireAuth, requireAdmin, async (req, res) => { res.json(await simulate(id(req))); });
  api.post('/matches/:id/pause', requireAuth, requireAdmin, async (req, res) => { res.json(await pause(id(req))); });

  api.post('/matches/:id/predictions', requireAuth, async (req, res) => {
    const b = parse(Prediction, req.body);
    res.status(201).json({ prediction: await predict(id(req), req.user!.id, b.innings, b.over, b.bucket) });
  });
  api.get('/matches/:id/predictions/me', requireAuth, async (req, res) => { res.json({ predictions: await myPredictions(id(req), req.user!.id) }); });
  api.get('/matches/:id/leaderboard', async (req, res) => {
    await getMatchRow(id(req));
    res.json({ leaderboard: await leaderboard(id(req)) });
  });

  api.get('/matches/:id/chat', async (req, res) => {
    await getMatchRow(id(req));
    res.json({ messages: await recentChat(id(req)) });
  });
  api.post('/matches/:id/chat', requireAuth, async (req, res) => {
    const b = parse(Chat, req.body);
    await getMatchRow(id(req));
    res.status(201).json({ message: await postChat(id(req), req.user!, b.text) });
  });
  api.post('/matches/:id/ask', requireAuth, async (req, res) => {
    const b = parse(Ask, req.body);
    if (await rateLimit(`ask:${req.user!.id}`, 15, 60_000)) throw new HttpError(429, 'RATE_LIMITED', 'That is a lot of questions. Try again in a minute.');
    res.json(await askMatch(id(req), b.question));
  });
  api.post('/matches/:id/feed', feedAuth, async (req, res) => { res.json(await receive(id(req), parse(Feed, req.body))); });

  api.get('/push/key', (_req, res) => { res.json({ key: pushKey() }); });
  api.post('/matches/:id/alerts', requireAuth, async (req, res) => {
    const s = parse(Subscription, req.body);
    await getMatchRow(id(req));
    await subscribeToWickets(id(req), req.user!.id, s);
    res.status(201).json({ alerts: true });
  });
  api.delete('/matches/:id/alerts', requireAuth, async (req, res) => {
    await unsubscribeFromWickets(id(req), parse(Endpoint, req.body).endpoint);
    res.json({ alerts: false });
  });
  api.use(() => { throw new HttpError(404, 'NOT_FOUND', 'No such API route.'); });
  app.use('/api', api);
  app.get('/metrics', metricsAuth, readResources, metricsPage);

  const web = path.resolve('dist/web');
  if (existsSync(web)) {
    app.use('/assets', express.static(path.join(web, 'assets'), { immutable: true, maxAge: '1y' }));
    app.use(express.static(web, { setHeaders: (res) => { res.set('Cache-Control', 'no-cache'); } }));
    app.get('/{*path}', (_req, res) => { res.sendFile(path.join(web, 'index.html')); });
  }

  app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      if (err.extra.retryAfter) res.set('Retry-After', String(err.extra.retryAfter));
      res.status(err.status).json({ error: err.message, code: err.code, ...err.extra });
    } else if (err?.status >= 400 && err.status < 500) {
      res.status(err.status).json({ error: 'The request could not be read.', code: 'BAD_REQUEST' });
    } else {
      const { requestId } = res.locals;
      log.error('request', err, { requestId, request: `${req.method} ${req.path}` });
      res.status(500).json({ error: 'Something went wrong on our side. Try again.', code: 'INTERNAL', requestId });
    }
  });
  return app;
}
