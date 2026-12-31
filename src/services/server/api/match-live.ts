import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUserOrThrow } from "@/lib/currentUser";
import { HttpError } from "@/services/server/api/errors";
import { fetchRapidApiMatchLive } from "@/lib/ipl-rapidapi";
import { isLocalDevMode } from "@/lib/local-dev";

/** Offline stand-in for the cricket API live payload in local dev mode. */
function mockLivePayload(team1: string, team2: string, matchDate: Date) {
  const minutes = Math.max(0, Math.floor((Date.now() - matchDate.getTime()) / 60_000));
  const overs = Math.min(20, Math.floor(minutes / 4));
  const runs = overs * 8 + (minutes % 7);
  const wickets = Math.min(9, Math.floor(overs / 4));
  return {
    // Same shape as the Cricbuzz `scard` response, so the Live Arena parser is exercised.
    scoreboard: {
      status: `${team1} batting (local mock score)`,
      scoreCard: [
        {
          inningsId: 1,
          batTeamDetails: { batTeamName: team1 },
          scoreDetails: { runs, wickets, overs },
        },
      ],
    },
    // Same shape as the Cricbuzz `comm` response, including the `miniscore` the crease,
    // bowler and pace panels read.
    commentary: {
      commentaryList: [
        { commText: `Local mock: ${team1} batting, over ${overs}.`, overNumber: overs },
        { commText: "This feed is generated locally; no cricket API is called in local dev mode." },
      ],
      miniscore: {
        batsmanStriker: { batName: "Mock Batter 1", batRuns: 20 + (minutes % 40), batBalls: 14 + (minutes % 25), batFours: 3, batSixes: 1 },
        batsmanNonStriker: { batName: "Mock Batter 2", batRuns: 8 + (minutes % 15), batBalls: 9 + (minutes % 12), batFours: 1, batSixes: 0 },
        bowlerStriker: { bowlName: `${team2} Mock Bowler`, bowlOvs: Math.min(4, overs % 5), bowlMaidens: 0, bowlRuns: 22, bowlWkts: 1 },
        currentRunRate: overs > 0 ? Number((runs / overs).toFixed(2)) : 0,
        partnerShip: { runs: 30 + (minutes % 20), balls: 22 + (minutes % 10) },
        recentOvsStats: "... 1 0 4 1 W 2 | 6 1",
        lastWicket: "Mock Opener c Keeper b Bowler 21(15)",
      },
    },
  };
}

/**
 * Seconds a live payload is shared by every viewer before the API is asked again. Each
 * refresh costs two calls (scorecard + commentary), so 60 s is about 480 calls for a
 * 4-hour match. LIVE_SCORE_CACHE_SECONDS overrides it (minimum 10).
 */
function liveCacheSeconds(): number {
  const fromEnv = Number(process.env.LIVE_SCORE_CACHE_SECONDS);
  return Number.isFinite(fromEnv) && fromEnv >= 10 ? Math.floor(fromEnv) : 60;
}

/** Finished matches change rarely; keep their final scorecard longer. */
const FINISHED_CACHE_SECONDS = 600;

/**
 * One API call per match per cache window, shared by every viewer (Next's data cache is
 * shared across server instances on Vercel). The key includes the window so a finished
 * match isn't served from the short live cache entry or vice versa.
 */
function cachedLivePayload(iplMatchId: string, isLive: boolean) {
  const seconds = isLive ? liveCacheSeconds() : FINISHED_CACHE_SECONDS;
  return unstable_cache(() => fetchRapidApiMatchLive(iplMatchId), ["match-live", iplMatchId, String(seconds)], {
    revalidate: seconds,
  })();
}

export async function getLiveMatchForCurrentUser(matchId: string) {
  const user = await getCurrentUserOrThrow();

  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: {
      id: true,
      iplMatchId: true,
      season: true,
      team1: true,
      team2: true,
      status: true,
      matchDate: true,
      venue: true,
    },
  });

  // Visible to users with a circle in the match's season (keeps the API quota for players).
  const inSeason = match
    ? await prisma.tournament.findFirst({
        where: {
          season: match.season,
          OR: [{ ownerId: user.id }, { members: { some: { userId: user.id } } }],
        },
        select: { id: true },
      })
    : null;
  if (!match || !inSeason) throw new HttpError("Match not found", 404);

  const { season: _season, ...publicMatch } = match;

  if (isLocalDevMode()) {
    return { match: publicMatch, live: mockLivePayload(match.team1, match.team2, match.matchDate) };
  }

  // Nothing to fetch before the start, or without an API id.
  if (!match.iplMatchId || match.status === "UPCOMING") {
    return { match: publicMatch, live: { scoreboard: null, commentary: null } };
  }

  const live = await cachedLivePayload(match.iplMatchId, match.status === "LIVE");
  return { match: publicMatch, live };
}
