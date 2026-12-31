import type { MatchStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { canVoteOnMatch } from "@/lib/vote-window";
import type { PickSplit } from "@/lib/scoring";
import { DatabaseUnavailableError, isPrismaDbUnavailableError } from "@/lib/prisma-errors";

const memberOrOwner = (userId: string) => ({
  OR: [{ ownerId: userId }, { members: { some: { userId } } }],
});

type NextMatch = {
  id: string;
  team1: string;
  team2: string;
  matchDate: Date;
  status: MatchStatus;
};

/** Next upcoming or live match of each season, keyed by season. */
async function nextMatchBySeason(seasons: string[]): Promise<Map<string, NextMatch>> {
  const out = new Map<string, NextMatch>();
  for (const season of [...new Set(seasons)]) {
    const match = await prisma.match.findFirst({
      where: { season, status: { in: ["UPCOMING", "LIVE"] } },
      orderBy: { matchDate: "asc" },
      select: { id: true, team1: true, team2: true, matchDate: true, status: true },
    });
    if (match) out.set(season, match);
  }
  return out;
}

export async function listUserTournaments(
  userId: string,
  options?: { take?: number; includeUpcomingMatch?: boolean }
) {
  const tournaments = await prisma.tournament.findMany({
    where: memberOrOwner(userId),
    orderBy: { createdAt: "desc" },
    take: options?.take,
    select: {
      id: true,
      name: true,
      season: true,
      type: true,
      status: true,
      ownerId: true,
      createdAt: true,
    },
  });

  // `matches` keeps the shape callers used before matches were shared: [next] or [].
  const next = options?.includeUpcomingMatch
    ? await nextMatchBySeason(tournaments.map((t) => t.season))
    : new Map<string, NextMatch>();
  return tournaments.map((t) => {
    const match = next.get(t.season);
    return { ...t, matches: match ? [match] : [] };
  });
}

export async function getTournamentForUser(
  tournamentId: string,
  userId: string
) {
  return prisma.tournament.findFirst({
    where: { id: tournamentId, ...memberOrOwner(userId) },
    select: { id: true, name: true },
  });
}

/**
 * How the circle split its picks on each match, for matches whose voting has locked.
 * Open matches are left out on purpose: the split must not be visible while people can
 * still pick (it would also give away who the underdog is).
 */
async function getLockedPickSplits(
  tournamentId: string,
  matches: readonly { id: string; matchDate: Date; status: string }[]
): Promise<Map<string, PickSplit>> {
  const lockedIds = matches.filter((m) => !canVoteOnMatch(m.matchDate, m.status)).map((m) => m.id);
  const splits = new Map<string, PickSplit>();
  if (lockedIds.length === 0) return splits;

  const rows = await prisma.vote.groupBy({
    by: ["matchId", "teamVoted"],
    where: { tournamentId, matchId: { in: lockedIds } },
    _count: { _all: true },
  });
  for (const r of rows) {
    const split = splits.get(r.matchId) ?? { total: 0, byTeam: {} };
    split.byTeam[r.teamVoted] = r._count._all;
    split.total += r._count._all;
    splits.set(r.matchId, split);
  }
  return splits;
}

/**
 * A circle with its season's matches, each carrying the user's pick in THIS circle
 * (`votes` is [] or [pick]) and, once voting has locked, the circle's pick split.
 * Null when the user isn't a member or the owner.
 */
export async function getTournamentWithMatchesForUser(
  tournamentId: string,
  userId: string
) {
  try {
    const tournament = await prisma.tournament.findFirst({
      where: { id: tournamentId, ...memberOrOwner(userId) },
      select: { id: true, name: true, season: true, ownerId: true },
    });
    if (!tournament) return null;

    const matches = await prisma.match.findMany({
      where: { season: tournament.season },
      orderBy: { matchDate: "asc" },
      select: {
        id: true,
        matchDate: true,
        venue: true,
        team1: true,
        team2: true,
        displayMeta: true,
        status: true,
        winnerTeam: true,
        votes: {
          where: { userId, tournamentId: tournament.id },
          select: { teamVoted: true, doubled: true },
        },
      },
    });

    const splits = await getLockedPickSplits(tournament.id, matches);
    return {
      ...tournament,
      matches: matches.map((m) => ({ ...m, pickSplit: splits.get(m.id) ?? null })),
    };
  } catch (e) {
    if (isPrismaDbUnavailableError(e)) {
      throw new DatabaseUnavailableError();
    }
    throw e;
  }
}

/** A circle of the user's whose season has a LIVE match (for global "live arena" links). */
export async function getLiveArenaTargetForUser(userId: string) {
  const circles = await prisma.tournament.findMany({
    where: memberOrOwner(userId),
    orderBy: { createdAt: "asc" },
    select: { id: true, season: true },
  });
  if (circles.length === 0) return null;

  const live = await prisma.match.findFirst({
    where: { status: "LIVE", season: { in: [...new Set(circles.map((c) => c.season))] } },
    orderBy: { matchDate: "asc" },
    select: { season: true },
  });
  const circle = live ? circles.find((c) => c.season === live.season) : null;
  return circle ? { tournamentId: circle.id } : null;
}

export async function getTournamentMemberCount(tournamentId: string) {
  return prisma.tournamentMember.count({ where: { tournamentId } });
}

export async function getTournamentLeaderboardForUser(
  tournamentId: string,
  userId: string
) {
  const tournament = await getTournamentForUser(tournamentId, userId);
  if (!tournament) return null;

  const leaderboard = await prisma.tournamentMember.findMany({
    where: { tournamentId: tournament.id },
    orderBy: [{ score: "desc" }, { createdAt: "asc" }],
    select: {
      userId: true,
      score: true,
      correctPicks: true,
      bonusPoints: true,
      user: { select: { name: true, username: true, avatarUrl: true } },
    },
  });

  return { tournament, leaderboard };
}
