# Scaling

## Measured on one instance

`loadtest/fans.js` (k6) lets fans join over 15 seconds, then drops all of them at once and brings them back with their last `seq`. Server, MySQL and k6 shared one laptop (Intel i5-1235U, Windows), so there is no real network delay.

| Fans | Ball delay, median | p99 | Missed balls | Back after the drop, median | Slowest |
|---|---|---|---|---|---|
| 50 | 5 ms | 13 ms | 0 | 0.5 s | 0.7 s |
| 500 | 10 ms | 35 ms | 0 | 0.5 s | 0.7 s |
| 2,000 | 30 ms | 117 ms | 0 | 0.7 s | 1.0 s |
| 5,000 | 60 ms | 288 ms | 0 | 4.2 s | 11.1 s |

Delivery is comfortable at 5,000. The weak point is everyone returning together: at 5,000 the machine refused many first attempts, and fans got in on a later try. All of them resumed without a gap. In an earlier run with a simpler script, 552 of 10,000 fans could not connect at all.

## Two instances

Set `REDIS_URL` on every instance. Events then go through a Redis channel, each hub delivers to its own fans, and rate limits are shared. The simulator needs no leader: the match row lock lets one instance bowl each ball. If Redis drops an event, the hub sees the gap in `seq` and fills it from MySQL.

`tests/scaleout.test.ts` runs this for real: 50 fans split over two instances, chat and rate limits across both, a dropped Redis connection, and one instance killed mid-match. No fan misses a ball.

While Redis is completely down, live updates wait until it is back. Balls are still stored, so fans then get everything they missed.

## What breaks first at 100,000 fans

1. **WebSocket fan-out.** One ball becomes 100,000 sends, and commentary doubles that. A single Node process cannot be relied on to do that within a second. Fix: many hub instances behind a load balancer, a few thousand fans each, with Redis between them.
2. **Reconnect storms.** When a network returns, everyone asks for a replay together. Already in place: random reconnect delay and replay from memory. Next: more hub instances, so the load is spread.
3. **Chat.** Every message goes to every fan, so chat traffic grows with the square of the crowd. Fix: split chat into rooms and send messages in batches.
4. **Predictions.** Thousands of inserts arrive in the seconds before an over, and the leaderboard is an aggregate. Fix: queue the writes and keep the leaderboard in a Redis sorted set.
5. **AI.** Commentary cost does not grow with fans. Questions and moderation do: cache harder and use a paid quota.

MySQL ball writes are not on the list: one row every 2.5 seconds, however many fans there are.
