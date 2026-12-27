# Real matches

The demo is bowled by a simulator every 2.5 seconds. A real match has no timer: a ball appears when someone reports it. The rest of the app (storage, replay, WebSocket, chat, predictions, Ask) works the same way for both.

## Who reports the balls

- **A scorer.** An admin creates a match with "Balls come from: A real match, entered live" and fills in a short form after each ball.
- **A data company.** Its server, or a small adapter for its format, sends each ball to `POST /api/matches/:id/feed` with `Authorization: Bearer <FEED_TOKEN>`. No company is connected yet: that needs a paid contract, and an adapter from its format to the one below.

## Without anyone filling in the form

`feed/bridge.ts` sends a match by itself: every ball in order, once, with retries and heartbeats. It needs a source that says what happened.

One source is included, `feed/cricsheet.ts`. It plays a real, finished match from [Cricsheet](https://cricsheet.org) at the pace of a live one. The match is marked as a replay on screen.

1. Set `FEED_TOKEN` in the app's `.env`.
2. Download a T20 match in JSON format from Cricsheet into `match-data/` (git ignores it).
3. Run it. Use `--every` for the seconds between balls, `--url` for the live app, and `--match <id>` to continue after a stop.

```sh
npm run feed -- match-data/1234567.json --every 30
```

Checked with all 18 India v Pakistan men's T20 internationals in Cricsheet's data: 17 played through with the same totals, batting figures and result as the original, and one shortened by rain was refused.

Matches with something our rules cannot show, such as penalty runs or a substitute, are refused instead of shown wrongly.

For live play, write a second source that reads the data company's API and yields each ball as a `FeedBall`, and pass it to `deliver` with `everyMs: 0`.

## Messages

```json
{ "type": "ball", "id": "abc-17", "innings": 1, "over": 3, "ball": 5,
  "batter": "...", "nonStriker": "...", "bowler": "...", "batRuns": 0,
  "wicket": { "kind": "caught", "playerOut": "...", "fielder": "..." }, "nextBatter": "..." }
```

- `extraType` (`wide`, `noball`, `bye`, `legbye`) comes with `extras`, the total extra runs.
- `shot`, `zone` and `text` are optional. Without a zone the ground shows no ball path, instead of a made-up one.
- `{ "type": "correction", "id": "...", "replaces": "abc-17", ... }` changes a ball after a review.
- `{ "type": "heartbeat" }`, every 20 seconds or so, says the feed is alive between balls.

## Problems a real feed brings

| Problem | What happens |
|---|---|
| The same ball is sent twice | `id` is a key in `feed_events`, so it counts once |
| A ball is lost or out of order | `innings`, `over` and `ball` do not match, and the answer is 409 with the ball we expect |
| A ball that cannot happen | 422, for example a batter who is already out |
| An umpire's review | The ball keeps its `seq`. Score, overs, scorecard and prediction points are worked out again from the first ball |
| A fan was away during a correction | Every snapshot carries a `revision`. If it moved, the client reads the balls again |
| The feed goes quiet | After 60 seconds without a ball or heartbeat, fans see "Updates from the ground are delayed" |
| A fan watching TV knows the ball before we do | An over closes for predictions when the one before it ends, not at its first ball |

## Not covered

Rain rules and shortened matches, super overs, substitutes who were not in the eleven, retired batters, penalty runs, and removing a ball that never happened.
