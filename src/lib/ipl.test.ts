import { afterEach, describe, expect, it, vi } from "vitest";
import series from "@/lib/__fixtures__/cricbuzz-series.json";
import { collectMatchInfos } from "@/lib/ipl-rapidapi";
import { fetchIplFixtures, fixtureFromCricbuzz } from "@/lib/ipl";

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

describe("fetchIplFixtures", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("fails loudly without RAPIDAPI_KEY, instead of inventing a schedule", async () => {
    vi.stubEnv("RAPIDAPI_KEY", "");
    await expect(fetchIplFixtures()).rejects.toThrow(/No cricket API configured/);
  });
});
