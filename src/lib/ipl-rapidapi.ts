/**
 * RapidAPI — "Cricbuzz Cricket" (cricbuzz-cricket.p.rapidapi.com). The primary provider:
 * fixtures, results and the live scorecard all use Cricbuzz match ids.
 *
 * Required: RAPIDAPI_KEY
 * Optional:
 * - RAPIDAPI_HOST — base URL (default https://cricbuzz-cricket.p.rapidapi.com)
 * - RAPIDAPI_IPL_SERIES_ID — Cricbuzz series id(s), comma separated (e.g. 9241 for IPL 2026).
 *   Without it the IPL series is looked up by name in /series/v1/league.
 * - RAPIDAPI_SCOREBOARD_URL + RAPIDAPI_COMMENTARY_URL — full URLs with {matchId}, for another API.
 *
 * X-RapidAPI-Host is taken from each request URL hostname.
 */

const DEFAULT_RAPIDAPI_HOST = "https://cricbuzz-cricket.p.rapidapi.com";

/** How long a discovered series id list is reused before /series/v1/league is asked again. */
const SERIES_LOOKUP_TTL_MS = 6 * 60 * 60 * 1000;

export type RapidCompletedMatch = {
  matchId: string;
  winnerTeamName: string;
};

type Json = Record<string, unknown>;

function rapidKey() {
  return process.env.RAPIDAPI_KEY?.trim() || null;
}

function rapidBase() {
  return (process.env.RAPIDAPI_HOST?.trim() || DEFAULT_RAPIDAPI_HOST).replace(/\/$/, "");
}

export function isRapidApiConfigured() {
  return rapidKey() !== null;
}

function str(v: unknown): string | null {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}

class RapidApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export async function fetchJsonFromRapidApi(url: URL, key: string): Promise<unknown> {
  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      "X-RapidAPI-Key": key,
      "X-RapidAPI-Host": url.hostname,
    },
    next: { revalidate: 0 },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new RapidApiError(`RapidAPI ${url.pathname} failed: ${res.status} ${text.slice(0, 200)}`, res.status);
  }
  return res.json();
}

async function rapidGet(path: string): Promise<unknown> {
  const key = rapidKey();
  if (!key) throw new Error("RAPIDAPI_KEY is not set");
  return fetchJsonFromRapidApi(new URL(`${rapidBase()}${path}`), key);
}

// ---------------------------------------------------------------------------
// Series discovery

const IPL_NAME = /indian premier league/i;

/**
 * Cricbuzz ids of the men's IPL series for `fromYear` and later, from a /series/v1/league
 * payload (`seriesMapProto[].series[] { id, name }`). Walks the payload, so a wrapper
 * change does not break it.
 */
export function pickIplSeriesIds(payload: unknown, fromYear: number): string[] {
  const found = new Map<string, number>();
  const walk = (v: unknown, depth: number) => {
    if (depth > 6 || !v || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const item of v) walk(item, depth + 1);
      return;
    }
    const o = v as Json;
    const id = str(o.id) ?? str(o.seriesId);
    const name = str(o.name) ?? str(o.seriesName);
    if (id && name && IPL_NAME.test(name) && !/women/i.test(name)) {
      const year = Number(name.match(/\b(20\d{2})\b/)?.[1]);
      if (year >= fromYear) found.set(id, year);
    }
    for (const child of Object.values(o)) walk(child, depth + 1);
  };
  walk(payload, 0);
  return [...found.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

let seriesCache: { at: number; ids: string[] } | null = null;

/** IPL series to sync: the env override, else this year's and any later season listed. */
async function iplSeriesIds(): Promise<string[]> {
  const fromEnv = (process.env.RAPIDAPI_IPL_SERIES_ID ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^\d+$/.test(s));
  if (fromEnv.length) return fromEnv;

  if (seriesCache && Date.now() - seriesCache.at < SERIES_LOOKUP_TTL_MS) return seriesCache.ids;
  const ids = pickIplSeriesIds(await rapidGet("/series/v1/league"), new Date().getUTCFullYear());
  seriesCache = { at: Date.now(), ids };
  return ids;
}

/** Test hook: forget the discovered series ids. */
export function resetRapidApiSeriesCache() {
  seriesCache = null;
}

// ---------------------------------------------------------------------------
// Match lists

/**
 * Every `matchInfo` object in a Cricbuzz payload, whatever wraps it:
 * /series/v1/{id} (`matchDetails[].matchDetailsMap.match[].matchInfo`), schedules
 * (`…matchScheduleList[].matchInfo[]`) or match lists (`…seriesAdWrapper.matches[].matchInfo`).
 * A `seriesName` on the wrapper is copied onto its matches when they lack one.
 * De-duplicated by matchId.
 */
export function collectMatchInfos(payload: unknown): Json[] {
  const out = new Map<string, Json>();
  const add = (mi: unknown, seriesName: string | null) => {
    if (!mi || typeof mi !== "object" || Array.isArray(mi)) return;
    const row = mi as Json;
    const id = str(row.matchId) ?? str(row.id);
    if (!id || out.has(id)) return;
    out.set(id, seriesName && !str(row.seriesName) ? { ...row, seriesName } : row);
  };
  const walk = (v: unknown, depth: number) => {
    if (depth > 10 || !v || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const item of v) walk(item, depth + 1);
      return;
    }
    const o = v as Json;
    if ("matchInfo" in o) {
      const seriesName = str(o.seriesName);
      if (Array.isArray(o.matchInfo)) for (const mi of o.matchInfo) add(mi, seriesName);
      else add(o.matchInfo, seriesName);
    }
    for (const [k, child] of Object.entries(o)) {
      if (k !== "matchInfo") walk(child, depth + 1);
    }
  };
  walk(payload, 0);
  return [...out.values()];
}

/** All IPL matches Cricbuzz lists for the season(s) being synced: one call per series. */
export async function fetchIplMatchInfosFromRapidApi(): Promise<Json[]> {
  const seriesIds = await iplSeriesIds();
  if (seriesIds.length === 0) {
    throw new Error(
      "No IPL series found in /series/v1/league; set RAPIDAPI_IPL_SERIES_ID to the Cricbuzz series id"
    );
  }
  const rows: Json[] = [];
  for (const id of seriesIds) {
    const payload = await rapidGet(`/series/v1/${encodeURIComponent(id)}`);
    rows.push(...collectMatchInfos(payload).filter((m) => !str(m.seriesId) || str(m.seriesId) === id));
  }
  return rows;
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Finished matches with their result line ("Mumbai Indians won by 5 wkts", "No result").
 * Cricbuzz marks them with state "Complete" (or "Abandon"); the status text names the
 * winner, which the sync maps onto team1/team2.
 */
export function completedFromMatchInfos(rows: Json[]): RapidCompletedMatch[] {
  const out: RapidCompletedMatch[] = [];
  for (const row of rows) {
    const matchId = str(row.matchId) ?? str(row.id);
    const state = normalize(str(row.state) ?? "");
    const done = state.includes("complete") || state.includes("result") || state.includes("abandon");
    if (!matchId || !done) continue;
    const text = str(row.winnerTeamName) ?? str(row.winningTeam) ?? str(row.status);
    if (text) out.push({ matchId, winnerTeamName: text });
  }
  return out;
}

/** Results for the synced IPL series, from the same one-call-per-series list as fixtures. */
export async function fetchRapidApiCompletedMatches(): Promise<RapidCompletedMatch[]> {
  if (!isRapidApiConfigured()) return [];
  return completedFromMatchInfos(await fetchIplMatchInfosFromRapidApi());
}

// ---------------------------------------------------------------------------
// Live scorecard + commentary

/**
 * Match-centre endpoints. `scard` / `comm` are the documented ones for every match;
 * `hscard` / `hcomm` (The Hundred) are only tried when those fail.
 */
const SCORECARD_PATHS = ["scard", "hscard"];
const COMMENTARY_PATHS = ["comm", "hcomm"];

function liveUrlsFromEnv(matchId: string): { scoreboard: URL; commentary: URL } | null {
  const score = process.env.RAPIDAPI_SCOREBOARD_URL?.trim();
  const comm = process.env.RAPIDAPI_COMMENTARY_URL?.trim();
  if (!score || !comm) return null;
  try {
    return {
      scoreboard: new URL(score.replace(/\{matchId\}/gi, matchId)),
      commentary: new URL(comm.replace(/\{matchId\}/gi, matchId)),
    };
  } catch {
    return null;
  }
}

/**
 * Tries each URL until one answers. Only a missing endpoint (4xx other than auth and
 * rate limits) moves on to the next, so a quota error never costs a second call.
 */
async function firstThatAnswers(urls: URL[], key: string): Promise<unknown | null> {
  for (const url of urls) {
    try {
      return await fetchJsonFromRapidApi(url, key);
    } catch (e) {
      console.warn("[rapidapi]", e instanceof Error ? e.message : e);
      const status = e instanceof RapidApiError ? e.status : 0;
      const endpointMissing = status >= 400 && status < 500 && ![401, 403, 429].includes(status);
      if (!endpointMissing) return null;
    }
  }
  return null;
}

function liveUrls(matchId: string) {
  const custom = liveUrlsFromEnv(matchId);
  const base = `${rapidBase()}/mcenter/v1/${encodeURIComponent(matchId)}`;
  return {
    scoreboard: custom ? [custom.scoreboard] : SCORECARD_PATHS.map((p) => new URL(`${base}/${p}`)),
    commentary: custom ? [custom.commentary] : COMMENTARY_PATHS.map((p) => new URL(`${base}/${p}`)),
  };
}

/** Scorecard only: what the results job needs, at one call per match. */
export async function fetchRapidApiScoreboard(matchId: string): Promise<unknown | null> {
  const key = rapidKey();
  return key ? firstThatAnswers(liveUrls(matchId).scoreboard, key) : null;
}

export async function fetchRapidApiMatchLive(matchId: string): Promise<{
  scoreboard: unknown | null;
  commentary: unknown | null;
}> {
  const key = rapidKey();
  if (!key) return { scoreboard: null, commentary: null };
  const urls = liveUrls(matchId);
  const [scoreboard, commentary] = await Promise.all([
    firstThatAnswers(urls.scoreboard, key),
    firstThatAnswers(urls.commentary, key),
  ]);
  return { scoreboard, commentary };
}
