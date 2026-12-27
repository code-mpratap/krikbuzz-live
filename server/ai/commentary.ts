import { fill, plainLine, withPlace, type Lang } from '../../shared/commentary.ts';
import { ENGLISH } from '../../shared/english.ts';
import { SHOTS, situationOf, ZONES } from '../../shared/engine.ts';
import { HINDI } from '../../shared/hindi.ts';
import type { Ball } from '../../shared/types.ts';
import { publish } from '../bus.ts';
import { rows, run } from '../db.ts';
import { log } from '../log.ts';
import { askJson, llmReady, withinBudget } from './llm.ts';

/**
 * A ball every 2.5 s is about 34,500 a day, far past any small LLM quota. So the model writes reusable lines per
 * situation ("4|cover drive") with placeholders, and each ball's real names are filled in here. The model never sees
 * or writes a score, which is why a line cannot contain a wrong one.
 * It adds to the hand-written lines in shared/english.ts, so commentary is lively without any model too.
 * Hindi lines are written by hand in shared/hindi.ts. Both languages are filled from the same ball, so they cannot
 * disagree on who, what or where.
 */
const library = new Map<string, string[]>();
const lastUsed = new Map<string, string>();
const PLACEHOLDERS = ['batter', 'bowler', 'nonStriker', 'fielder', 'zone'];
const WANTED = 6;
/** Stored in front of each situation. Changing it retires the lines written in an older style. */
const STYLE = 'v2:';

/** True when the ball is one the reusable lines describe correctly. */
const ordinary = (b: Ball) => !!b.shot && b.extras <= 1 && !(b.extraType === 'noball' && b.batRuns > 0)
  && !(b.wicket && (b.runs > 0 || b.wicket.playerOut !== b.batter));

const keyOf = (b: Ball) => `${situationOf(b)}|${b.shot}`;
const allKeys = Object.entries(SHOTS).flatMap(([s, shots]) => shots.map((shot) => `${s}|${shot}`));
const WICKETS = ['bowled', 'caught', 'lbw', 'stumped', 'run out'];

/** Lines that could state something the ball data does not contain are thrown away. */
export function validLine(key: string, line: unknown): line is string {
  if (typeof line !== 'string' || line.length < 15 || line.length > 160) return false;
  const [situation, shot = ''] = key.split('|');
  const used = [...line.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  if (used.some((p) => !PLACEHOLDERS.includes(p)) || !(used.includes('batter') || used.includes('bowler'))) return false;
  if (used.includes('fielder') && !['caught', 'stumped', 'run out'].includes(situation)) return false;
  const text = line.replace(/\{\w+\}/g, '').toLowerCase();
  if (/[\d{}]/.test(text)) return false;
  const allowed: Record<string, string[]> = { '1': ['one'], '2': ['two'], '3': ['three'], '4': ['four'], '6': ['six'] };
  const counts = text.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|fifty|half-century|century|hundred|hat-trick|first|second|third|last|final)\b/g) ?? [];
  if (counts.some((w) => !allowed[situation]?.includes(w))) return false;
  // The place comes from the ball, never from the model. "cover drive" is fine for a cover drive.
  if (ZONES.some((z) => new RegExp(`\\b${z.replace(/[- ]/g, '[- ]?')}s?\\b`).test(text) && !shot.includes(z))) return false;
  if (['1', '2', '3', '4', '6', 'legbye'].includes(situation)) {
    const aims = text.match(/\b(straight|square|fine|(leg|off|on)[- ]side|down the ground)\b/g) ?? [];
    if (aims.some((w) => !shot.includes(w) && !(w === 'down the ground' && shot === 'straight drive'))) return false;
  }
  if (text.includes('dead ball')) return false;
  // Only a wicket ball may talk about a dismissal.
  if (!WICKETS.includes(situation) && /\b(wicket|gone|out!|dismissed|bowled him)\b/.test(text)) return false;
  return true;
}

export function commentaryFor(b: Ball, lang: Lang = 'en'): { text: string; source: 'ai' | 'template' } {
  const key = keyOf(b);
  const written = lang === 'hi' ? HINDI[key] : [...(ENGLISH[key] ?? []), ...(library.get(key) ?? [])];
  const lines = ordinary(b) ? (written ?? []).filter((l) => b.zone || !l.includes('{zone}')) : [];
  const fresh = lines.filter((l) => l !== lastUsed.get(lang + key));
  const line = fresh[Math.floor(Math.random() * fresh.length)] ?? lines[0];
  if (!line) return { text: plainLine(b, lang), source: 'template' };
  lastUsed.set(lang + key, line);
  return { text: withPlace(fill(line, b, lang), b, lang), source: lang === 'en' && library.get(key)?.includes(line) ? 'ai' : 'template' };
}

/** Runs after the ball has already gone out, so a slow database or model can never delay the feed. */
export function commentOn(b: Ball) {
  const made = commentaryFor(b);
  // A data feed can bring its own words.
  const text = b.commentary ?? made.text;
  const textHi = b.commentaryHi ?? commentaryFor(b, 'hi').text;
  publish(b.matchId, { type: 'commentary', seq: b.seq, text, textHi, source: b.commentary ? 'feed' : made.source });
  run('UPDATE balls SET commentary = ?, commentary_hi = ? WHERE match_id = ? AND seq = ?', [text, textHi, b.matchId, b.seq]).catch((e) => log.error('commentary', e));
}

const SYSTEM = `You write one-line live commentary for a cricket app, like an excited TV commentator: short bursts, exclamation marks, and the key word in capitals (SHOT!, FOUR!, SIX!, BOWLED!). Calm and dry for a dot or a single, wild for a boundary or a wicket. Simple words.
You get delivery types as "result|how". For each, write ${WANTED} different lines.
Rules:
- Use the placeholders {batter} and {bowler} exactly as written, in Latin letters. Use {zone} (a field position) in at least half of the lines where runs are scored. Use {fielder} only for caught, stumped and run out.
- Never name a field position or direction yourself (no "straight", "fine", "leg side"): the app fills {zone}.
- Describe only what the delivery type says. Never mention a score, over, milestone, record, crowd, weather, swing, spin, pace, pitch, which part of the stumps was hit, match situation or any other player.
- No digits. No number words except the runs of that very ball.
- dot means no run was scored. Under 120 characters per line.
- The style to match, never to copy: ${JSON.stringify(['4|pull shot', '6|lofted drive', 'bowled|yorker', 'dot|defended', '1|pushed for a single'].map((k) => ENGLISH[k][0]))}
Answer with JSON: {"lines": {"<delivery type>": ["...", "..."]}}`;

async function load() {
  library.clear();
  for (const { situation, line } of await rows('SELECT situation, line FROM commentary_lines WHERE situation LIKE ?', [`${STYLE}%`])) {
    const r = { situation: situation.slice(STYLE.length), line };
    // Checked again on every start, so a stricter rule also covers lines written before it.
    if (!validLine(r.situation, r.line)) continue;
    library.set(r.situation, [...(library.get(r.situation) ?? []), r.line]);
  }
}

/** Fills missing situations a few at a time, slowly enough for a 10 requests/minute limit. */
export async function buildLibrary() {
  await load();
  if (!llmReady()) return log.warn('commentary', 'no LLM key set, using plain template lines');
  let last: string[] = [];
  for (let attempt = 0; attempt < 40; attempt++) {
    const missing = allKeys.filter((k) => (library.get(k)?.length ?? 0) < 3);
    if (!missing.length) return log.info('commentary', `AI library ready (${allKeys.length} situations)`);
    if (!withinBudget('commentary', 25)) return log.warn('commentary', 'daily AI allowance used, the rest stays on templates');
    // Whatever failed last time goes to the back, so one stubborn situation cannot hold up the others.
    const batch = [...missing.filter((k) => !last.includes(k)), ...missing.filter((k) => last.includes(k))].slice(0, 5);
    last = batch;
    let wait = 8_000;
    try {
      const out = await askJson({ system: SYSTEM, user: JSON.stringify(batch), tier: 'smart', timeoutMs: 40_000, maxTokens: 4000 });
      for (const key of batch) {
        for (const line of (Array.isArray(out?.lines?.[key]) ? out.lines[key] : []).filter((l: unknown) => validLine(key, l))) {
          await run('INSERT IGNORE INTO commentary_lines (situation, line) VALUES (?, ?)', [STYLE + key, line]);
        }
      }
      await load();
    } catch {
      wait = 120_000;
    }
    await new Promise((r) => setTimeout(r, wait).unref());
  }
}
