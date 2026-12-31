/**
 * Live scores and results for a stored match, from whichever provider its id came from:
 * CricAPI ids are GUIDs, Cricbuzz (RapidAPI) ids are numeric.
 */
import { fetchCricApiCompletedMatches, fetchCricApiMatchLive, isCricApiId } from "@/lib/cricapi";
import {
  fetchRapidApiCompletedMatches,
  fetchRapidApiMatchLive,
  fetchRapidApiScoreboard,
} from "@/lib/ipl-rapidapi";

export type LivePayload = { scoreboard: unknown | null; commentary: unknown | null };

export function fetchMatchLive(iplMatchId: string): Promise<LivePayload> {
  return isCricApiId(iplMatchId) ? fetchCricApiMatchLive(iplMatchId) : fetchRapidApiMatchLive(iplMatchId);
}

/** Scorecard only, for the results job (CricAPI's match_info is its scorecard). */
export async function fetchMatchScoreboard(iplMatchId: string): Promise<unknown | null> {
  if (isCricApiId(iplMatchId)) return (await fetchCricApiMatchLive(iplMatchId)).scoreboard;
  return fetchRapidApiScoreboard(iplMatchId);
}

/**
 * Seconds a live payload is shared by every viewer before the API is asked again.
 * Each refresh costs two Cricbuzz calls (scorecard + commentary), so 60 s is about 480
 * calls for a 4-hour match; CricAPI's free plan has 100 calls a day, so it refreshes
 * every 5 minutes. LIVE_SCORE_CACHE_SECONDS overrides the Cricbuzz value.
 */
export function liveCacheSeconds(iplMatchId: string): number {
  if (isCricApiId(iplMatchId)) return 300;
  const fromEnv = Number(process.env.LIVE_SCORE_CACHE_SECONDS);
  return Number.isFinite(fromEnv) && fromEnv >= 10 ? Math.floor(fromEnv) : 60;
}

/** Result lines of finished matches, keyed by provider match id, from the stored ids' providers. */
export async function fetchCompletedMatches(
  iplMatchIds: string[]
): Promise<Array<{ matchId: string; winnerTeamName: string }>> {
  const wantCricApi = iplMatchIds.some(isCricApiId);
  const wantRapid = iplMatchIds.some((id) => !isCricApiId(id));
  const [cricapi, rapid] = await Promise.all([
    wantCricApi ? fetchCricApiCompletedMatches().catch(warnEmpty("CricAPI")) : [],
    wantRapid ? fetchRapidApiCompletedMatches().catch(warnEmpty("RapidAPI")) : [],
  ]);
  return [...rapid, ...cricapi];
}

function warnEmpty(source: string) {
  return (e: unknown) => {
    console.warn(`[match-feed] ${source} results lookup failed:`, e instanceof Error ? e.message : e);
    return [];
  };
}
