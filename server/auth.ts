import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { User } from '../shared/types.ts';
import { config } from './config.ts';
import { isDuplicate, rows, run } from './db.ts';
import { HttpError } from './errors.ts';
import { rateLimit } from './ratelimit.ts';

declare global { namespace Express { interface Request { user?: User } } }

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((ok, fail) => scrypt(password.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? fail(e) : ok(k))));

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await derive(password, salt)).toString('base64')}`;
}
async function verifyPassword(password: string, stored: string) {
  const [salt, key] = stored.split('.').map((x) => Buffer.from(x, 'base64'));
  return timingSafeEqual(await derive(password, salt), key);
}
const dummyHash = hashPassword('not-a-real-password');

const sign = (u: User) => jwt.sign({}, config.jwtSecret, { subject: String(u.id), expiresIn: '7d', algorithm: 'HS256' });
const publicUser = (r: any): User => ({ id: r.id, email: r.email, name: r.name, role: r.role });

export async function signup(email: string, password: string, name: string) {
  try {
    // The role is never read from the request: every signup is a fan.
    const r = await run('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)', [email, name, await hashPassword(password)]);
    const user: User = { id: r.insertId, email, name, role: 'fan' };
    return { token: sign(user), user };
  } catch (e) {
    if (isDuplicate(e)) throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists. Log in instead.');
    throw e;
  }
}

export async function login(email: string, password: string, ip: string) {
  const wait = await rateLimit(`login:${ip}:${email}`, 10, 60_000);
  if (wait) throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'Too many login attempts. Try again in a minute.');
  const [row] = await rows('SELECT * FROM users WHERE email = ?', [email]);
  // Always do the hash work, so timing does not reveal which emails exist.
  const ok = await verifyPassword(password, row?.password_hash ?? (await dummyHash));
  if (!row || !ok) throw new HttpError(401, 'BAD_CREDENTIALS', 'Email or password is incorrect.');
  const user = publicUser(row);
  return { token: sign(user), user };
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = /^Bearer (.+)$/i.exec(req.headers.authorization ?? '')?.[1];
  let id = 0;
  try {
    id = Number(jwt.verify(token ?? '', config.jwtSecret, { algorithms: ['HS256'] }).sub);
  } catch {
    throw new HttpError(401, 'UNAUTHENTICATED', 'Log in to do this.');
  }
  // The role comes from the database on every request, not from the token.
  const [row] = await rows('SELECT id, email, name, role FROM users WHERE id = ?', [id]);
  if (!row) throw new HttpError(401, 'UNAUTHENTICATED', 'Log in to do this.');
  req.user = publicUser(row);
  next();
}
export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.role !== 'admin') throw new HttpError(403, 'ADMIN_ONLY', 'Only an admin can do this.');
  next();
}

export async function seedAdmin() {
  if (!config.adminEmail || !config.adminPassword) return;
  await run(
    `INSERT INTO users (email, name, password_hash, role) VALUES (?, 'Admin', ?, 'admin')
     ON DUPLICATE KEY UPDATE role = 'admin', password_hash = VALUES(password_hash)`,
    [config.adminEmail, await hashPassword(config.adminPassword)],
  );
}
