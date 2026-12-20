import { fetchIplMatchInfosFromRapidApi, isRapidApiConfigured } from "@/lib/ipl-rapidapi";
import { fetchIplMatchesFromCricApi, isCricApiConfigured } from "@/lib/cricapi";
import type { MatchDisplayMeta } from "@/lib/match-display";

export type { MatchDisplayMeta } from "@/lib/match-display";

export type IplFixture = {
  iplMatchId: string;
  matchDate: Date;
  venue?: string | null;
  team1: string;
  team2: string;
  displayMeta?: MatchDisplayMeta | null;
};

type Json = Record<string, unknown>;

function str(v: unknown): string | null {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}

function obj(v: unknown): Json | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null;
}

/** Playoff slots are listed before the teams are known; they are synced once named. */
const PLACEHOLDER_TEAM = /^(tbc|tba|tbd)$/i;

function isRealTeam(name: string | null): name is string {
  return !!name && !PLACEHOLDER_TEAM.test(name);
}

/** Cricbuzz sends epoch milliseconds, usually as a string (`"1775052000000"`). */
function epochMs(v: unknown): Date | null {
  const s = str(v);
  if (!s || !/^\d{10,13}$/.test(s)) return null;
  const d = new Date(Number(s.length === 10 ? `${s}000` : s));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** CricAPI `dateTimeGMT` is UTC without a zone suffix ("2026-03-28T14:00:00"). */
function gmtDate(v: unknown): Date | null {
  const s = str(v);
  if (!s) return null;
  const d = new Date(/(z|[+-]\d{2}:?\d{2})$/i.test(s) ? s : `${s}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function compactMeta(meta: MatchDisplayMeta): MatchDisplayMeta | null {
  const entries = Object.entries(meta).filter(([, v]) => v != null && v !== "");
  return entries.length ? (Object.fromEntries(entries) as MatchDisplayMeta) : null;
}

/** A Cricbuzz `matchInfo` (from /series/v1/{id}) as a fixture; null when incomplete. */
export function fixtureFromCricbuzz(mi: Json): IplFixture | null {
  const team1 = obj(mi.team1);
  const team2 = obj(mi.team2);
  const venue = obj(mi.venueInfo);
  const iplMatchId = str(mi.matchId) ?? str(mi.id);
  const matchDate = epochMs(mi.startDate) ?? epochMs(mi.startTime);
  const name1 = str(team1?.teamName) ?? str(team1?.name);
  const name2 = str(team2?.teamName) ?? str(team2?.name);
  if (!iplMatchId || !matchDate || !isRealTeam(name1) || !isRealTeam(name2)) return null;

  return {
    iplMatchId,
    matchDate,
    team1: name1,
    team2: name2,
    venue: str(venue?.ground),
    displayMeta: compactMeta({
      matchDesc: str(mi.matchDesc),
      matchFormat: str(mi.matchFormat),
      seriesName: str(mi.seriesName),
      venueCity: str(venue?.city),
      venueCountry: str(venue?.country),
      timezone: str(venue?.timezone),
      team1Short: str(team1?.teamSName),
      team2Short: str(team2?.teamSName),
    }),
  };
}

/** A CricAPI `series_info` match row as a fixture; null when incomplete. */
export function fixtureFromCricApi(row: Json): IplFixture | null {
  const iplMatchId = str(row.id);
  const matchDate = gmtDate(row.dateTimeGMT);
  const teams = Array.isArray(row.teams) ? row.teams.map(str) : [];
  const [team1, team2] = teams;
  if (!iplMatchId || !matchDate || !isRealTeam(team1 ?? null) || !isRealTeam(team2 ?? null)) return null;

  const shortName = (team: string) => {
    const info = Array.isArray(row.teamInfo) ? row.teamInfo.map(obj) : [];
    return str(info.find((t) => str(t?.name) === team)?.shortname);
  };
  // "Mumbai Indians vs Chennai Super Kings, 3rd Match, Indian Premier League 2026"
  const matchDesc = str(row.name)?.split(",")[1]?.trim() ?? null;
  // "Wankhede Stadium, Mumbai"
  const [ground, city] = (str(row.venue) ?? "").split(",").map((s) => s.trim());

  return {
    iplMatchId,
    matchDate,
    team1: team1!,
    team2: team2!,
    venue: ground || null,
    displayMeta: compactMeta({
      matchDesc,
      matchFormat: str(row.matchType)?.toUpperCase() ?? null,
      seriesName: str(row.seriesName),
      venueCity: city || null,
      team1Short: shortName(team1!),
      team2Short: shortName(team2!),
    }),
  };
}

function sortedUnique(fixtures: Array<IplFixture | null>): IplFixture[] {
  const byId = new Map<string, IplFixture>();
  for (const fx of fixtures) if (fx && !byId.has(fx.iplMatchId)) byId.set(fx.iplMatchId, fx);
  return [...byId.values()].sort((a, b) => a.matchDate.getTime() - b.matchDate.getTime());
}

/**
 * The IPL schedule from one provider: Cricbuzz (RapidAPI) when RAPIDAPI_KEY is set, else
 * CricAPI. The two use different match ids, so they are never merged (that would list
 * every match twice). A provider error is thrown, not papered over, so a failed sync
 * leaves the stored schedule as it was.
 */
export async function fetchIplFixtures(): Promise<IplFixture[]> {
  if (isRapidApiConfigured()) {
    return sortedUnique((await fetchIplMatchInfosFromRapidApi()).map(fixtureFromCricbuzz));
  }
  if (isCricApiConfigured()) {
    return sortedUnique((await fetchIplMatchesFromCricApi()).map(fixtureFromCricApi));
  }
  throw new Error("No cricket API configured: set RAPIDAPI_KEY (recommended) or CRICAPI_API_KEY");
}
