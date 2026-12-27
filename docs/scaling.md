# Scaling

## Measured on one instance

**Highest load that kept every rule: 2,000 fans**, five runs out of five. Server, MySQL and k6 shared one laptop (Intel i5-1235U, 8 GB, Windows), so this is a figure for that laptop, with no real network delay.

`loadtest/fans.js` (k6) lets fans join gradually, then drops all of them at once and brings them back with their last `seq`. Five more fans log in, predict and chat throughout. A run passes only if every ball reaches every connected fan within 1 second, a new ball comes at least every 3 seconds, nobody misses a ball, and every login, prediction and chat message works.

| Fans | Runs passed | Slowest ball delivery | Longest gap between balls |
|---|---|---|---|
| 50 | 1 of 1 | 22 ms | 2.5 s |
| 1,000 | 1 of 1 | 73 ms | 2.6 s |
| 2,000 | 5 of 5 | 118 ms | 2.7 s |
| 2,500 | 3 of 6 | 103 ms in the run checked | 3.4 s |
| 5,000 | 0 of 1 | 311 ms | 3.4 s |

Delivery is not what fails first. The gap between balls is: when everyone returns together, one Node process handles thousands of handshakes, each with database reads, and the next ball waits its turn. At 5,000 fans that process filled its CPU core. Reading the match from memory during a handshake is the next thing to try.

One of the failed runs at 2,500 was a fan who appeared to skip two balls. k6 discards messages that arrive before it marks a connection open, which fits. A separate check with the `ws` library made 20,000 reconnects with no skipped ball.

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
