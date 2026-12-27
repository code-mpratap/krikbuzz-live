# Monitoring

`GET /api/health` says whether the app is up. `GET /metrics` says how loaded it is, in the format Prometheus reads.

`/metrics` is not public. Set `METRICS_TOKEN` and send `Authorization: Bearer <token>`. In production without a token, the page answers 404.

## What to watch

| Metric | Meaning | Add an instance when |
|---|---|---|
| `krikbuzz_connected_fans` | Fans on this instance, by match | the total stays above 1,300 |
| `krikbuzz_ball_gap_seconds` | Time between balls. The limit is 3 seconds | more than 1% of gaps are over 2.8 seconds |
| `nodejs_eventloop_lag_max_seconds` | Longest time the process was stuck since the last read | it stays above 0.25 |
| `process_cpu_seconds_total` | CPU used by this process | it stays above 70% of one core |
| `krikbuzz_ball_delivery_seconds` | From a ball being bowled to it leaving the server for each fan | CPU is high too, and more than 1% take over 1 second |

## Find what is full first

Another app server only helps when the app itself is full. Check these before adding one:

| Metric | What is full | What helps |
|---|---|---|
| `process_resident_memory_bytes` against `krikbuzz_memory_limit_bytes` | App memory | Rising with fans: another server. Rising while fans stay the same: a leak, so fix the code |
| `krikbuzz_api_seconds` | Nothing by itself: it shows fans are waiting | Look at CPU, then MySQL |
| `krikbuzz_database_seconds`, `krikbuzz_mysql_running` | MySQL | A better query or index, then a bigger MySQL. Another app server adds load |
| `krikbuzz_mysql_connections` against its limit | MySQL connections | A higher limit. Each app server opens up to 20 |
| `krikbuzz_redis_memory_bytes`, `krikbuzz_redis_commands_total` | Redis | A bigger Redis |
| `krikbuzz_network_bytes_total` | Network | Another server, or smaller messages |
| `krikbuzz_disk_used_ratio` | Disk where the app runs | Free space |

The app asks MySQL and Redis for these numbers itself, so nothing extra has to run. It cannot see their CPU or disk: read those on the host's own page.

Delivery time ends when the ball leaves the server. The time over the fan's own internet is not in it. It reads a little high, because the server hears that a ball has left after it really has: with 2,000 fans on a laptop it averaged 126 ms, while half the fans had the ball within 37 ms.

## Notes on the numbers

1,300 is about 65% of the 2,000 fans one instance handled in the [load test](scaling.md) on a laptop. Measure again on the real server and change it.

Watch this process's CPU, not the whole machine's: most of the work runs on one core, so a machine with many cores can look idle while the app is full.

A new instance only receives fans who join after it starts. Those already connected stay where they are, so add it early, and before a big match rather than during it. More than one instance needs `REDIS_URL`.

## Run Prometheus, Grafana and alerts

`monitoring/` holds a ready setup for Docker. It listens on your computer only, and watches for as long as it runs.

1. Put the same token in two places: `METRICS_TOKEN` in the app's `.env`, and the file `monitoring/secrets/metrics_token`. Git ignores both.
2. For Slack messages, create an [incoming webhook](https://api.slack.com/messaging/webhooks) and save its link in `monitoring/secrets/slack_webhook`. A second one in `monitoring/secrets/slack_webhook_lead` is for escalation. Without it, alerts still show in Prometheus and Grafana.
3. To watch the live app, add its address in `monitoring/targets/krikbuzz.yml`.
4. For logs, set `LOKI_URL=http://127.0.0.1:3110` in the app's `.env` and restart the app.
5. Start it:

```sh
docker compose -f monitoring/docker-compose.yml up -d
docker compose -f monitoring/docker-compose.yml down   # stop
```

- Graphs and logs: http://localhost:3001
- Alerts: http://localhost:9090/alerts

## Logs and errors

- The app writes one JSON line per event in production. Hosts such as Railway collect these by themselves.
- With `LOKI_URL` set, the lines also go to Loki, which keeps them for 7 days. All servers can then be searched in one place. If Loki is down, the app carries on.
- An error line has the part of the app (`where`), the message and the stack. Email addresses and tokens are removed.
- Every response has an `X-Request-Id`, and a failed request also shows it in the answer. Search for it to find that exact error.
- Loki has no login here, so do not open its port to the internet. A live app elsewhere needs a Loki it can reach safely.

## Target

99.9% of balls come within 3 seconds of the one before, over 24 hours. Grafana shows the current value.

## Alerts

The rules are in `monitoring/alerts.yml`: app down, too many fans on one instance, balls late, balls stopped, process busy, event loop stuck, errors happening, app keeps restarting, memory high, balls delivered late, API slow, MySQL down, slow or short of connections, Redis down or short of memory, disk almost full. Each message links to its steps in the [runbook](runbook.md).

**Escalation:** a critical alert that still fires after 10 minutes also goes to the lead. It goes by time only: nobody can mark an alert as "I am on it". That needs a service such as PagerDuty. `monitoring/alerts.test.yml` checks when each one fires.

Tried for real on a laptop, with a stand-in for Slack: 1,400 fans raised `TooManyFansOnOneInstance` after 5 minutes, stopping the app raised `AppDown`, and both sent a message when solved.
