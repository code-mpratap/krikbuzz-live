import { randomBytes } from 'node:crypto';

const env = process.env;
const production = env.NODE_ENV === 'production';
if (production && !env.JWT_SECRET) throw new Error('JWT_SECRET must be set in production');

export const config = {
  port: Number(env.PORT ?? 3000),
  production,
  databaseUrl: env.DATABASE_URL ?? env.MYSQL_URL ?? 'mysql://root@127.0.0.1:3306/krikbuzz',
  redisUrl: env.REDIS_URL || null,
  jwtSecret: env.JWT_SECRET || randomBytes(32).toString('hex'),
  adminEmail: env.ADMIN_EMAIL?.trim().toLowerCase() || null,
  adminPassword: env.ADMIN_PASSWORD || null,
  feedToken: env.FEED_TOKEN || null,
  lokiUrl: env.LOKI_URL?.replace(/\/$/, '') || null,
  metricsToken: env.METRICS_TOKEN || null,
  ballIntervalMs: Math.max(200, Number(env.BALL_INTERVAL_MS ?? 2500)),
  ballRetentionHours: Number(env.BALL_RETENTION_HOURS ?? 6),
};
