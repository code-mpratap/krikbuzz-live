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

**Breakpoint.** `loadtest/breakpoint.js` keeps adding fans in a single run until a rule breaks. With about 30 joining each second and nobody leaving, 8,000 fans were fine, and the next run broke at about 11,900: 3.2 seconds between two balls. One run each, so take it as a rough figure. The safe number stays 2,000, because a real crowd can lose its network and return all at once.

**Spike.** 2,000 new fans arriving within 2 seconds all got in, and every rule held (`-e FANS=2000 -e RAMP=2`, one run). The slowest ball took 105 ms.

**Soak.** 500 fans for 20 minutes, with balls ten times faster than normal, so about 3.4 hours of play. The server's lowest memory went from 26.9 to 27.2 MB, and nobody missed a ball. The slowest delivery was 906 ms, close to the limit, though 99% took under 63 ms. An earlier run failed with one ball at 4.9 seconds, while builds and a browser were running on the same laptop.

One of the failed runs at 2,500 was a fan who appeared to skip two balls. k6 discards messages that arrive before it marks a connection open, which fits. A separate check with the `ws` library made 20,000 reconnects with no skipped ball.

## Two instances

Set `REDIS_URL` on every instance. Events then go through a Redis channel, each hub delivers to its own fans, and rate limits are shared. The simulator needs no leader: the match row lock lets one instance bowl each ball. If Redis drops an event, the hub sees the gap in `seq` and fills it from MySQL.

`tests/scaleout.test.ts` runs this for real: 50 fans split over two instances, chat and rate limits across both, a dropped Redis connection, and one instance killed mid-match. No fan misses a ball.

While Redis is completely down, live updates wait until it is back. Balls are still stored, so fans then get everything they missed.

## Adding servers behind a load balancer

`scaling/` holds a ready setup for Docker: nginx in front, copies of the app, Redis and MySQL. It uses the keys in `.env` and its own empty database.

```
docker compose -f scaling/docker-compose.yml up -d --build            # 2 servers, on http://localhost:8080
docker compose -f scaling/docker-compose.yml up -d --scale app=4      # 4 servers, while matches run
docker compose -f scaling/docker-compose.yml down                     # stop (add -v to delete its database too)
```

- nginx sends each new fan to the server with the fewest connections. New servers join within seconds, without a restart. Fans already connected stay where they are.
- Any server can serve any fan, so no sticky sessions are needed.
- When a server dies, its fans reconnect through the load balancer to another one and get the balls they missed.
- `/metrics` is closed at the load balancer, because each server has its own numbers.

`node scaling/check.mjs` proves this on the running setup, and CI runs it on every push: 60 fans over two servers, a third added while the match runs, then one killed. No fan may miss a ball. It checks behaviour, not maximum load.

On a host with its own load balancer, such as Railway, only `REDIS_URL` and a higher replica count are needed. The nginx here and the single MySQL and Redis are still single points of failure, so a larger setup would use managed ones.

## What breaks first at 100,000 fans

1. **WebSocket fan-out.** One ball becomes 100,000 sends, and commentary doubles that. A single Node process cannot be relied on to do that within a second. Fix: many hub instances behind a load balancer, a few thousand fans each, with Redis between them.
2. **Reconnect storms.** When a network returns, everyone asks for a replay together. Already in place: random reconnect delay and replay from memory. Next: more hub instances, so the load is spread.
3. **Chat.** Every message goes to every fan, so chat traffic grows with the square of the crowd. Fix: split chat into rooms and send messages in batches.
4. **Predictions.** Thousands of inserts arrive in the seconds before an over, and the leaderboard is an aggregate. Fix: queue the writes and keep the leaderboard in a Redis sorted set.
5. **AI.** Commentary cost does not grow with fans. Questions and moderation do: cache harder and use a paid quota.

MySQL ball writes are not on the list: one row every 2.5 seconds, however many fans there are.
