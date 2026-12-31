import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUserOrThrow } from "@/lib/currentUser";
import { HttpError, toErrorResponse } from "@/services/server/api/errors";
import { getTournamentWithMatchesForUser } from "@/services/server/tournaments";
import { getUserPointsChipTotal } from "@/services/server/user-stats";

function isKickoffPast(matchDate: Date) {
  return matchDate.getTime() < Date.now();
}

/** Completed / past matches of the circle's season with the user's pick in this circle. Results come from the scheduled sync. */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUserOrThrow();
    const { id: tournamentId } = await params;

    const [tournament, totalPoints] = await Promise.all([
      getTournamentWithMatchesForUser(tournamentId, user.id),
      getUserPointsChipTotal(user.id),
    ]);
    if (!tournament) {
      throw new HttpError("Not found", 404);
    }

    const historyMatches = tournament.matches.filter(
      (m) =>
        m.status === "COMPLETED" ||
        m.status === "NO_RESULT" ||
        (m.status === "UPCOMING" && isKickoffPast(m.matchDate))
    );
    const hasLive = tournament.matches.some((m) => m.status === "LIVE");

    return NextResponse.json({
      tournament: {
        id: tournament.id,
        name: tournament.name,
        season: tournament.season,
      },
      points: totalPoints,
      hasLive,
      matches: historyMatches.map((m) => ({
        id: m.id,
        team1: m.team1,
        team2: m.team2,
        matchDate: m.matchDate.toISOString(),
        venue: m.venue,
        status: m.status,
        winnerTeam: m.winnerTeam,
        displayMeta: m.displayMeta,
        userVote: m.votes?.[0]?.teamVoted ?? null,
        userDoubled: m.votes?.[0]?.doubled ?? false,
        pickSplit: m.pickSplit,
      })),
    });
  } catch (error: unknown) {
    return toErrorResponse(error);
  }
}
