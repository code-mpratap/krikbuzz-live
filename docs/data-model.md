# Data model

Defined in `server/db.ts`. A match has rounds, a round has two innings. The demo starts a new round when one ends, while `seq` keeps increasing.

- **users:** unique `email`; `role` is `fan` or `admin`.
- **matches:** one row per match with its current state, `last_seq` and `next_ball_at`. This is the row the simulator and predictions lock.
- **balls:** one row per delivery, with the total after it.
  - Primary key `(match_id, seq)`: replay is a range read in storage order.
  - Index `(match_id, round_no, seq)`: the scorecard of one round.
- **predictions:** unique `(match_id, round_no, innings, over_no, user_id)`: one per fan per over. `points` stays null until the over is scored.
- **chat_messages:** index `(match_id, id)`: the latest messages.
- **commentary_lines:** AI-written lines per situation, with placeholders.
- **ai_cache:** earlier moderation and question-routing results.
- **innings_summaries:** one per innings.
- **push_subscriptions:** browsers that asked for wicket alerts, per match.
- **feed_events:** one row per message about a real match, so a repeated message counts once.
- **settings:** the key pair used to sign push messages.
