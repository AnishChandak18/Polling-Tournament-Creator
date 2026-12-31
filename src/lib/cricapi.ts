/**
 * CricAPI (cricketdata.org, api.cricapi.com) — the fallback provider, used only when
 * RAPIDAPI_KEY is not set. Its match ids are GUIDs, so a season must stay on one provider:
 * switching mid-season would list every match twice.
 *
 * Required: CRICAPI_API_KEY
 * Optional:
 * - CRICAPI_SERIES_ID_IPL — CricAPI series GUID; without it the series is found by name.
 * - CRICAPI_BASE_URL — default https://api.cricapi.com/v1
 */

type Json = Record<string, unknown>;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a CricAPI match or series id (a GUID); Cricbuzz ids are numeric. */
export function isCricApiId(id: string) {
  return GUID.test(id.trim());
}

function apiKey() {
  return process.env.CRICAPI_API_KEY?.trim() || null;
}

export function isCricApiConfigured() {
  return apiKey() !== null;
}

function str(v: unknown): string | null {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}

/** GET {base}/{path}; CricAPI answers 200 with `status: "failure"` for bad keys and quota. */
async function cricApiGet(path: string, params: Record<string, string>): Promise<unknown> {
  const key = apiKey();
  if (!key) throw new Error("CRICAPI_API_KEY is not set");
  const base = (process.env.CRICAPI_BASE_URL?.trim() || "https://api.cricapi.com/v1").replace(/\/$/, "");
  const url = new URL(`${base}/${path}`);
  url.searchParams.set("apikey", key);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const res = await fetch(url.toString(), { next: { revalidate: 0 } });
  if (!res.ok) throw new Error(`CricAPI ${path} failed: ${res.status}`);
  const json = (await res.json()) as Json;
  if (String(json?.status ?? "").toLowerCase() !== "success") {
    throw new Error(`CricAPI ${path} failed: ${str(json?.reason) ?? str(json?.status) ?? "unknown error"}`);
  }
  return json.data;
}

/**
 * GUIDs of the men's IPL series for `fromYear` and later, from /series?search= results
 * (`[{ id, name: "Indian Premier League 2026", … }]`), oldest first.
 */
export function pickCricApiSeriesIds(list: unknown, fromYear: number): string[] {
  if (!Array.isArray(list)) return [];
  const found: Array<[string, number]> = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const o = item as Json;
    const id = str(o.id);
    const name = str(o.name) ?? "";
    if (!id || !isCricApiId(id) || !/indian premier league/i.test(name) || /women/i.test(name)) continue;
    const year = Number(name.match(/\b(20\d{2})\b/)?.[1]);
    if (year >= fromYear) found.push([id, year]);
  }
  return found.sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

async function iplSeriesIds(): Promise<string[]> {
  const fromEnv = process.env.CRICAPI_SERIES_ID_IPL?.trim();
  if (fromEnv) {
    if (isCricApiId(fromEnv)) return [fromEnv];
    console.warn("[cricapi] CRICAPI_SERIES_ID_IPL is not a CricAPI series GUID; looking the series up by name");
  }
  const list = await cricApiGet("series", { offset: "0", search: "Indian Premier League" });
  return pickCricApiSeriesIds(list, new Date().getUTCFullYear());
}

/**
 * The series' match list (`series_info` → `data.matchList`), each row given the series
 * name so it can be shown on the card.
 */
export async function fetchIplMatchesFromCricApi(): Promise<Json[]> {
  const ids = await iplSeriesIds();
  if (ids.length === 0) throw new Error("No IPL series found on CricAPI; set CRICAPI_SERIES_ID_IPL");
  const rows: Json[] = [];
  for (const id of ids) {
    const data = (await cricApiGet("series_info", { id })) as Json | null;
    const seriesName = str((data?.info as Json | undefined)?.name);
    const list = Array.isArray(data?.matchList) ? (data.matchList as unknown[]) : [];
    for (const m of list) {
      if (m && typeof m === "object") rows.push({ ...(m as Json), seriesName });
    }
  }
  return rows;
}

/**
 * Finished matches with their result line. `matchWinner` is used when CricAPI gives it,
 * else the status text ("Mumbai Indians won by 5 wkts", "No result").
 */
export function completedFromCricApiMatches(rows: Json[]): Array<{ matchId: string; winnerTeamName: string }> {
  const out: Array<{ matchId: string; winnerTeamName: string }> = [];
  for (const row of rows) {
    const matchId = str(row.id);
    if (!matchId || row.matchEnded !== true) continue;
    const text = str(row.matchWinner) ?? str(row.status);
    if (text) out.push({ matchId, winnerTeamName: text });
  }
  return out;
}

export async function fetchCricApiCompletedMatches() {
  if (!isCricApiConfigured()) return [];
  return completedFromCricApiMatches(await fetchIplMatchesFromCricApi());
}

/**
 * One match (`match_info`): status line, innings scores and, once over, `matchWinner`.
 * Used as the scoreboard for CricAPI matches; CricAPI has no ball-by-ball commentary.
 */
export async function fetchCricApiMatchLive(matchId: string): Promise<{
  scoreboard: unknown | null;
  commentary: unknown | null;
}> {
  if (!isCricApiConfigured()) return { scoreboard: null, commentary: null };
  const scoreboard = await cricApiGet("match_info", { id: matchId }).catch((e) => {
    console.warn("[cricapi]", e instanceof Error ? e.message : e);
    return null;
  });
  return { scoreboard, commentary: null };
}
