import { randomUUID } from 'node:crypto';
import { redis } from './bus.ts';

const hits = new Map<string, number[]>();
setInterval(() => {
  const now = Date.now();
  for (const [k, t] of hits) if (now - t[t.length - 1] > 600_000) hits.delete(k);
}, 60_000).unref();

/** Sliding window. Returns 0 when allowed, otherwise the milliseconds to wait. */
export async function rateLimit(key: string, max: number, windowMs: number): Promise<number> {
  const now = Date.now();
  if (redis) {
    const k = `rl:${key}`;
    const id = randomUUID();
    const r = await redis.multi().zremrangebyscore(k, 0, now - windowMs).zadd(k, now, id).zrange(k, 0, 0, 'WITHSCORES').zcard(k).pexpire(k, windowMs).exec();
    const count = Number(r![3][1]);
    if (count <= max) return 0;
    await redis.zrem(k, id);
    return Math.max(1, Number((r![2][1] as string[])[1]) + windowMs - now);
  }
  const recent = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
  if (recent.length >= max) {
    hits.set(key, recent);
    return Math.max(1, recent[0] + windowMs - now);
  }
  recent.push(now);
  hits.set(key, recent);
  return 0;
}
