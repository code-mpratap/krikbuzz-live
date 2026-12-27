# Runbook

What to do when an alert fires. First get the match running again, then look for the cause.

**Where to look:** graphs and logs at http://localhost:3001, alerts at http://localhost:9090/alerts. A failed request returns a `requestId`; search the logs for it.

**Who is told:** every alert goes to the main Slack channel. If a critical one is still firing after 10 minutes, `ProblemNotFixed` goes to the lead's channel as well.

**Afterwards:** write down what happened, when it was noticed, what fixed it, and one change that stops it from happening again.

## AppDown

Critical. Fans see "reconnecting", and no ball is lost: they get the missed ones when it is back.

1. Open `/api/health`. If it answers, the monitor cannot reach the app: check its address and `METRICS_TOKEN`.
2. Read the last log lines on the host. "JWT_SECRET must be set" or a database error on start means a wrong setting.
3. If it began with a new version, go back to the previous one (Railway: Deployments, then Rollback).

## AppKeepsRestarting

Critical. Find the last log line with `where` = `crash`. If it began with a new version, roll back.

## BallsStopped

Critical. The app is up, but no ball is bowled.

1. Look for `tick` errors in the logs. They nearly always mean MySQL is down or full.
2. Check that MySQL is running, then restart the app. The match continues from its saved state.
3. If only real matches are open and the demo is paused, this is expected.

## ProblemNotFixed

Critical. Another critical alert has been firing for 10 minutes. Ask who is on it. If nobody is, take it over.

## ErrorsHappening

Open "Errors and warnings" in Grafana. `where` says which part: `request` (an API call failed), `tick` (bowling a ball), `redis`, `push`, `leaderboard`, `summary`. Open a line to see the stack.

## BallsComingLate

Check CPU and "Longest time the server was stuck". If either is high, add a server. If both are low, MySQL is slow.

## TooManyFansOnOneInstance

Add a server: [how to](scaling.md#adding-servers-behind-a-load-balancer). Fans already connected stay where they are, so do it early.

## ProcessBusy

Add a server. If there are few fans, something else is using the CPU: check the logs and the last change.

## EventLoopStuck

Same as ProcessBusy.

## MemoryHigh

Compare "Memory of the app" with "Fans per instance". If both rise, add a server. If only memory rises, it is a leak: restart the app to get time, then look at the last change.

## BallsDeliveredLate

Check CPU first: if it is high, add a server. If it is low, look at "Wait for MySQL" and Redis.

## ApiSlow

"API answer time" shows which route. If "Wait for MySQL" is high too, follow DatabaseSlow. If CPU is high, follow ProcessBusy.

## DatabaseDown

Critical. No ball can be bowled. Check that MySQL is running and `DATABASE_URL` is right. The app reconnects by itself.

## DatabaseSlow

Do not add an app server: it adds load. Look for a slow query (`SHOW FULL PROCESSLIST`), then for a missing index, then give MySQL more CPU or memory.

## DatabaseConnectionsHigh

Each app server opens up to 20. Close other programs that use this MySQL, or raise `max_connections`.

## RedisDown

Critical. With several servers, balls travel through Redis, so fans stop getting them. Restart Redis. Fans get the missed balls when the next one arrives.

## RedisMemoryHigh

Give Redis more memory. The app keeps little there, so check what else uses it.

## DiskAlmostFull

Free space on that machine. If MySQL runs there too, do it soon: a full disk stops the match.
