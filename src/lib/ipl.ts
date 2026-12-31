import { fetchIplMatchInfosFromRapidApi, isRapidApiConfigured } from "@/lib/ipl-rapidapi";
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

function sortedUnique(fixtures: Array<IplFixture | null>): IplFixture[] {
  const byId = new Map<string, IplFixture>();
  for (const fx of fixtures) if (fx && !byId.has(fx.iplMatchId)) byId.set(fx.iplMatchId, fx);
  return [...byId.values()].sort((a, b) => a.matchDate.getTime() - b.matchDate.getTime());
}

/**
 * The IPL schedule from Cricbuzz (RapidAPI). A provider error is thrown, not papered
 * over, so a failed sync leaves the stored schedule as it was.
 */
export async function fetchIplFixtures(): Promise<IplFixture[]> {
  if (!isRapidApiConfigured()) {
    throw new Error("No cricket API configured: set RAPIDAPI_KEY");
  }
  return sortedUnique((await fetchIplMatchInfosFromRapidApi()).map(fixtureFromCricbuzz));
}
