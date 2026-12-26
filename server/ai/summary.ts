import { buildScorecard, oversText } from '../../shared/cricket.ts';
import type { Ball, InningsSummary } from '../../shared/types.ts';
import { publish } from '../bus.ts';
import { rows, run } from '../db.ts';
import { hasFans } from '../hub.ts';
import { roundBalls } from '../matches.ts';
import { askJson, llmReady, withinBudget } from './llm.ts';

const numbersIn = (s: string) => s.match(/\d+(?:\.\d+)?/g) ?? [];
const NUMBER_WORDS = /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifty|half-century|century|hundred|hat-trick|double)\b/i;

/** Every number in the text must already be in the facts, and counts may not be hidden in words. */
export const isGrounded = (text: string, facts: string[]) => {
  const known = new Set(numbersIn(facts.join(' ')));
  return !NUMBER_WORDS.test(text) && numbersIn(text).every((x) => known.has(x));
};

export function inningsFacts(balls: Ball[]) {
  const c = buildScorecard(balls)[0];
  const bat = c.batting.reduce((a, b) => (b.runs > a.runs ? b : a));
  const bowl = c.bowling.reduce((a, b) => (b.wickets > a.wickets || (b.wickets === a.wickets && b.runs < a.runs) ? b : a));
  const over = c.overs.reduce((a, b) => (b.runs > a.runs ? b : a));
  return {
    summary: `${c.team} finished on ${c.runs}/${c.wickets} in ${oversText(c.legal)} overs.`,
    highlights: [
      `${bat.name} top-scored with ${bat.runs} off ${bat.balls} balls.`,
      `${bowl.name} was the pick of the bowlers with ${bowl.wickets}/${bowl.runs}.`,
      `Over ${over.over} was the biggest, going for ${over.runs} runs.`,
    ],
  };
}

export async function summarise(matchId: string, round: number, innings: number) {
  const balls = (await roundBalls(matchId, round)).filter((b) => b.innings === innings);
  if (!balls.length) return;
  const facts = inningsFacts(balls);
  let body: InningsSummary = { round, innings, ...facts, source: 'template' };
  // The demo ends about 275 innings a day, mostly with nobody watching: those keep the plain version.
  if (llmReady() && hasFans(matchId) && withinBudget('summary', 20)) try {
    const all = [facts.summary, ...facts.highlights];
    const out = await askJson({
      tier: 'fast', timeoutMs: 15_000, maxTokens: 700,
      system: `Rewrite these cricket facts as a lively innings summary. Use only these facts. Write every number in digits exactly as given and add no other numbers, names or claims.
Answer with JSON: {"summary": "one or two sentences", "highlights": ["...", "...", "..."]} with exactly 3 highlights, one per highlight fact, in the same order.`,
      user: JSON.stringify(facts),
    });
    const texts = [out?.summary, ...(Array.isArray(out?.highlights) ? out.highlights : [])];
    if (texts.length === 4 && texts.every((t) => typeof t === 'string' && t.length < 400 && isGrounded(t, all))) {
      body = { round, innings, summary: out.summary, highlights: out.highlights, source: 'ai' };
    }
  } catch { /* the template version is already complete */ }
  await run('INSERT IGNORE INTO innings_summaries (match_id, round_no, innings, body) VALUES (?, ?, ?, ?)', [matchId, round, innings, JSON.stringify(body)]);
  publish(matchId, { type: 'innings_summary', ...body });
}

export const latestSummaries = async (matchId: string): Promise<InningsSummary[]> =>
  (await rows('SELECT body FROM innings_summaries WHERE match_id = ? ORDER BY round_no DESC, innings DESC LIMIT 2', [matchId])).map((r) => r.body);
