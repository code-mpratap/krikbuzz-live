import { buildScorecard, oversText } from '../../shared/cricket.ts';
import type { Ball, InningsSummary } from '../../shared/types.ts';
import { publish } from '../bus.ts';
import { rows, run } from '../db.ts';
import { hasFans } from '../hub.ts';
import { roundBalls } from '../matches.ts';
import { askJson, llmReady, withinBudget } from './llm.ts';

const numbersIn = (s: string) => s.match(/\d+(?:\.\d+)?/g) ?? [];
const NUMBER_WORDS = /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifty|half-century|century|hundred|hat-trick|double)\b/i;

// Things a rewrite could claim that our facts never say.
const CLAIMS = /\b(all[- ]out|bowled out|won|wins?|winning|victory|beat|defeat\w*|lost|loss|flawless|unbeaten|not out|record|chas\w+|target|collapse\w*|maiden|debut|final|championship)\b/i;

/** A rewritten line must carry exactly the numbers and names of the fact it came from, and claim nothing more. */
export const isGrounded = (text: string, fact: string) => {
  const same = (a: string[], b: string[]) => [...new Set(a)].sort().join() === [...new Set(b)].sort().join();
  const names = fact.match(/\p{Lu}[\p{L}\p{M}'-]* \p{Lu}[\p{L}\p{M}'-]*/gu) ?? [];
  return same(numbersIn(text), numbersIn(fact)) && names.every((n) => text.includes(n)) && !NUMBER_WORDS.test(text) && !CLAIMS.test(text);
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
      bowl.wickets ? `${bowl.name} was the pick of the bowlers with ${bowl.wickets}/${bowl.runs}.`
        : `${bowl.name} was the tightest bowler, giving away ${bowl.runs} runs in ${oversText(bowl.legal)} overs.`,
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
      system: `Rewrite these cricket facts as a lively innings summary. Use only these facts. Keep every number and full name exactly as given, including scores such as 170/5. Add no other numbers, names or claims: do not say a side was all out, won, lost or chased.
Answer with JSON: {"summary": "one sentence", "highlights": ["...", "...", "..."]} with exactly 3 highlights, one per highlight fact, in the same order.`,
      user: JSON.stringify(facts),
    });
    const texts = [out?.summary, ...(Array.isArray(out?.highlights) ? out.highlights : [])];
    if (texts.length === 4 && texts.every((t, i) => typeof t === 'string' && t.length < 300 && isGrounded(t, all[i]))) {
      body = { round, innings, summary: out.summary, highlights: out.highlights, source: 'ai' };
    }
  } catch { /* the template version is already complete */ }
  await run('INSERT IGNORE INTO innings_summaries (match_id, round_no, innings, body) VALUES (?, ?, ?, ?)', [matchId, round, innings, JSON.stringify(body)]);
  publish(matchId, { type: 'innings_summary', ...body });
}

export const latestSummaries = async (matchId: string): Promise<InningsSummary[]> =>
  (await rows('SELECT body FROM innings_summaries WHERE match_id = ? ORDER BY round_no DESC, innings DESC LIMIT 2', [matchId])).map((r) => r.body);
