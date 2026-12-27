# Who can do what

There are two roles, `fan` and `admin`. Every signup is a fan. The admin comes from `ADMIN_EMAIL` and `ADMIN_PASSWORD` when the server starts.

| | Visitor | Fan | Admin |
|---|---|---|---|
| Home page, live matches, scorecards, leaderboard, reading chat | yes | yes | yes |
| Predict, chat, ask, wicket alerts | | yes | yes |
| Fan dashboard (`/dashboard`): own points, place and predictions | | yes | yes |
| Admin dashboard (`/admin`): viewers, activity, all matches | | | yes |
| Create, start, pause and score matches | | | yes |

After logging in from the home page, a fan lands on the fan dashboard and an admin on the admin dashboard.

## How it is enforced

- The server decides, not the page. Hiding a button is only for looks: `requireAuth` and `requireAdmin` (`server/auth.ts`) guard the routes. No login gives 401, the wrong role 403.
- Everything under `/api/admin` is guarded in one place, so a route added there later is closed by default.
- The role is read from the database on every request, so taking the role away works at once, even for a login that is still valid.
- Signup ignores any `role` in the request.
- `/api/me/dashboard` takes the fan's id from the login, never from the request, so nobody can open someone else's.
- The admin dashboard shows names, not email addresses.
- A data feed is not a user. Its `FEED_TOKEN` can only open and report real matches.

Tests: `tests/contract.test.ts` tries each route as a visitor, a fan and an admin. `e2e/fan.e2e.ts` does the same in a browser.
