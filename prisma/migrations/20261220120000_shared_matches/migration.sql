-- Shared matches: one "Match" row per real IPL fixture, used by every circle.
--
-- Before: every circle (Tournament) had its own copy of each fixture, and a vote
-- pointed at the circle's copy. After: matches are shared and tagged with a season;
-- each vote records its circle (Vote.tournamentId), so picks stay per circle.
--
-- Data handling:
--   * Copies of the same fixture (same iplMatchId; or same kickoff + teams when it has
--     no iplMatchId) are merged into one row; their votes move onto it.
--   * If copies disagree on the winner (e.g. an owner override in one circle), the
--     winner most copies agree on is kept (ties: the most recently updated).
--   * Votes by users who are neither a member nor the owner of the circle are removed
--     (they could only exist from the old missing membership check, and never scored).
--   * Every circle's scores are recalculated at the end.
--
-- Run it with `npm run db:deploy` (prisma migrate deploy), then `npm run db:secure`.
-- Do NOT use `db push` for this change: push would drop Match.tournamentId without
-- moving the votes.

-- Access rules (prisma/sql/rls_policies.sql) that read Match."tournamentId" would block
-- dropping that column. Drop them here; re-run `npm run db:secure` afterwards to install
-- the updated rules. Until then these tables deny all access through Supabase's REST API
-- (the app itself uses Prisma and is unaffected).
DROP POLICY IF EXISTS match_select_member_or_owner ON "Match";
DROP POLICY IF EXISTS match_update_owner ON "Match";
DROP POLICY IF EXISTS vote_select_member_or_owner ON "Vote";
DROP POLICY IF EXISTS vote_insert_self_member ON "Vote";

-- New status for washed-out / abandoned matches.
ALTER TYPE "MatchStatus" ADD VALUE IF NOT EXISTS 'NO_RESULT';

-- 1. Votes remember their circle.
ALTER TABLE "Vote" ADD COLUMN "tournamentId" TEXT;
UPDATE "Vote" v SET "tournamentId" = m."tournamentId" FROM "Match" m WHERE m.id = v."matchId";
ALTER TABLE "Vote" ALTER COLUMN "tournamentId" SET NOT NULL;

-- The old one-vote-per-match rule would block moving several circles' votes onto one match.
DROP INDEX IF EXISTS "Vote_matchId_userId_key";

-- 2. Matches get a season (calendar year of the match; the IPL never spans New Year).
ALTER TABLE "Match" ADD COLUMN "season" TEXT;
UPDATE "Match" SET "season" = to_char("matchDate", 'YYYY');
ALTER TABLE "Match" ALTER COLUMN "season" SET NOT NULL;

-- 3. Merge per-circle copies into one row per fixture.
CREATE TEMP TABLE match_key ON COMMIT DROP AS
SELECT
  id,
  COALESCE("iplMatchId", 'nokey:' || to_char("matchDate", 'YYYYMMDDHH24MI') || ':' || "team1" || ':' || "team2") AS k,
  "winnerTeam",
  "createdAt",
  "updatedAt"
FROM "Match";

-- The row to keep: prefer one with a winner, then the oldest.
CREATE TEMP TABLE match_keep ON COMMIT DROP AS
SELECT DISTINCT ON (k) k, id AS keep_id
FROM match_key
ORDER BY k, ("winnerTeam" IS NULL), "createdAt", id;

-- The winner most copies agree on.
CREATE TEMP TABLE match_consensus ON COMMIT DROP AS
SELECT DISTINCT ON (k) k, "winnerTeam"
FROM (
  SELECT k, "winnerTeam", count(*) AS n, max("updatedAt") AS last_update
  FROM match_key
  WHERE "winnerTeam" IS NOT NULL
  GROUP BY k, "winnerTeam"
) w
ORDER BY k, n DESC, last_update DESC;

UPDATE "Match" m
SET "winnerTeam" = c."winnerTeam", "status" = 'COMPLETED'
FROM match_keep mk
JOIN match_consensus c ON c.k = mk.k
WHERE m.id = mk.keep_id;

-- Move votes from the copies onto the kept row.
UPDATE "Vote" v
SET "matchId" = mk.keep_id
FROM match_key k
JOIN match_keep mk ON mk.k = k.k
WHERE v."matchId" = k.id AND k.id <> mk.keep_id;

-- Safety net: if one circle somehow had two copies of a fixture, keep the newest pick.
DELETE FROM "Vote" a
USING "Vote" b
WHERE a."tournamentId" = b."tournamentId"
  AND a."matchId" = b."matchId"
  AND a."userId" = b."userId"
  AND (a."createdAt" < b."createdAt" OR (a."createdAt" = b."createdAt" AND a.id < b.id));

DELETE FROM "Match" m
USING match_key k
JOIN match_keep mk ON mk.k = k.k
WHERE m.id = k.id AND k.id <> mk.keep_id;

-- 4. Matches no longer belong to a circle (drops its FK and indexes with it).
ALTER TABLE "Match" DROP COLUMN "tournamentId";

CREATE UNIQUE INDEX "Match_iplMatchId_key" ON "Match"("iplMatchId");
CREATE INDEX "Match_season_matchDate_idx" ON "Match"("season", "matchDate");
CREATE INDEX "Match_status_matchDate_idx" ON "Match"("status", "matchDate");

-- 5. Remove votes from non-members, then add the per-circle vote rules.
DELETE FROM "Vote" v
WHERE NOT EXISTS (
  SELECT 1 FROM "TournamentMember" tm
  WHERE tm."tournamentId" = v."tournamentId" AND tm."userId" = v."userId"
)
AND NOT EXISTS (
  SELECT 1 FROM "Tournament" t
  WHERE t.id = v."tournamentId" AND t."ownerId" = v."userId"
);

CREATE UNIQUE INDEX "Vote_tournamentId_matchId_userId_key" ON "Vote"("tournamentId", "matchId", "userId");
CREATE INDEX "Vote_matchId_idx" ON "Vote"("matchId");
ALTER TABLE "Vote"
  ADD CONSTRAINT "Vote_tournamentId_fkey"
  FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 6. Circle seasons are matched against Match.season, so normalise them to a year.
UPDATE "Tournament"
SET "season" = substring("season" FROM '(\d{4})')
WHERE "season" !~ '^\d{4}$' AND "season" ~ '\d{4}';

-- 7. Fixture sync is a scheduled job now, not per user.
ALTER TABLE "User" DROP COLUMN IF EXISTS "lastFixtureSyncAt";

-- 8. Recalculate every circle's scores against the merged results.
UPDATE "TournamentMember" tm
SET "score" = COALESCE((
  SELECT count(*)
  FROM "Vote" v
  JOIN "Match" m ON m.id = v."matchId"
  WHERE v."tournamentId" = tm."tournamentId"
    AND v."userId" = tm."userId"
    AND m."winnerTeam" IS NOT NULL
    AND v."teamVoted" = m."winnerTeam"
), 0);
