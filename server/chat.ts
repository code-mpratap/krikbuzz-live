import type { ChatMessage, User } from '../shared/types.ts';
import { isAbusive } from './ai/moderation.ts';
import { publish } from './bus.ts';
import { rows, run } from './db.ts';
import { HttpError } from './errors.ts';
import { rateLimit } from './ratelimit.ts';

export async function postChat(matchId: string, user: User, text: string): Promise<ChatMessage> {
  // Rate limit first: a flood must not be able to use up the moderation quota.
  const wait = await rateLimit(`chat:${matchId}:${user.id}`, 5, 10_000);
  if (wait) {
    const seconds = Math.ceil(wait / 1000);
    throw new HttpError(429, 'RATE_LIMITED', `You can send 5 messages in 10 seconds. Try again in ${seconds}s.`, { retryAfter: seconds });
  }
  if (await isAbusive(text)) throw new HttpError(422, 'MESSAGE_BLOCKED', 'This message looks abusive, so it was not posted. Edit it and try again.');
  const r = await run('INSERT INTO chat_messages (match_id, user_id, text) VALUES (?, ?, ?)', [matchId, user.id, text]);
  const message: ChatMessage = { id: r.insertId, userId: user.id, name: user.name, text, ts: Date.now() };
  publish(matchId, { type: 'chat', message });
  return message;
}

export async function recentChat(matchId: string): Promise<ChatMessage[]> {
  const r = await rows(
    `SELECT c.id, c.user_id, u.name, c.text, c.created_at FROM chat_messages c JOIN users u ON u.id = c.user_id
     WHERE c.match_id = ? ORDER BY c.id DESC LIMIT 50`, [matchId]);
  return r.reverse().map((x) => ({ id: x.id, userId: x.user_id, name: x.name, text: x.text, ts: x.created_at.getTime() }));
}
