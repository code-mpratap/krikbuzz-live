import { SHOTS, situationOf } from '../../shared/engine.ts';
import type { Ball } from '../../shared/types.ts';
import { publish } from '../bus.ts';
import { rows, run } from '../db.ts';
import { askJson, llmReady, withinBudget } from './llm.ts';

/**
 * A ball every 2.5 s is about 34,500 a day, far past any small LLM quota. So the model writes reusable lines per
 * situation ("4|cover drive") with placeholders, and each ball's real names are filled in here. The model never sees
 * or writes a score, which is why a line cannot contain a wrong one.
 */
const library = new Map<string, string[]>();
const lastUsed = new Map<string, string>();
const PLACEHOLDERS = ['batter', 'bowler', 'nonStriker', 'fielder', 'zone'];
const WANTED = 6;

const FALLBACK: Record<string, string> = {
  dot: '{bowler} to {batter}, no run.', '1': '{batter} takes a single towards {zone}.', '2': '{batter} finds the gap at {zone} and comes back for two.',
  '3': '{batter} places it past {zone} and they run three.', '4': 'Four! {batter} beats the field at {zone}.', '6': 'Six! {batter} clears the rope over {zone}.',
  wide: '{bowler} strays and the umpire signals wide.', noball: '{bowler} oversteps. No-ball.', bye: 'Past {batter} and the keeper, and they run a bye.',
  legbye: 'Off the pads of {batter} for a leg bye.', bowled: 'Bowled! {bowler} hits the stumps and {batter} has to go.',
  caught: 'Caught! {fielder} holds on and {bowler} has {batter}.', lbw: 'LBW! {bowler} traps {batter} in front.',
  stumped: 'Stumped! {fielder} is quick and {batter} is out of the crease.', 'run out': 'Run out! {fielder} finds {batter} short of the crease.',
};

/** For balls a library line would get wrong: no shot or place given, several extras, or a run out at the other end. */
export function plainLine(b: Ball): string {
  const n = b.extras;
  if (b.wicket?.kind === 'run out') return `Run out! ${b.wicket.fielder} finds ${b.wicket.playerOut} short of the crease.${b.runs ? ` ${b.runs} added on that ball.` : ''}`;
  if (b.wicket) return fill(FALLBACK[b.wicket.kind], b);
  if (b.extraType === 'wide') return n > 1 ? `${b.bowler} strays wide and it costs ${n}.` : fill(FALLBACK.wide, b);
  if (b.extraType === 'noball') return `${b.bowler} oversteps. No-ball.${b.batRuns ? ` ${b.batter} adds ${b.batRuns} off the bat.` : ''}${n > 1 ? ` ${n} extras in all.` : ''}`;
  if (b.extraType === 'bye') return n > 1 ? `Past ${b.batter} and the keeper for ${n} byes.` : fill(FALLBACK.bye, b);
  if (b.extraType === 'legbye') return n > 1 ? `Off the pads of ${b.batter} for ${n} leg byes.` : fill(FALLBACK.legbye, b);
  if (b.zone && FALLBACK[b.batRuns || 'dot']) return fill(FALLBACK[b.batRuns || 'dot'], b);
  return b.batRuns === 6 ? `Six! ${b.batter} clears the rope off ${b.bowler}.`
    : b.batRuns === 4 ? `Four! ${b.batter} finds the rope off ${b.bowler}.`
    : `${b.bowler} to ${b.batter}, ${b.batRuns === 0 ? 'no run' : b.batRuns === 1 ? 'a single' : `${b.batRuns} runs`}.`;
}
/** True when the ball is one the reusable lines describe correctly. */
const ordinary = (b: Ball) => !!b.shot && b.extras <= 1 && !(b.extraType === 'noball' && b.batRuns > 0)
  && !(b.wicket && (b.runs > 0 || b.wicket.playerOut !== b.batter));

const keyOf = (b: Ball) => `${situationOf(b)}|${b.shot}`;
const allKeys = Object.entries(SHOTS).flatMap(([s, shots]) => shots.map((shot) => `${s}|${shot}`));
const WICKETS = ['bowled', 'caught', 'lbw', 'stumped', 'run out'];

/** Lines that could state something the ball data does not contain are thrown away. */
export function validLine(key: string, line: unknown): line is string {
  if (typeof line !== 'string' || line.length < 15 || line.length > 160) return false;
  const [situation] = key.split('|');
  const used = [...line.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  if (used.some((p) => !PLACEHOLDERS.includes(p)) || !(used.includes('batter') || used.includes('bowler'))) return false;
  if (used.includes('fielder') && !['caught', 'stumped', 'run out'].includes(situation)) return false;
  const text = line.replace(/\{\w+\}/g, '').toLowerCase();
  if (/[\d{}]/.test(text)) return false;
  const allowed: Record<string, string[]> = { '1': ['one'], '2': ['two'], '3': ['three'], '4': ['four'], '6': ['six'] };
  const counts = text.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|fifty|half-century|century|hundred|hat-trick|first|second|third|last|final)\b/g) ?? [];
  if (counts.some((w) => !allowed[situation]?.includes(w))) return false;
  // Only a wicket ball may talk about a dismissal.
  if (!WICKETS.includes(situation) && /\b(wicket|gone|out!|dismissed|bowled him)\b/.test(text)) return false;
  return true;
}

export const fill = (line: string, b: Ball) =>
  line.replace(/\{(\w+)\}/g, (_, k) => (({ batter: b.batter, bowler: b.bowler, nonStriker: b.nonStriker, fielder: b.wicket?.fielder ?? 'the fielder', zone: b.zone }) as Record<string, string>)[k] ?? '');

export function commentaryFor(b: Ball): { text: string; source: 'ai' | 'template' } {
  const key = keyOf(b);
  const lines = ordinary(b) ? (library.get(key) ?? []).filter((l) => b.zone || !l.includes('{zone}')) : [];
  const fresh = lines.filter((l) => l !== lastUsed.get(key));
  const line = fresh[Math.floor(Math.random() * fresh.length)] ?? lines[0];
  if (line) {
    lastUsed.set(key, line);
    return { text: fill(line, b), source: 'ai' };
  }
  return { text: plainLine(b), source: 'template' };
}

/** Runs after the ball has already gone out, so a slow database or model can never delay the feed. */
export function commentOn(b: Ball) {
  const { text, source } = commentaryFor(b);
  publish(b.matchId, { type: 'commentary', seq: b.seq, text, source });
  run('UPDATE balls SET commentary = ? WHERE match_id = ? AND seq = ?', [text, b.matchId, b.seq]).catch((e) => console.error('commentary:', e.message));
}

const SYSTEM = `You write one-line live commentary for a cricket app, in lively simple English with an occasional common Hinglish word.
You get delivery types as "result|how". For each, write ${WANTED} different lines.
Rules:
- Use the placeholders {batter} and {bowler}; you may use {zone} (a field position). Use {fielder} only for caught, stumped and run out.
- Describe only what the delivery type says. Never mention a score, over, milestone, record, crowd, weather, match situation or any other player.
- No digits. No number words except the runs of that very ball.
- dot means no run was scored. Under 110 characters per line.
Answer with JSON: {"lines": {"<delivery type>": ["...", "..."]}}`;

async function load() {
  library.clear();
  for (const r of await rows('SELECT situation, line FROM commentary_lines')) {
    library.set(r.situation, [...(library.get(r.situation) ?? []), r.line]);
  }
}

/** Fills missing situations a few at a time, slowly enough for a 10 requests/minute limit. */
export async function buildLibrary() {
  await load();
  if (!llmReady()) return console.warn('commentary: no LLM key set, using plain template lines');
  for (let attempt = 0; attempt < 30; attempt++) {
    const missing = allKeys.filter((k) => (library.get(k)?.length ?? 0) < 3).slice(0, 5);
    if (!missing.length) return console.log(`commentary: AI library ready (${allKeys.length} situations)`);
    if (!withinBudget('commentary', 25)) return console.warn('commentary: daily AI allowance used, the rest stays on templates');
    let wait = 8_000;
    try {
      const out = await askJson({ system: SYSTEM, user: JSON.stringify(missing), tier: 'smart', timeoutMs: 40_000, maxTokens: 4000 });
      for (const key of missing) {
        for (const line of (Array.isArray(out?.lines?.[key]) ? out.lines[key] : []).filter((l: unknown) => validLine(key, l))) {
          await run('INSERT IGNORE INTO commentary_lines (situation, line) VALUES (?, ?)', [key, line]);
        }
      }
      await load();
    } catch {
      wait = 120_000;
    }
    await new Promise((r) => setTimeout(r, wait).unref());
  }
}
