import { prisma } from "@/lib/prisma";
import { canVoteOnMatch } from "@/lib/vote-window";
import { getCurrentUserOrThrow } from "@/lib/currentUser";
import { HttpError } from "@/services/server/api/errors";
import { doubleWeekKey } from "@/lib/scoring";

export async function createVoteForCurrentUser(input: {
  tournamentId?: string;
  matchId?: string;
  teamVoted?: string;
  /** Set or clear this pick's weekly double-up; omit to leave it as it is. */
  doubled?: boolean;
}) {
  const user = await getCurrentUserOrThrow();
  const { tournamentId, matchId, teamVoted, doubled } = input;

  if (!tournamentId || !matchId || !teamVoted) {
    throw new HttpError("tournamentId, matchId and teamVoted are required", 400);
  }

  // Picks are per circle. Only members (or the owner) of the circle may pick, and only on
  // a match of the circle's season. Anything else is the same 404 as a missing match, so
  // circle and match ids can't be probed.
  const circle = await prisma.tournament.findFirst({
    where: {
      id: tournamentId,
      OR: [{ ownerId: user.id }, { members: { some: { userId: user.id } } }],
    },
    select: { id: true, season: true },
  });
  const match = circle
    ? await prisma.match.findFirst({
        where: { id: matchId, season: circle.season },
        select: { id: true, status: true, matchDate: true, team1: true, team2: true },
      })
    : null;
  if (!circle || !match) {
    throw new HttpError("Match not found", 404);
  }

  if (!canVoteOnMatch(match.matchDate, match.status)) {
    throw new HttpError("Voting closed — picks lock 30 minutes before scheduled kickoff", 400);
  }

  if (![match.team1, match.team2].includes(teamVoted)) {
    throw new HttpError("Invalid team selection", 400);
  }

  if (doubled !== undefined && typeof doubled !== "boolean") {
    throw new HttpError("doubled must be true or false", 400);
  }

  // One double per week per circle. Moving it to another match is allowed while the
  // earlier match is still open; once that match has locked, the week's double is used.
  let releaseDoubleOn: string[] = [];
  if (doubled) {
    const week = doubleWeekKey(match.matchDate);
    const others = await prisma.vote.findMany({
      where: { tournamentId: circle.id, userId: user.id, doubled: true, matchId: { not: match.id } },
      select: { id: true, match: { select: { matchDate: true, status: true, team1: true, team2: true } } },
    });
    const sameWeek = others.filter((o) => doubleWeekKey(o.match.matchDate) === week);
    const locked = sameWeek.find((o) => !canVoteOnMatch(o.match.matchDate, o.match.status));
    if (locked) {
      throw new HttpError(
        `You've already used this week's double on ${locked.match.team1} vs ${locked.match.team2}`,
        409
      );
    }
    releaseDoubleOn = sameWeek.map((o) => o.id);
  }

  const upsert = prisma.vote.upsert({
    where: {
      tournamentId_matchId_userId: {
        tournamentId: circle.id,
        matchId: match.id,
        userId: user.id,
      },
    },
    create: {
      tournamentId: circle.id,
      matchId: match.id,
      userId: user.id,
      teamVoted,
      doubled: doubled ?? false,
    },
    update: {
      teamVoted,
      ...(doubled === undefined ? {} : { doubled }),
    },
    select: { id: true, doubled: true },
  });

  const vote = releaseDoubleOn.length
    ? (
        await prisma.$transaction([
          prisma.vote.updateMany({ where: { id: { in: releaseDoubleOn } }, data: { doubled: false } }),
          upsert,
        ])
      )[1]
    : await upsert;

  return { voteId: vote.id, doubled: vote.doubled, movedDouble: releaseDoubleOn.length > 0 };
}
