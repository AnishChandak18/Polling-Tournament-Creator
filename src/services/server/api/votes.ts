import { prisma } from "@/lib/prisma";
import { canVoteOnMatch } from "@/lib/vote-window";
import { getCurrentUserOrThrow } from "@/lib/currentUser";
import { HttpError } from "@/services/server/api/errors";

export async function createVoteForCurrentUser(input: {
  tournamentId?: string;
  matchId?: string;
  teamVoted?: string;
}) {
  const user = await getCurrentUserOrThrow();
  const { tournamentId, matchId, teamVoted } = input;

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

  const vote = await prisma.vote.upsert({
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
    },
    update: {
      teamVoted,
    },
    select: { id: true },
  });

  return { voteId: vote.id };
}
