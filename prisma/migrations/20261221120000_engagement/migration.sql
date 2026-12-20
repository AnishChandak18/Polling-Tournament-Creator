-- Step 3: scoring bonuses, weekly double-up, pick reminders.
--
-- Adds columns and the PushSubscription table only; no data is changed. Existing scores
-- are brought up to the new rules (underdog, streak and double-up bonuses) by the daily
-- full sync (`/api/cron/sync?job=all`), which rescores every circle. Run it once by hand
-- after deploying (GitHub → Actions → Sync matches → Run workflow → all).
--
-- Run with `npm run db:deploy`, then `npm run db:secure`.

-- AlterTable
ALTER TABLE "TournamentMember" ADD COLUMN     "bonusPoints" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "correctPicks" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Match" ADD COLUMN     "reminderSentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Vote" ADD COLUMN     "doubled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "PushSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

-- CreateIndex
CREATE INDEX "PushSubscription_userId_idx" ON "PushSubscription"("userId");

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Push endpoints and keys are private. Turn row-level security on here (not only in
-- rls_policies.sql) so the table is never readable through Supabase's public API, even
-- before `db:secure` runs. No policies: only the app (via Prisma) uses this table.
ALTER TABLE "PushSubscription" ENABLE ROW LEVEL SECURITY;
