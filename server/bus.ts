import { EventEmitter } from 'node:events';
import { Redis } from 'ioredis';
import { config } from './config.ts';
import { log } from './log.ts';

export interface BusEvent { matchId: string; msg: { type: string; [k: string]: unknown } }

const local = new EventEmitter();
const CHANNEL = 'krikbuzz:events';
export const redis = config.redisUrl ? new Redis(config.redisUrl) : null;
const subscriber = config.redisUrl ? new Redis(config.redisUrl) : null;
redis?.on('error', (e) => log.error('redis', e));
subscriber?.on('error', (e) => log.error('redis', e));

if (subscriber) {
  // ioredis re-subscribes by itself after a reconnect.
  subscriber.subscribe(CHANNEL).catch((e) => log.error('redis', e));
  subscriber.on('message', (_c, raw) => local.emit('event', JSON.parse(raw)));
}

/** With Redis every instance (this one included) hears the event through the channel. */
export function publish(matchId: string, msg: BusEvent['msg']) {
  const event: BusEvent = { matchId, msg };
  if (redis) redis.publish(CHANNEL, JSON.stringify(event)).catch((e) => log.error('redis', e));
  else local.emit('event', event);
}
export const subscribe = (fn: (e: BusEvent) => void) => local.on('event', fn);
