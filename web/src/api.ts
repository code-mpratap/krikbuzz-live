import type { User } from '../../shared/types.ts';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export interface Session { token: string; user: User }

const KEY = 'krikbuzz.session';
export const loadSession = (): Session | null => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; }
};
export const saveSession = (s: Session | null) => (s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY));

export async function api<T>(path: string, opts: { body?: unknown; method?: string } = {}): Promise<T> {
  const token = loadSession()?.token;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      headers: { ...(opts.body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'OFFLINE', 'No connection. Check your network and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) { saveSession(null); window.dispatchEvent(new Event('session-expired')); }
    throw new ApiError(res.status, data.code ?? '', data.error ?? 'Something went wrong. Try again.');
  }
  return data as T;
}
