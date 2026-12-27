import { createHash } from 'node:crypto';
import { log } from '../log.ts';
import { rows, run } from '../db.ts';

interface Provider { name: string; url: string; key: string; fast: string; smart: string; blockedUntil: Record<string, number> }

const e = process.env;
/** Tried in order. Each one is an OpenAI-compatible endpoint, so adding a provider is one line. */
const providers: Provider[] = [
  { name: 'groq', url: 'https://api.groq.com/openai/v1', key: e.GROQ_API_KEY, fast: e.GROQ_FAST_MODEL ?? 'openai/gpt-oss-20b', smart: e.GROQ_SMART_MODEL ?? 'openai/gpt-oss-120b' },
  { name: 'gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai', key: e.GEMINI_API_KEY, fast: e.GEMINI_MODEL ?? 'gemini-flash-lite-latest', smart: e.GEMINI_MODEL ?? 'gemini-flash-lite-latest' },
  { name: 'custom', url: e.LLM_BASE_URL ?? '', key: e.LLM_API_KEY, fast: e.LLM_MODEL ?? '', smart: e.LLM_MODEL ?? '' },
].filter((p) => p.key && p.url).map((p) => ({ ...p, key: p.key!, blockedUntil: {} }));

export const llmReady = () => providers.length > 0;

/** Background jobs get a small daily allowance, so the quota is still there when a fan chats or asks something. */
const spent = new Map<string, number[]>();
export function withinBudget(job: string, perDay: number, now = Date.now()): boolean {
  const recent = (spent.get(job) ?? []).filter((t) => t > now - 86_400_000);
  const ok = recent.length < perDay;
  if (ok) recent.push(now);
  spent.set(job, recent);
  return ok;
}

/** Now and then Gemini thinks for some 600 tokens first, and they count towards the limit. Without room for them the answer is cut off. */
const THINKING_ROOM = 2000;

/** Asks for a JSON object. Throws when every provider fails; every caller has a non-AI fallback. */
export async function askJson(opts: { system: string; user: string; tier: 'fast' | 'smart'; timeoutMs: number; maxTokens?: number }): Promise<any> {
  let last = new Error('no LLM provider configured');
  for (const p of providers) {
    const model = p[opts.tier];
    if ((p.blockedUntil[model] ?? 0) > Date.now()) continue;
    try {
      const res = await fetch(`${p.url}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${p.key}` },
        signal: AbortSignal.timeout(opts.timeoutMs + (p.name === 'gemini' ? 4000 : 0)), // Gemini usually needs 3 to 4 seconds.
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: opts.system }, { role: 'user', content: opts.user }],
          response_format: { type: 'json_object' },
          max_tokens: (opts.maxTokens ?? 1000) + (p.name === 'gemini' ? THINKING_ROOM : 0),
          ...(model.includes('gpt-oss') || p.name === 'gemini' ? { reasoning_effort: 'low' } : {}),
        }),
      });
      if (res.status === 429) {
        const wait = Number(res.headers.get('retry-after')) || 30;
        p.blockedUntil[model] = Date.now() + Math.min(wait, 3600) * 1000;
      }
      if (!res.ok) throw new Error(`${p.name} answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const body: any = await res.json();
      if (body.choices[0].finish_reason === 'length') throw new Error('the answer was cut off at the token limit');
      return JSON.parse(body.choices[0].message.content);
    } catch (err) {
      last = err as Error;
      log.warn('llm', `${p.name}/${model}: ${last.message}`);
    }
  }
  throw last;
}

/** Same input, same answer, no second API call. Keeps us inside small daily quotas. */
export async function cached<T>(kind: string, input: string, make: () => Promise<T>): Promise<T> {
  const hash = createHash('sha256').update(input).digest('hex');
  const [hit] = await rows('SELECT result FROM ai_cache WHERE kind = ? AND input_hash = ?', [kind, hash]);
  if (hit) return hit.result as T;
  const result = await make();
  await run('INSERT IGNORE INTO ai_cache (kind, input_hash, result) VALUES (?, ?, ?)', [kind, hash, JSON.stringify(result)]);
  return result;
}
