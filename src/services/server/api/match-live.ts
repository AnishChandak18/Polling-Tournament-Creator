import { prisma } from "@/lib/prisma";
import { getCurrentUserOrThrow } from "@/lib/currentUser";
import { HttpError } from "@/services/server/api/errors";
import { fetchRapidApiMatchLive } from "@/lib/ipl-rapidapi";
import { isLocalDevMode } from "@/lib/local-dev";

/** Offline stand-in for the RapidAPI live payload in local dev mode. */
function mockLivePayload(team1: string, team2: string, matchDate: Date) {
  const minutes = Math.max(0, Math.floor((Date.now() - matchDate.getTime()) / 60_000));
  const overs = Math.min(20, Math.floor(minutes / 4));
  const runs = overs * 8 + (minutes % 7);
  const wickets = Math.min(9, Math.floor(overs / 4));
  return {
    scoreboard: { status: `${team1} ${runs}/${wickets} (${overs} ov) vs ${team2} (local mock score)` },
    commentary: {
      commentaryList: [
        { commText: `Local mock: ${team1} batting, over ${overs}.` },
        { commText: "This feed is generated locally; no cricket API is called in local dev mode." },
      ],
    },
  };
}

export async function getLiveMatchForCurrentUser(matchId: string) {
  const user = await getCurrentUserOrThrow();

  const match = await prisma.match.findFirst({
    where: {
      id: matchId,
      tournament: {
        OR: [{ ownerId: user.id }, { members: { some: { userId: user.id } } }],
      },
    },
    select: {
      id: true,
      iplMatchId: true,
      team1: true,
      team2: true,
      status: true,
      matchDate: true,
      venue: true,
    },
  });

  if (!match) throw new HttpError("Match not found", 404);

  if (isLocalDevMode()) {
    return { match, live: mockLivePayload(match.team1, match.team2, match.matchDate) };
  }

  if (!match.iplMatchId) {
    return {
      match,
      live: {
        scoreboard: null,
        commentary: null,
      },
    };
  }

  const live = await fetchRapidApiMatchLive(match.iplMatchId);
  return { match, live };
}

