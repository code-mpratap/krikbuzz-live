import { createHash } from 'node:crypto';
import { log } from './log.ts';
import { generateVAPIDKeys, sendNotification, setVapidDetails } from 'web-push';
import type { Ball } from '../shared/types.ts';
import { rows, run } from './db.ts';
import { HttpError } from './errors.ts';

export interface PushSubscriptionInput { endpoint: string; keys: { p256dh: string; auth: string } }

let publicKey = '';
export const pushKey = () => publicKey;

/** The key pair identifies this app to the browsers' push services. Made once and kept, or old subscriptions would stop working. */
export async function initPush() {
  const fresh = generateVAPIDKeys();
  await run("INSERT IGNORE INTO settings (name, value) VALUES ('vapid', ?)", [JSON.stringify(fresh)]);
  const [{ value }] = await rows("SELECT value FROM settings WHERE name = 'vapid'");
  publicKey = value.publicKey;
  setVapidDetails('https://github.com/code-mpratap/krikbuzz-live', value.publicKey, value.privateKey);
}

// The server posts to the endpoint a browser gives it, so only real push services are accepted.
const SERVICES = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^web\.push\.apple\.com$/];
export function isPushService(endpoint: string): boolean {
  const u = URL.canParse(endpoint) ? new URL(endpoint) : null;
  return !!u && u.protocol === 'https:' && !u.port && !u.username && SERVICES.some((s) => s.test(u.hostname));
}
const hash = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex');

export async function subscribeToWickets(matchId: string, userId: number, s: PushSubscriptionInput) {
  if (!isPushService(s.endpoint)) throw new HttpError(400, 'BAD_ENDPOINT', 'This browser\'s push service is not supported.');
  await run(
    `INSERT INTO push_subscriptions (match_id, endpoint_hash, user_id, subscription) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), subscription = VALUES(subscription)`,
    [matchId, hash(s.endpoint), userId, JSON.stringify(s)]);
}
export const unsubscribeFromWickets = (matchId: string, endpoint: string) =>
  run('DELETE FROM push_subscriptions WHERE match_id = ? AND endpoint_hash = ?', [matchId, hash(endpoint)]);

export function wicketNotice(b: Ball) {
  const w = b.wicket!;
  const how = w.kind === 'run out' ? 'run out' : w.kind === 'caught' ? `c ${w.fielder} b ${b.bowler}` : `${w.kind}, ${b.bowler}`;
  return { title: `Wicket! ${w.playerOut}`, body: `${how}. ${b.battingTeam} ${b.score.runs}/${b.score.wickets} in ${b.score.overs} overs.`, matchId: b.matchId };
}

/** Runs after the ball is out. Only the instance that bowled the ball calls this, so nobody is told twice. */
export async function notifyWicket(b: Ball) {
  if (!b.wicket) return;
  const payload = JSON.stringify(wicketNotice(b));
  const subs = await rows('SELECT endpoint_hash, subscription FROM push_subscriptions WHERE match_id = ?', [b.matchId]);
  for (let i = 0; i < subs.length; i += 100) {
    await Promise.all(subs.slice(i, i + 100).map((s) =>
      sendNotification(s.subscription, payload, { TTL: 120, urgency: 'high', timeout: 10_000 }).catch(async (e: { statusCode?: number; message: string }) => {
        // The browser has dropped this subscription.
        if (e.statusCode === 404 || e.statusCode === 410) await run('DELETE FROM push_subscriptions WHERE endpoint_hash = ?', [s.endpoint_hash]);
        else log.warn('push', String(e.statusCode ?? e.message));
      })));
  }
}
