import { Prisma, type MatchStatus, type TournamentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendPickReminders } from "@/services/server/reminders";
import { fetchIplFixtures } from "@/lib/ipl";
import type { IplFixture } from "@/lib/ipl";
import { fetchCompletedMatches, fetchMatchScoreboard } from "@/lib/match-feed";
import { isCricApiId } from "@/lib/cricapi";
import { recalculateTournamentScores } from "@/lib/leaderboard";
import {
  MATCH_ASSUMED_DURATION_MS,
  RESULT_LOOKUP_WINDOW_MS,
  inferWinnerFromScoreboard,
  isNoResultScoreboard,
  isNoResultText,
  matchTeamName,
  nextMatchStatus,
} from "@/lib/match-result";
import { isLocalDevMode } from "@/lib/local-dev";

/**
 * Scheduled sync (run by /api/cron/sync, never during page loads):
 *   - fixtures: fetch the IPL schedule once and upsert one shared Match row per fixture.
 *   - results:  move matches through UPCOMING → LIVE → COMPLETED by the clock, look up
 *               winners for recently finished matches, mark washed-out ones NO_RESULT,
 *               and rescore the circles that picked on them.
 *
 * Local dev mode never calls the cricket APIs: only the clock-based status step runs.
 */

/** Calendar year of the match, used as its IPL season (the IPL never spans New Year). */
export function seasonOf(matchDate: Date): string {
  return String(matchDate.getUTCFullYear());
}

function fixtureData(fx: IplFixture) {
  return {
    season: seasonOf(fx.matchDate),
    matchDate: fx.matchDate,
    venue: fx.venue ?? null,
    team1: fx.team1,
    team2: fx.team2,
    displayMeta: fx.displayMeta != null ? (fx.displayMeta as Prisma.InputJsonValue) : Prisma.JsonNull,
  };
}

/**
 * Refuses a schedule whose ids come from a different provider than the matches already
 * stored for those seasons (Cricbuzz ids are numeric, CricAPI ids are GUIDs). Upserting
 * it would list every match twice and split the picks between the copies.
 */
function providerOf(iplMatchId: string): "cricapi" | "cricbuzz" | null {
  if (isCricApiId(iplMatchId)) return "cricapi";
  return /^\d+$/.test(iplMatchId) ? "cricbuzz" : null;
}

async function assertSameProvider(fixtures: IplFixture[]): Promise<void> {
  if (fixtures.length === 0) return;
  const incoming = providerOf(fixtures[0].iplMatchId);
  const seasons = [...new Set(fixtures.map((fx) => seasonOf(fx.matchDate)))];
  const stored = await prisma.match.findMany({
    where: { season: { in: seasons }, iplMatchId: { not: null } },
    select: { iplMatchId: true },
  });
  const other = stored.filter((m) => {
    const p = m.iplMatchId ? providerOf(m.iplMatchId) : null;
    return p !== null && p !== incoming;
  });
  if (other.length > 0) {
    throw new Error(
      `Season ${seasons.join(", ")} already has ${other.length} matches from the other cricket API; ` +
        "keep the provider it was synced with (RAPIDAPI_KEY or CRICAPI_API_KEY) for the rest of the season"
    );
  }
}

/** Upserts the IPL schedule into the shared Match table, a few rows at a time. */
export async function syncFixtures(): Promise<{ fixtures: number; skipped?: string }> {
  if (isLocalDevMode()) return { fixtures: 0, skipped: "local dev mode (offline)" };

  const fixtures = await fetchIplFixtures();
  await assertSameProvider(fixtures);
  const batch = 10; // bounded concurrency: never more than a handful of DB connections
  for (let i = 0; i < fixtures.length; i += batch) {
    await Promise.all(
      fixtures.slice(i, i + batch).map((fx) =>
        prisma.match.upsert({
          where: { iplMatchId: fx.iplMatchId },
          create: { iplMatchId: fx.iplMatchId, ...fixtureData(fx) },
          update: fixtureData(fx),
          select: { id: true },
        })
      )
    );
  }
  return { fixtures: fixtures.length };
}

/** Clock-based status for matches that have started and are not decided yet. */
async function reconcileStatuses(nowMs: number): Promise<number> {
  const candidates = await prisma.match.findMany({
    where: {
      winnerTeam: null,
      status: { in: ["UPCOMING", "LIVE"] },
      matchDate: { lte: new Date(nowMs) },
    },
    select: { id: true, matchDate: true, status: true, winnerTeam: true },
  });

  let changed = 0;
  for (const m of candidates) {
    const next = nextMatchStatus(m, nowMs);
    if (next === m.status) continue;
    await prisma.match.update({ where: { id: m.id }, data: { status: next } });
    changed += 1;
  }
  return changed;
}

type Outcome = { kind: "winner"; team: string } | { kind: "no_result" } | { kind: "unknown" };

async function lookUpOutcome(
  match: { iplMatchId: string; team1: string; team2: string },
  scheduleResultById: Map<string, string>
): Promise<Outcome> {
  const scheduleText = scheduleResultById.get(match.iplMatchId);
  if (scheduleText) {
    const team = matchTeamName(scheduleText, match.team1, match.team2);
    if (team) return { kind: "winner", team };
    if (isNoResultText(scheduleText)) return { kind: "no_result" };
  }

  // One scoreboard call per match per run; the next scheduled run retries.
  const scoreboard = await fetchMatchScoreboard(match.iplMatchId).catch(() => null);
  const team = inferWinnerFromScoreboard(scoreboard, match.team1, match.team2);
  if (team) return { kind: "winner", team };
  if (isNoResultScoreboard(scoreboard)) return { kind: "no_result" };
  return { kind: "unknown" };
}

/**
 * Looks up results for matches that finished within the last few days and have no winner.
 * Older ones are left alone, so a match the API never resolves is not retried forever.
 * Makes no API call when nothing is pending.
 */
async function resolveResults(nowMs: number): Promise<{ resolved: string[]; noResult: string[] }> {
  const pending = await prisma.match.findMany({
    where: {
      status: "COMPLETED",
      winnerTeam: null,
      iplMatchId: { not: null },
      matchDate: { gte: new Date(nowMs - MATCH_ASSUMED_DURATION_MS - RESULT_LOOKUP_WINDOW_MS) },
    },
    select: { id: true, iplMatchId: true, team1: true, team2: true },
    orderBy: { matchDate: "desc" },
    take: 10,
  });
  if (pending.length === 0) return { resolved: [], noResult: [] };

  const fromSchedule = await fetchCompletedMatches(
    pending.flatMap((m) => (m.iplMatchId ? [m.iplMatchId] : []))
  ).catch(() => []);
  const scheduleResultById = new Map(fromSchedule.map((m) => [String(m.matchId), m.winnerTeamName]));

  const resolved: string[] = [];
  const noResult: string[] = [];
  for (const m of pending) {
    if (!m.iplMatchId) continue;
    const outcome = await lookUpOutcome({ ...m, iplMatchId: m.iplMatchId }, scheduleResultById);
    if (outcome.kind === "winner") {
      await prisma.match.update({
        where: { id: m.id },
        data: { winnerTeam: outcome.team, status: "COMPLETED" },
      });
      resolved.push(m.id);
    } else if (outcome.kind === "no_result") {
      await prisma.match.update({ where: { id: m.id }, data: { status: "NO_RESULT" } });
      noResult.push(m.id);
    }
  }
  return { resolved, noResult };
}

/** Rescores every circle that has picks on the given matches. */
async function rescoreCirclesFor(matchIds: string[]): Promise<number> {
  if (matchIds.length === 0) return 0;
  const rows = await prisma.vote.findMany({
    where: { matchId: { in: matchIds } },
    distinct: ["tournamentId"],
    select: { tournamentId: true },
  });
  for (const r of rows) await recalculateTournamentScores(r.tournamentId);
  return rows.length;
}

/**
 * Rescores every circle. Results normally rescore only the circles that picked on the
 * matches that changed; this daily pass also picks up scoring-rule changes and any drift.
 */
export async function rescoreAllCircles(): Promise<number> {
  const circles = await prisma.tournament.findMany({ select: { id: true } });
  for (const c of circles) await recalculateTournamentScores(c.id);
  return circles.length;
}

/** Circle status follows its season's matches: all upcoming, all finished, or in between. */
async function updateCircleStatuses(): Promise<void> {
  const seasons = await prisma.tournament.findMany({ distinct: ["season"], select: { season: true } });
  for (const { season } of seasons) {
    const counts = await prisma.match.groupBy({
      by: ["status"],
      where: { season },
      _count: { _all: true },
    });
    if (counts.length === 0) continue;
    const total = counts.reduce((n, c) => n + c._count._all, 0);
    const count = (s: MatchStatus) => counts.find((c) => c.status === s)?._count._all ?? 0;
    const finished = count("COMPLETED") + count("NO_RESULT");

    let status: TournamentStatus = "ONGOING";
    if (finished === total) status = "COMPLETED";
    else if (count("UPCOMING") === total) status = "UPCOMING";

    await prisma.tournament.updateMany({ where: { season, NOT: { status } }, data: { status } });
  }
}

export async function syncResults(nowMs = Date.now()) {
  const statusChanges = await reconcileStatuses(nowMs);
  const { resolved, noResult } = isLocalDevMode()
    ? { resolved: [] as string[], noResult: [] as string[] }
    : await resolveResults(nowMs);
  const rescoredCircles = await rescoreCirclesFor([...resolved, ...noResult]);
  await updateCircleStatuses();
  return { statusChanges, resolved: resolved.length, noResult: noResult.length, rescoredCircles };
}

/**
 * - fixtures: refresh the schedule
 * - results: statuses, results and scores
 * - matchday: results, then "picks lock soon" reminders (the every-10-minutes job)
 * - all: everything
 */
export type SyncJob = "all" | "fixtures" | "results" | "matchday";
export const SYNC_JOBS: readonly SyncJob[] = ["all", "fixtures", "results", "matchday"];

export async function runScheduledSync(job: SyncJob = "all") {
  const fixtures = job === "fixtures" || job === "all" ? await syncFixtures() : null;
  const results = job === "fixtures" ? null : await syncResults();
  const reminders = job === "matchday" || job === "all" ? await sendPickReminders() : null;
  const rescoredAllCircles = job === "all" ? await rescoreAllCircles() : null;
  return { job, fixtures, results, reminders, rescoredAllCircles };
}
