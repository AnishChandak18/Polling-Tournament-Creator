import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import seriesInfo from "@/lib/__fixtures__/cricapi-series-info.json";
import {
  completedFromCricApiMatches,
  fetchIplMatchesFromCricApi,
  isCricApiId,
  pickCricApiSeriesIds,
} from "@/lib/cricapi";

const IPL_2026 = "1d7f5a2e-3b4c-4d5e-8f90-a1b2c3d4e5f6";

describe("isCricApiId", () => {
  it("tells CricAPI GUIDs from Cricbuzz numeric ids", () => {
    expect(isCricApiId(IPL_2026)).toBe(true);
    expect(isCricApiId("9241")).toBe(false);
    expect(isCricApiId("ipl-demo-1")).toBe(false);
  });
});

describe("pickCricApiSeriesIds", () => {
  it("keeps the men's IPL from the given year on", () => {
    const list = [
      { id: "d5a498c8-7596-4b93-8ab0-e0efc3345312", name: "Indian Premier League 2025" },
      { id: IPL_2026, name: "Indian Premier League 2026" },
      { id: "c1c2c3c4-0000-4000-8000-000000000000", name: "Women's Premier League 2026" },
    ];
    expect(pickCricApiSeriesIds(list, 2026)).toEqual([IPL_2026]);
  });
});

describe("completedFromCricApiMatches", () => {
  it("returns ended matches with their result line", () => {
    expect(completedFromCricApiMatches(seriesInfo.data.matchList)).toEqual([
      { matchId: "a0b1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c4d", winnerTeamName: "Royal Challengers Bengaluru won by 7 wkts" },
    ]);
  });
});

describe("fetchIplMatchesFromCricApi", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("CRICAPI_API_KEY", "test-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const calls = () => fetchMock.mock.calls.map((c) => new URL(String(c[0])));

  it("uses a GUID series id directly", async () => {
    vi.stubEnv("CRICAPI_SERIES_ID_IPL", IPL_2026);
    fetchMock.mockResolvedValue(new Response(JSON.stringify(seriesInfo)));
    const rows = await fetchIplMatchesFromCricApi();
    expect(calls().map((u) => [u.pathname, u.searchParams.get("id")])).toEqual([["/v1/series_info", IPL_2026]]);
    expect(rows[0].seriesName).toBe("Indian Premier League 2026");
  });

  it("looks the series up by name when the configured id is a Cricbuzz number", async () => {
    vi.stubEnv("CRICAPI_SERIES_ID_IPL", "9241");
    fetchMock.mockImplementation(async (url: string) => {
      const u = new URL(url);
      if (u.pathname === "/v1/series") {
        const year = new Date().getUTCFullYear();
        return new Response(
          JSON.stringify({ status: "success", data: [{ id: IPL_2026, name: `Indian Premier League ${year}` }] })
        );
      }
      return new Response(JSON.stringify(seriesInfo));
    });
    await fetchIplMatchesFromCricApi();
    expect(calls().map((u) => u.pathname)).toEqual(["/v1/series", "/v1/series_info"]);
    expect(calls()[1].searchParams.get("id")).toBe(IPL_2026);
  });

  it("surfaces CricAPI's 200-with-failure answers as errors", async () => {
    vi.stubEnv("CRICAPI_SERIES_ID_IPL", IPL_2026);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ status: "failure", reason: "Invalid API Key" })));
    await expect(fetchIplMatchesFromCricApi()).rejects.toThrow(/Invalid API Key/);
  });
});
