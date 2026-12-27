# Architecture

```mermaid
flowchart LR
  Fan[Web client] -- REST --> API
  Fan <-- WebSocket --> Hub
  subgraph Node service
    Sim[Ball simulator] --> Bus[Event bus]
    API --> Bus
    Bus --> Hub[WebSocket hub]
    Sim --> Com[Commentary]
    Com --> Bus
  end
  Sim --> DB[(MySQL)]
  API --> DB
  Hub -- replay --> DB
  API --> LLM[LLM provider]
  Com -. builds line library .-> LLM
  Bus <-. optional, 2+ instances .-> Redis[(Redis)]
```

One Node service serves the web app, the API and the WebSocket. MySQL is the source of truth. The system is read-heavy and I/O-bound: one small write per ball, delivered to every fan.

## The life of a ball

`server/matches.ts`

1. `tick` opens a transaction and locks the match row (`SELECT ... FOR UPDATE`).
2. If the next ball is due, the pure engine (`shared/engine.ts`) works out the new state.
3. The ball is stored with `seq = last_seq + 1`. If it ends the over, predictions are scored in the same transaction.
4. After the commit, the ball is published and the hub sends it to every fan.
5. Commentary is attached afterwards and sent as a separate message, so it can never delay a ball.

The due time is in the database, so any number of instances can run the simulator: the row lock lets exactly one of them bowl each ball. After a restart the match continues from its saved state.

## Reconnecting without missing a ball

`server/hub.ts`

The client reconnects with the last `seq` it saw. The hub:

1. adds the fan to the room and marks them as replaying, so live balls are noted but not sent;
2. sends stored balls after `since`, in order;
3. repeats until the last ball sent is the newest one announced, then switches the fan to live.

Balls are committed before they are published, so anything announced is always found by step 2. Live delivery also checks that each `seq` is exactly one more than the last. If one was lost on the way (for example a Redis hiccup), the same replay fills the gap. Recent balls are kept in memory, so a crowd returning together does not hit MySQL.

## Prediction locking

`server/predictions.ts`

- Only the next over that has had no ball is open.
- The check and the insert hold a shared lock on the match row. The simulator needs an exclusive lock on it, so the over cannot start in between.
- A unique key on (match, round, innings, over, user) makes a second prediction impossible, even with simultaneous requests.
- "3 for the next one" is read as the neighbouring range. Extras count towards the over's runs.

## Security

- Passwords are hashed with scrypt and a per-user salt. Login attempts are rate limited.
- Signup ignores any `role` sent by the client. The role is read from the database on each request.
- All input is validated with zod and all SQL uses parameters.

## Choices

- **MySQL:** the data is relational and needs unique keys and row locks, which InnoDB provides.
- **No join in the live path:** a ball is one insert, and replay is a range read on the primary key.
- **Shared scorecard code:** the server, the client and the AI answers use the same function (`shared/cricket.ts`), so they cannot disagree.
- **Limited history:** the demo never stops, so finished rounds are deleted: balls after 6 hours, predictions after 24.

See also [data model](docs/data-model.md), [AI guardrails](docs/ai-guardrails.md), [scaling](docs/scaling.md), [real matches](docs/real-matches.md) and [monitoring](docs/monitoring.md).
