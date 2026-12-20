# Stadium Pulse

**Stadium Pulse** is a social IPL prediction experience: create private circles with friends, cast your picks on match day, and climb the leaderboard—for bragging rights only. No money, no stakes—just the fun of calling the game.

## What you can do

- **Circles** — Create or join a private group and compete on your own leaderboard.
- **Predictions** — Vote on matches when voting opens on match day.
- **Rankings** — See how you stack up in each circle and chase the top spot.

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

Each circle has 18 matches with dates relative to when you seeded: 10 finished (one washed out, with no result), 1 live, 1 starting in 20 minutes (voting already closed), 1 starting in 3 hours (voting open) and 5 in the coming days. Join codes are `OFFICE27`, `FAMILY27` and `RIVALS27`. Run `npm run db:local:reset` any time to get fresh data with current dates.

**What's different in local mode:**
- Sign-up, password reset and Google sign-in are replaced by the picker.
- No cricket API is called: the seeded matches are the fixture list, and the live page shows a generated mock score.

**Other commands:** `npm run db:local:studio` (browse the data), `npm run db:local:down` (stop Postgres), `npm run db:local:wipe` (stop it and delete all local data).

**Safety:** local mode turns on only when all three hold: `next dev` (never in a production build), `LOCAL_DEV_MODE=1`, and a `DATABASE_URL` on localhost. The `db:local:*` scripts read only `.env.localdev` and refuse to run if it points anywhere but localhost, so they can't touch your Supabase database. `npm run dev` still uses `.env.local` and Supabase as before.

For deeper technical notes, explore the codebase and `package.json` scripts.
