# Krikbuzz Live

A real-time cricket match centre: live scoreboard, ball-by-ball AI commentary, over predictions, fan chat and "Ask the match".

Three simulated matches, including `demo`, are always on, with a new ball every 2.5 seconds. Teams and players are fictional.

**Live link:** https://krikbuzz-live-production-5623a74a.up.railway.app

**Test login (fan):** `fan@krikbuzz.example` / `fan-demo-2026`

## Features

- **Live ground:** each shot is drawn to the part of the field it went to, in the batting side's colours.
- **Live feed:** every ball reaches every fan over WebSocket. A fan who drops out gets every missed ball, in order, on return.
- **Predictions:** guess the runs in the next over (0-5, 6-10, 11+). Locked at the over's first ball. 10 points for the right range, 3 for a neighbouring one.
- **Chat:** real time, 5 messages per 10 seconds, abuse blocked by a word list plus an AI check.
- **Admin:** create a match from the eight squads or a new team, pick each playing XI, then start, pause and resume it.
- **Commentary in English or Hindi:** each fan picks one, and both name the same place the ground shows.
- **A page for each role:** a public home page, a fan dashboard with points and predictions, and an admin dashboard to run matches. [Who can do what](docs/access-control.md).
- **AI:** English commentary, "Ask the match" and innings summaries. Statistics always come from the database, never from the model.
- **Real matches:** an admin can score a match ball by ball, or a data feed can send it, with corrections after a review. `npm run feed` plays a real past match by itself.
- **Extras:** push notifications for wickets, an installable PWA with an offline scorecard, and voice questions (in browsers with speech recognition).

## Feature status

| Feature | Status |
|---|---|
| Live scoreboard, ball-by-ball feed, replay after a reconnect | Done, tested on the live link with 50 fans |
| Predictions, points and leaderboard | Done, tested on the live link |
| Chat with rate limit and moderation | Done, tested on the live link |
| "Ask the match", commentary in English and Hindi | Done, tested on the live link |
| Fan and admin roles | Done, tested on the live link: a fan gets 403 on admin routes |
| Creating, starting and pausing matches, real match scoring | Done, tested locally and in CI |
| Wicket notifications, installable app with offline scorecard, voice questions | Done, not yet tested on the live link |
| Several servers behind a load balancer | Done, tested in CI. The live link runs one server |

## AI usage log

I used an AI coding assistant for the code, tests and docs. I decided what to build, used the app as it grew, and sent back what was wrong or missing.

**What I decided**

- MySQL instead of Postgres, because I know it well and the data is relational.
- Admins create matches and pick each playing XI, instead of a fixed list of matches.
- Commentary in English and Hindi, and the words must name the same part of the ground the drawing shows.
- Real matches can be scored by hand or sent by a data feed, not only simulated.
- Separate pages for visitors, fans and admins, with access by role.
- Tailwind instead of the plain CSS the first version used.
- Finding the real maximum load instead of stopping at 50 fans.

**What I caught**

- A dialog stayed open after pressing Back.
- Logging in as a fan in one tab replaced the admin in another. Each tab now keeps its own login.
- Monitoring covered the app but not memory, API speed, MySQL or Redis, so it could not say whether another server would help. Now it does.

**AI inside the app**

Groq, with Gemini as the backup, writes English commentary lines and innings summaries, understands questions and helps moderate chat. Scores and statistics come from MySQL, never from the model. [How that is enforced](docs/ai-guardrails.md).

## Run it

You need Node 20+ and MySQL 8.

```sh
npm install
cp .env.example .env     # set DATABASE_URL and at least one AI key
npm run build
npm start                # http://localhost:3000
```

The database and tables are created on first start. For development run `npm run dev` (server) and `npm run dev:web` (client with hot reload). Without an AI key the app still works, with plain commentary and keyword-based answers.

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` to create the admin.

## Test it

```sh
# Unit and contract tests. The database name must end in _test: it is dropped and recreated.
TEST_DATABASE_URL=mysql://root:password@127.0.0.1:3306/krikbuzz_test npm test

# Add the two-instance tests (needs Redis)
TEST_REDIS_URL=redis://127.0.0.1:6379 TEST_DATABASE_URL=mysql://root:password@127.0.0.1:3306/krikbuzz_test npm test

# The contract tests against a deployment
TEST_BASE_URL=https://your-app npm test

# In a real browser: sign up, predict, chat between two fans, lose the network (needs a build)
npx playwright install chromium
TEST_DATABASE_URL=mysql://root:password@127.0.0.1:3306/krikbuzz_e2e npm run e2e
E2E_URL=https://your-app npm run e2e

# Load test with k6: delay, missed balls and a mass reconnect, with pass/fail limits
k6 run -e URL=https://your-app -e FANS=50 loadtest/fans.js

# Never against a live app in use: add fans until it breaks, and a long run that watches memory
k6 run loadtest/breakpoint.js
k6 run -e HOLD=600 -e FANS=500 -e METRICS_TOKEN=... loadtest/soak.js
```

## Deploy

The `Dockerfile` builds one service that serves the web app, API and WebSocket. On Railway: add a MySQL service, deploy this repository, then set `DATABASE_URL` (the private `mysql.railway.internal` address), `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `GROQ_API_KEY`.

To run several servers behind a load balancer, see [scaling](docs/scaling.md#adding-servers-behind-a-load-balancer).

For graphs, logs and alerts, see [monitoring](docs/monitoring.md#run-prometheus-grafana-and-alerts). What to do when an alert fires is in the [runbook](docs/runbook.md).

## API

- `GET /api/health`, and `GET /metrics` for [monitoring](docs/monitoring.md) (needs `METRICS_TOKEN`)
- `POST /api/auth/signup` `{email, password, name}`, `POST /api/auth/login` `{email, password}`
- `GET /api/matches`, `GET /api/matches/:id`, `GET /api/matches/:id/balls?since=<seq>`
- `GET /api/results`: the last finished match of each fixture, with the player of the match (most points on the winning side: 1 a run, 25 a wicket)
- `POST /api/matches/:id/predictions` `{innings, over, bucket}` (overs count from 1), `GET .../predictions/me`
- `GET /api/matches/:id/leaderboard`
- `GET` and `POST /api/matches/:id/chat` `{text}`
- `POST /api/matches/:id/ask` `{question}`
- `GET /api/push/key`, `POST` and `DELETE /api/matches/:id/alerts` (wicket notifications)
- `POST /api/matches/:id/feed` reports a ball of a [real match](docs/real-matches.md) (admin or `FEED_TOKEN`)
- `POST /api/matches` `{teams, venue, oversLimit, start, feed}` (admin): `teams` is two of `{name, short, players}` with 11 players each
- `POST /api/matches/:id/simulate` and `POST /api/matches/:id/pause` (admin)
- `GET /api/me/dashboard` (own predictions), `GET /api/admin/overview` (admin)
- `WS /ws?matchId=<id>&since=<seq>`

Details the routes share:

- Send `Authorization: Bearer <token>` for predictions, chat, ask and the admin routes. Without it the answer is 401, and a fan on an admin route gets 403.
- Signup, prediction, chat and match creation answer 201. Passwords need at least 8 characters.
- `GET /api/matches` answers `{ "matches": [...] }`. Each match has `nextOver`, the only over open for predictions.
- A prediction for any other over, or a second one for the same over, answers 409. A bucket other than `0-5`, `6-10` or `11+` answers 400.
- Chat answers 422 for abuse and 429 with `Retry-After` past 5 messages in 10 seconds.
- Errors look like `{ "error": "...", "code": "..." }`.
- The WebSocket also sends `commentary`, `chat`, `leaderboard`, `over_result`, `innings_summary` and `snapshot` messages. Only `ball` messages carry the replayed sequence.

## More

- [ARCHITECTURE.md](ARCHITECTURE.md): how it fits together and why
- [docs/](docs/README.md): data model, AI guardrails, scaling
