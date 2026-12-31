# Stadium Pulse

**Stadium Pulse** is a social IPL prediction experience: create private circles with friends, cast your picks on match day, and climb the leaderboard—for bragging rights only. No money, no stakes—just the fun of calling the game.

## What you can do

- **Circles** — Create or join a private group and compete on your own leaderboard.
- **Predictions** — Pick a winner for each match until 30 minutes before it starts.
- **Bonuses** — Extra points for a correct underdog pick, for every 3 correct in a row, and for your weekly double.
- **Pick split** — Once voting locks, see how your circle split its picks.
- **Reminders** — Optional notifications about an hour before voting locks on a match you haven't picked.
- **Rankings** — See how you stack up in each circle and chase the top spot.
- **Circle management** — Leave a circle; owners can remove members, replace the join code, hand the circle over or delete it.

The app is built around the Indian Premier League schedule and is meant for fans who enjoy the ritual of predictions and friendly rivalry.

## For developers

If you want to run the project locally:

1. Install dependencies: `npm install`
2. Copy `.env.local.example` to `.env.local` and add your Supabase URL, anon key, and database URL (see the example file for placeholders).
3. In the Supabase dashboard, enable email/password (and optional Google) sign-in, and add your local app URL plus `/auth/callback` and `/reset-password` to the allowed redirect URLs.
4. Start the app: `npm run dev`

## Local development without Supabase

You can run the whole app against a local Postgres with seeded test data. No Supabase project, sign-in or cricket API is needed, so every screen can be tested.

**One-time setup** (needs Docker Desktop):

```bash
npm install
npm run db:local:up      # start Postgres in Docker (port 54329)
npm run db:local:reset   # create the tables and load the test data
```

**Every day:**

```bash
npm run dev:local        # http://localhost:3000, using the local database
```

Open the app and you get a **"Sign in as…"** page instead of the normal login. Pick any seeded user; the **Local data · switch user** badge in the corner takes you back there to switch.

| User | Use it to test |
| --- | --- |
| Anish Chandak | Owner of Office League; member of Family Circle; **not** in Rivals Club |
| Priya Sharma | Owner of Family Circle |
| Rahul Verma | In Office League and Rivals Club |
| Meera Iyer | A plain member |
| @kabir | A user with a username but no name |
| Unnamed player | No name or username, not onboarded: goes through onboarding and shows as "Player" |
| Zoya Khan | Owner of Rivals Club, an outsider to the other circles |

All three circles are for the 2027 season and share the same 18 matches, with dates relative to when you seeded: 10 finished (one washed out, with no result), 1 live, 1 starting in 20 minutes (voting already closed), 1 starting in 3 hours (voting open) and 5 in the coming days. Each circle has its own picks and leaderboard. Join codes are `OFFICE27`, `FAMILY27` and `RIVALS27`. Run `npm run db:local:reset` any time to get fresh data with current dates.

Some picks are seeded as weekly doubles; Anish's pick on the open match in Office League is his double, so the toggle shows.

**What's different in local mode:**
- Sign-up, password reset and Google sign-in are replaced by the picker.
- No cricket API is called: the seeded matches are the fixture list, and the live page shows a generated mock score.

**Trying the sync:** `npm run sync:local` calls `/api/cron/sync` on the running dev server (set `PORT` if it isn't 3000), the same way the scheduler does in production. Offline it only moves matches on by the clock (upcoming → live → completed); it never calls a cricket API.

**Other commands:** `npm run db:local:studio` (browse the data), `npm run db:local:down` (stop Postgres), `npm run db:local:wipe` (stop it and delete all local data).

**Safety:** local mode turns on only when all three hold: `next dev` (never in a production build), `LOCAL_DEV_MODE=1`, and a `DATABASE_URL` on localhost. The `db:local:*` scripts read only `.env.localdev` and refuse to run if it points anywhere but localhost, so they can't touch your Supabase database. `npm run dev` still uses `.env.local` and Supabase as before.

## Scoring

| Rule | Points |
| --- | --- |
| Correct pick | 1 |
| Underdog: a correct pick of the team fewer than half the circle picked | +1 |
| Streak: every 3 correct picks in a row (a wrong or missed pick resets it; no-result matches are skipped; it starts at your first pick in the circle) | +1 |
| Weekly double: one pick per week (Monday–Sunday, India time) scores double if right; a wrong double costs nothing | +1 |

The rules live in `src/lib/scoring.ts`. A circle is rescored whenever one of its matches gets a result, and the daily full sync rescores every circle.

## How matches and results stay up to date

Matches are shared by every circle: there is one row per IPL fixture, tagged with its season, and a circle shows the matches of its season. Picks are per circle, so the same person can pick differently in two circles.

Fixtures and results are fetched by a scheduled job, never during page loads. The job is `/api/cron/sync`, protected by a `CRON_SECRET` bearer token:

- `?job=fixtures` loads the schedule from the cricket API.
- `?job=matchday` runs `results`, then sends "picks lock soon" reminders (see below). The GitHub schedule uses this every 10 minutes.
- `?job=results` moves started matches on by the clock, looks up winners for matches that have finished (for up to 3 days), marks washed-out or abandoned matches **No result** (they score for no one) and updates the leaderboards of the circles that picked on them.
- No `job` (or `job=all`) does all of it, and rescores every circle.

**Scheduling on Vercel Hobby (free):**

1. Make up a long random secret, e.g. `openssl rand -hex 32`.
2. In Vercel → Project → Settings → Environment Variables, add `CRON_SECRET` with it. `vercel.json` runs the full sync once a day as a backstop; Vercel sends the secret itself.
3. In GitHub → repo → Settings → Secrets and variables → Actions, add the **secret** `CRON_SECRET` (same value) and the **variable** `APP_URL` (e.g. `https://your-app.vercel.app`). `.github/workflows/sync.yml` then checks results and sends reminders every 10 minutes during IPL match hours (March–June) and reloads fixtures twice a day. You can also run it by hand from the Actions tab.

GitHub may start scheduled runs a few minutes late, and turns schedules off in a repository with no activity for 60 days (turn the workflow back on from the Actions tab).

**Pick reminders (web push):**

1. Generate keys once: `npx web-push generate-vapid-keys`.
2. In Vercel, add `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (e.g. `mailto:you@example.com`), then redeploy (the public key is built into the page).
3. Players turn reminders on per device from their profile. Android and desktop browsers work directly; on iPhone and iPad the app must first be added to the Home Screen (iOS 16.4 or later).

About 60–75 minutes before voting locks, each player who hasn't picked the match in one of their circles gets one notification. Without the keys, the job only reports how many it would send.

Live scores on the match page are cached on the server (60 seconds while a match is live, `LIVE_SCORE_CACHE_SECONDS` to change), so many viewers share one cricket API call.

**Cricket data providers:**

Set one key in Vercel. The two providers use different match ids, so keep a season on the provider it started with; the fixtures job refuses to mix them.

| | Cricbuzz Cricket on RapidAPI (`RAPIDAPI_KEY`, recommended) | CricAPI (`CRICAPI_API_KEY`, fallback) |
| --- | --- | --- |
| Fixtures | `/series/v1/{id}`: the whole season in one call. The IPL series is found by name in `/series/v1/league`; setting `RAPIDAPI_IPL_SERIES_ID` (2026 = 9241, 2027 = 9249) saves that call on every run | `series_info`; the series GUID is found by name, or set `CRICAPI_SERIES_ID_IPL` |
| Results | Result line from the same series list, then the scorecard | `series_info`, then `match_info` |
| Live page | Scorecard (`scard`) and commentary (`comm`) | Scorecard every 5 minutes, no commentary |
| Plan needed | PRO ($9.99/month, 20,000 calls) for a season with live scores: about 480 calls per watched match at the 60-second cache, plus about 4 a day for fixtures. The free plan (200/month) only covers fixtures and results | Free (100/day) |

If neither key is set, the fixtures job fails rather than loading made-up matches. Playoff matches are added once both teams are known.

## Updating the database

Schema changes come as migrations in `prisma/migrations`. On the Supabase database, run:

```bash
npm run db:deploy   # apply new migrations
npm run db:secure   # re-apply the row-level security policies
```

If `db:deploy` stops with **P3005 (the database schema is not empty)**, the database was set up with `db push`, so Prisma has no record of the older migrations. Their changes are already in the database, so mark them as applied once, then run `npm run db:deploy` again:

```bash
for m in 20260331120000_add_match_display_meta 20260409120000_user_last_fixture_sync \
         20260409130000_invite_and_profile 20260409143000_tournament_join_code; do
  npx dotenv -e .env.local -- prisma migrate resolve --applied "$m"
done
```

After deploying the step 3 (`engagement`) migration, run the sync workflow once by hand with job `all` (GitHub → Actions → Sync matches → Run workflow), so existing scores include the new bonuses.

`npm run db:secure` re-applies the access rules for Supabase's public API. The app itself uses Prisma and isn't affected by them, but they decide what someone with the public key can read: your own picks always, other members' picks only after that match has locked, and never anyone's push subscriptions. Picks can't be written through the public API at all.

Don't use `db push` on Supabase for the `shared_matches` migration: it moves existing picks onto the shared matches, and `db push` would drop them instead. Take a backup first (Supabase → Database → Backups). The migration also deletes picks made by people who aren't members of the circle, and normalises circle seasons to a year (e.g. "IPL 2026" → "2026").

For deeper technical notes, explore the codebase and `package.json` scripts.
