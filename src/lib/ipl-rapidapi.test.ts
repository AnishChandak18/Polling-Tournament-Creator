import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import series from "@/lib/__fixtures__/cricbuzz-series.json";
import league from "@/lib/__fixtures__/cricbuzz-series-league.json";
import {
  collectMatchInfos,
  completedFromMatchInfos,
  fetchIplMatchInfosFromRapidApi,
  fetchRapidApiMatchLive,
  pickIplSeriesIds,
  resetRapidApiSeriesCache,
} from "@/lib/ipl-rapidapi";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("pickIplSeriesIds", () => {
  it("finds the men's IPL for this season and later, oldest first", () => {
    expect(pickIplSeriesIds(league, 2026)).toEqual(["9241", "9249"]);
    expect(pickIplSeriesIds(league, 2027)).toEqual(["9249"]);
  });

  it("ignores the Women's Premier League and other leagues", () => {
    expect(pickIplSeriesIds({ series: [{ id: 1, name: "Women's Premier League 2026" }] }, 2026)).toEqual([]);
  });
});

describe("collectMatchInfos", () => {
  it("reads every match from a /series/v1/{id} payload, skipping ad slots", () => {
    expect(collectMatchInfos(series).map((m) => m.matchId)).toEqual([900001, 900002, 900003, 900074]);
  });

  it("reads the nested schedule shape and copies the wrapper's series name", () => {
    const schedule = {
      matchScheduleMap: [
        {
          scheduleAdWrapper: {
            matchScheduleList: [
              { seriesName: "Indian Premier League 2026", matchInfo: [{ matchId: 1 }, { matchId: 2 }] },
            ],
          },
        },
      ],
    };
    const rows = collectMatchInfos(schedule);
    expect(rows.map((m) => m.matchId)).toEqual([1, 2]);
    expect(rows[0].seriesName).toBe("Indian Premier League 2026");
  });
});

describe("completedFromMatchInfos", () => {
  it("returns finished matches with their result line, including no-results", () => {
    expect(completedFromMatchInfos(collectMatchInfos(series))).toEqual([
      { matchId: "900001", winnerTeamName: "Royal Challengers Bengaluru won by 7 wkts" },
      { matchId: "900002", winnerTeamName: "No result" },
    ]);
  });
});

describe("Cricbuzz requests", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("RAPIDAPI_KEY", "test-key");
    vi.stubEnv("RAPIDAPI_IPL_SERIES_ID", "");
    vi.stubEnv("RAPIDAPI_SCOREBOARD_URL", "");
    vi.stubEnv("RAPIDAPI_COMMENTARY_URL", "");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock.mockReset();
    resetRapidApiSeriesCache();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  const paths = () => fetchMock.mock.calls.map((c) => new URL(String(c[0])).pathname);

  it("discovers the IPL series, then fetches its full match list", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T00:00:00Z"));
    fetchMock.mockImplementation(async (url: string) =>
      jsonResponse(new URL(url).pathname === "/series/v1/league" ? league : { matchDetails: [] })
    );
    await fetchIplMatchInfosFromRapidApi();
    // 2026 is still this year, so both the 2026 and 2027 series are synced.
    expect(paths()).toEqual(["/series/v1/league", "/series/v1/9241", "/series/v1/9249"]);
    const headers = fetchMock.mock.calls[0][1].headers;
    expect(headers["X-RapidAPI-Host"]).toBe("cricbuzz-cricket.p.rapidapi.com");
  });

  it("uses RAPIDAPI_IPL_SERIES_ID without a lookup", async () => {
    vi.stubEnv("RAPIDAPI_IPL_SERIES_ID", "9249");
    fetchMock.mockResolvedValue(jsonResponse(series));
    const rows = await fetchIplMatchInfosFromRapidApi();
    expect(paths()).toEqual(["/series/v1/9249"]);
    // Rows from another series in the payload are dropped.
    expect(rows).toEqual([]);
  });

  it("throws when the series list has no IPL, instead of syncing nothing silently", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ seriesMapProto: [] }));
    await expect(fetchIplMatchInfosFromRapidApi()).rejects.toThrow(/RAPIDAPI_IPL_SERIES_ID/);
  });

  it("asks scard and comm for live data", async () => {
    fetchMock.mockImplementation(async (url: string) => jsonResponse({ path: new URL(url).pathname }));
    const live = await fetchRapidApiMatchLive("900001");
    expect(paths().sort()).toEqual(["/mcenter/v1/900001/comm", "/mcenter/v1/900001/scard"]);
    expect(live.scoreboard).toEqual({ path: "/mcenter/v1/900001/scard" });
  });

  it("falls back to hscard only when scard is missing, never after a quota error", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      const p = new URL(url).pathname;
      if (p.endsWith("/scard")) return jsonResponse({ message: "not found" }, 404);
      if (p.endsWith("/comm")) return jsonResponse({ message: "Too many requests" }, 429);
      return jsonResponse({ path: p });
    });
    const live = await fetchRapidApiMatchLive("900001");
    expect(live.scoreboard).toEqual({ path: "/mcenter/v1/900001/hscard" });
    expect(live.commentary).toBeNull();
    expect(paths()).not.toContain("/mcenter/v1/900001/hcomm");
  });
});
