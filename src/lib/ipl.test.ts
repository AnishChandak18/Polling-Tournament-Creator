import { afterEach, describe, expect, it, vi } from "vitest";
import series from "@/lib/__fixtures__/cricbuzz-series.json";
import seriesInfo from "@/lib/__fixtures__/cricapi-series-info.json";
import { collectMatchInfos } from "@/lib/ipl-rapidapi";
import { fetchIplFixtures, fixtureFromCricApi, fixtureFromCricbuzz } from "@/lib/ipl";

describe("fixtureFromCricbuzz", () => {
  const rows = collectMatchInfos(series);

  it("maps a series match to a fixture with display details", () => {
    expect(fixtureFromCricbuzz(rows[0])).toEqual({
      iplMatchId: "900001",
      matchDate: new Date(1774706400000),
      team1: "Kolkata Knight Riders",
      team2: "Royal Challengers Bengaluru",
      venue: "Eden Gardens",
      displayMeta: {
        matchDesc: "1st Match",
        matchFormat: "T20",
        seriesName: "Indian Premier League 2026",
        venueCity: "Kolkata",
        timezone: "+05:30",
        team1Short: "KKR",
        team2Short: "RCB",
      },
    });
  });

  it("skips playoff slots whose teams are not known yet", () => {
    expect(fixtureFromCricbuzz(rows[3])).toBeNull();
  });
});

describe("fixtureFromCricApi", () => {
  it("reads dateTimeGMT as UTC and splits the venue", () => {
    const fx = fixtureFromCricApi({ ...seriesInfo.data.matchList[0], seriesName: "Indian Premier League 2026" });
    expect(fx).toMatchObject({
      iplMatchId: "a0b1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c4d",
      matchDate: new Date("2026-03-28T14:00:00Z"),
      team1: "Kolkata Knight Riders",
      team2: "Royal Challengers Bengaluru",
      venue: "Eden Gardens",
      displayMeta: { matchDesc: "1st Match", matchFormat: "T20", venueCity: "Kolkata", team1Short: "KKR" },
    });
  });

  it("skips matches between placeholder teams", () => {
    expect(fixtureFromCricApi(seriesInfo.data.matchList[1])).toBeNull();
  });
});

describe("fetchIplFixtures", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("fails loudly with no provider configured, instead of inventing a schedule", async () => {
    vi.stubEnv("RAPIDAPI_KEY", "");
    vi.stubEnv("CRICAPI_API_KEY", "");
    await expect(fetchIplFixtures()).rejects.toThrow(/No cricket API configured/);
  });
});
