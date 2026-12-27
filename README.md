# Krikbuzz Live

A real-time cricket match centre: live scoreboard, ball-by-ball AI commentary, over predictions, fan chat and "Ask the match".

Three simulated matches, including `demo`, are always on, with a new ball every 2.5 seconds. Teams and players are fictional.

**Live link:** _to be added after deployment_

## Features

- **Live ground:** each shot is drawn to the part of the field it went to, in the batting side's colours.
- **Live feed:** every ball reaches every fan over WebSocket. A fan who drops out gets every missed ball, in order, on return.
- **Predictions:** guess the runs in the next over (0-5, 6-10, 11+). Locked at the over's first ball. 10 points for the right range, 3 for a neighbouring one.
- **Chat:** real time, 5 messages per 10 seconds, abuse blocked by a word list plus an AI check.
- **Admin:** create a match from the eight squads or a new team, pick each playing XI, then start, pause and resume it.
- **AI:** commentary, "Ask the match" and innings summaries. Statistics always come from the database, never from the model.
- **Extras:** installable PWA with an offline scorecard, and voice questions (in browsers with speech recognition).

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

# The contract tests against a deployment
TEST_BASE_URL=https://your-app npm test

# 50 clients for 30 seconds
npm run loadtest -- https://your-app 50 30
```

## Deploy

The `Dockerfile` builds one service that serves the web app, API and WebSocket. On Railway: add a MySQL service, deploy this repository, then set `DATABASE_URL` (the private `mysql.railway.internal` address), `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `GROQ_API_KEY`.

## API

- `GET /api/health`
- `POST /api/auth/signup` `{email, password, name}`, `POST /api/auth/login` `{email, password}`
- `GET /api/matches`, `GET /api/matches/:id`, `GET /api/matches/:id/balls?since=<seq>`
- `POST /api/matches/:id/predictions` `{innings, over, bucket}` (overs count from 1), `GET .../predictions/me`
- `GET /api/matches/:id/leaderboard`
- `GET` and `POST /api/matches/:id/chat` `{text}`
- `POST /api/matches/:id/ask` `{question}`
- `POST /api/matches` `{teams, venue, oversLimit, start}` (admin): `teams` is two of `{name, short, players}` with 11 players each
- `POST /api/matches/:id/simulate` and `POST /api/matches/:id/pause` (admin)
- `WS /ws?matchId=<id>&since=<seq>`

## More

- [ARCHITECTURE.md](ARCHITECTURE.md): how it fits together and why
- [docs/](docs/README.md): data model, AI guardrails, scaling
