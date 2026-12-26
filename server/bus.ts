import { EventEmitter } from 'node:events';
import { Redis } from 'ioredis';
import { config } from './config.ts';

export interface BusEvent { matchId: string; msg: { type: string; [k: string]: unknown } }

const local = new EventEmitter();
const CHANNEL = 'krikbuzz:events';
export const redis = config.redisUrl ? new Redis(config.redisUrl) : null;
const subscriber = config.redisUrl ? new Redis(config.redisUrl) : null;
redis?.on('error', (e) => console.error('redis:', e.message));
subscriber?.on('error', (e) => console.error('redis subscriber:', e.message));

if (subscriber) {
  // ioredis re-subscribes by itself after a reconnect.
  subscriber.subscribe(CHANNEL).catch((e) => console.error('redis subscribe:', e.message));
  subscriber.on('message', (_c, raw) => local.emit('event', JSON.parse(raw)));
}

/** With Redis every instance (this one included) hears the event through the channel. */
export function publish(matchId: string, msg: BusEvent['msg']) {
  const event: BusEvent = { matchId, msg };
  if (redis) redis.publish(CHANNEL, JSON.stringify(event)).catch((e) => console.error('redis publish:', e.message));
  else local.emit('event', event);
}
export const subscribe = (fn: (e: BusEvent) => void) => local.on('event', fn);
