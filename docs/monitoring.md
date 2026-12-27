# Monitoring

`GET /api/health` says whether the app is up. `GET /metrics` says how loaded it is, in the format Prometheus reads.

`/metrics` is not public. Set `METRICS_TOKEN` and send `Authorization: Bearer <token>`. In production without a token, the page answers 404.

## What to watch

The app publishes these numbers. Collecting them, drawing graphs and sending alerts needs a Prometheus-compatible service, which is not part of this repository.

| Metric | Meaning | Add an instance when |
|---|---|---|
| `krikbuzz_connected_fans` | Fans on this instance, by match | the total stays above 1,300 |
| `krikbuzz_ball_gap_seconds` | Time between balls. The limit is 3 seconds | any gap is over 2.8 seconds |
| `nodejs_eventloop_lag_max_seconds` | Longest time the process was stuck since the last read | it stays above 0.25 |
| `process_cpu_seconds_total` | CPU used by this process | it stays above 70% of one core |

1,300 is about 65% of the 2,000 fans one instance handled in the [load test](scaling.md) on a laptop. Measure again on the real server and change it.

Watch this process's CPU, not the whole machine's: most of the work runs on one core, so a machine with many cores can look idle while the app is full.

## Example alert rules

Starting points, not yet run against a live Prometheus.

```yaml
groups:
  - name: krikbuzz
    rules:
      - alert: TooManyFansOnOneInstance
        expr: sum by (instance) (krikbuzz_connected_fans) > 1300
        for: 5m
      - alert: BallsComingLate
        expr: sum by (instance) (increase(krikbuzz_ball_gap_seconds_count[5m])) - sum by (instance) (increase(krikbuzz_ball_gap_seconds_bucket{le="2.8"}[5m])) > 0
      - alert: BallsStopped
        expr: sum by (instance) (increase(krikbuzz_ball_gap_seconds_count[1m])) == 0
        for: 1m
      - alert: ProcessBusy
        expr: rate(process_cpu_seconds_total[2m]) > 0.7
        for: 5m
```

A new instance only receives fans who join after it starts. Those already connected stay where they are, so add it early, and before a big match rather than during it. More than one instance needs `REDIS_URL`.
