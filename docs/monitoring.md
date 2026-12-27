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

1,300 is about 65% of the 2,000 fans one instance handled in the [load test](scaling.md) on a laptop. Measure again on the real server and change it.

Watch this process's CPU, not the whole machine's: most of the work runs on one core, so a machine with many cores can look idle while the app is full.

A new instance only receives fans who join after it starts. Those already connected stay where they are, so add it early, and before a big match rather than during it. More than one instance needs `REDIS_URL`.

## Run Prometheus, Grafana and alerts

`monitoring/` holds a ready setup for Docker. It listens on your computer only, and watches for as long as it runs.

1. Put the same token in two places: `METRICS_TOKEN` in the app's `.env`, and the file `monitoring/secrets/metrics_token`. Git ignores both.
2. For Slack messages, create an [incoming webhook](https://api.slack.com/messaging/webhooks) and save its link in `monitoring/secrets/slack_webhook`. Without it, alerts still show in Prometheus and Grafana.
3. To watch the live app, add its address in `monitoring/targets/krikbuzz.yml`.
4. Start it:

```sh
docker compose -f monitoring/docker-compose.yml up -d
docker compose -f monitoring/docker-compose.yml down   # stop
```

- Graphs: http://localhost:3001
- Alerts: http://localhost:9090/alerts

## Alerts

The rules are in `monitoring/alerts.yml`: app down, too many fans on one instance, balls late, balls stopped, process busy, event loop stuck. `monitoring/alerts.test.yml` checks when each one fires.

Tried for real on a laptop, with a stand-in for Slack: 1,400 fans raised `TooManyFansOnOneInstance` after 5 minutes, stopping the app raised `AppDown`, and both sent a message when solved.
