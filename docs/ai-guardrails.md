# AI guardrails

The rule: the model chooses words or labels. Numbers come from the balls table.

## Ask the match (`server/ai/ask.ts`)

1. The model gets the question and a list of facts we hold, and returns only a label such as `top_scorer`, plus a player's name if one was asked about.
2. The server checks the label against the list and the name against the two teams.
3. The server reads the balls and writes the answer itself.

The model's text is never shown, so it has no way to put a made-up number in front of a fan. A prompt injection can at most pick a different true fact. Anything the data does not cover maps to `not_available`, which is a refusal.

## Commentary (`server/ai/commentary.ts`)

A ball every 2.5 seconds is about 34,500 a day, too many for one model call each on a small quota. Instead the model writes several lines for each kind of delivery ("four, cover drive") with placeholders like `{batter}`. For each ball the server picks a line that matches what happened and fills in the real names.

Lines are rejected if they contain digits, milestones, unknown placeholders, a field position or direction of their own, or a wicket on a ball that was not one. If no AI line exists yet, a plain template is used.

**The place always matches the ground.** The ball's data says where it went. The drawing, the English line and the Hindi line are all filled from it, and a line that leaves the place out gets it added. The scoring form and the feed also refuse a shot with a place it cannot go to, such as a cover drive to long-on.

**Hindi** lines (`shared/hindi.ts`) are written by hand, not by the model and not translated: the free models wrote poor Hindi. Player names stay in Latin letters, as on the scorecard.

## Innings summary (`server/ai/summary.ts`)

The server works out the facts, and the model rewrites them. Each rewritten line must keep exactly the numbers and names of its fact and may not add claims such as "all out" or "won". Otherwise the server's own version is used.

## Moderation (`server/ai/moderation.ts`)

A local word list (English, Hindi, common disguises) blocks obvious abuse at once. The model judges the rest. If the model is unavailable, the word list alone decides.

## Staying inside the quota

Commentary lines are written once and stored. Moderation and question routing are cached. Innings summaries use the model only while someone is watching, at most 20 times a day, and commentary at most 25, counted per instance since its last start. The rest of the quota is left for fans.

## When the AI is down

Providers are tried in order with timeouts, and one that answers 429 is rested. Every feature has a non-AI fallback, and nothing in the live feed waits for a model.
