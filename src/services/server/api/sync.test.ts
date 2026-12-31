import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  match: { findMany: vi.fn(), update: vi.fn(), upsert: vi.fn(), groupBy: vi.fn() },
  vote: { findMany: vi.fn() },
  tournament: { findMany: vi.fn(), updateMany: vi.fn() },
}));
const rapid = vi.hoisted(() => ({
  fetchCompletedMatches: vi.fn(),
  fetchMatchScoreboard: vi.fn(),
}));
const recalc = vi.hoisted(() => vi.fn());
const localDev = vi.hoisted(() => ({ isLocalDevMode: vi.fn(() => false) }));
const ipl = vi.hoisted(() => ({ fetchIplFixtures: vi.fn() }));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/match-feed", () => rapid);
vi.mock("@/lib/leaderboard", () => ({ recalculateTournamentScores: recalc }));
vi.mock("@/lib/local-dev", () => localDev);
vi.mock("@/lib/ipl", () => ipl);

import { seasonOf, syncFixtures, syncResults } from "@/services/server/api/sync";

const NOW = Date.parse("2027-04-10T20:00:00Z");

/** Routes the two match.findMany queries syncResults makes. */
function matchesQueries(opts: { started?: unknown[]; pending?: unknown[] }) {
  prismaMock.match.findMany.mockImplementation(async (args: { where: { status: unknown } }) => {
    const status = args.where.status as { in?: string[] } | string;
    if (typeof status === "object" && status.in) return opts.started ?? [];
    if (status === "COMPLETED") return opts.pending ?? [];
    return [];
  });
}

const pendingMatch = { id: "m1", iplMatchId: "111", team1: "Chennai Super Kings", team2: "Mumbai Indians" };

describe("syncResults", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localDev.isLocalDevMode.mockReturnValue(false);
    prismaMock.tournament.findMany.mockResolvedValue([]);
    prismaMock.vote.findMany.mockResolvedValue([{ tournamentId: "c1" }, { tournamentId: "c2" }]);
    rapid.fetchCompletedMatches.mockResolvedValue([]);
    rapid.fetchMatchScoreboard.mockResolvedValue(null);
  });

  it("makes no cricket API call when no finished match is waiting for a result", async () => {
    matchesQueries({ pending: [] });
    const out = await syncResults(NOW);
    expect(rapid.fetchCompletedMatches).not.toHaveBeenCalled();
    expect(rapid.fetchMatchScoreboard).not.toHaveBeenCalled();
    expect(out).toMatchObject({ resolved: 0, noResult: 0, rescoredCircles: 0 });
  });

  it("only looks up results for matches that finished in the last few days", async () => {
    matchesQueries({ pending: [] });
    await syncResults(NOW);
    const pendingQuery = prismaMock.match.findMany.mock.calls
      .map((c) => c[0])
      .find((a) => a.where.status === "COMPLETED");
    const since = pendingQuery.where.matchDate.gte as Date;
    expect(NOW - since.getTime()).toBe(5.5 * 3600_000 + 3 * 86400_000);
  });

  it("records a winner from the schedule and rescores every circle that picked on it", async () => {
    matchesQueries({ pending: [pendingMatch] });
    rapid.fetchCompletedMatches.mockResolvedValue([
      { matchId: "111", winnerTeamName: "Mumbai Indians won by 6 wkts" },
    ]);

    const out = await syncResults(NOW);

    expect(prismaMock.match.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { winnerTeam: "Mumbai Indians", status: "COMPLETED" },
    });
    expect(rapid.fetchMatchScoreboard).not.toHaveBeenCalled();
    expect(recalc.mock.calls.map((c) => c[0])).toEqual(["c1", "c2"]);
    expect(out).toMatchObject({ resolved: 1, noResult: 0, rescoredCircles: 2 });
  });

  it("marks a washed-out match NO_RESULT instead of retrying it", async () => {
    matchesQueries({ pending: [pendingMatch] });
    rapid.fetchCompletedMatches.mockResolvedValue([{ matchId: "111", winnerTeamName: "No result" }]);

    const out = await syncResults(NOW);

    expect(prismaMock.match.update).toHaveBeenCalledWith({ where: { id: "m1" }, data: { status: "NO_RESULT" } });
    expect(out).toMatchObject({ resolved: 0, noResult: 1 });
  });

  it("leaves a match alone (for the next run) when the result is not out yet", async () => {
    matchesQueries({ pending: [pendingMatch] });
    rapid.fetchMatchScoreboard.mockResolvedValue({ status: "Chennai Super Kings won the toss and opted to bat" });

    const out = await syncResults(NOW);

    expect(rapid.fetchMatchScoreboard).toHaveBeenCalledTimes(1);
    expect(prismaMock.match.update).not.toHaveBeenCalled();
    expect(out).toMatchObject({ resolved: 0, noResult: 0, rescoredCircles: 0 });
  });

  it("moves started matches on by the clock", async () => {
    matchesQueries({
      started: [
        { id: "live", matchDate: new Date(NOW - 3600_000), status: "UPCOMING", winnerTeam: null },
        { id: "done", matchDate: new Date(NOW - 7 * 3600_000), status: "LIVE", winnerTeam: null },
        { id: "same", matchDate: new Date(NOW - 600_000), status: "LIVE", winnerTeam: null },
      ],
    });
    const out = await syncResults(NOW);
    expect(prismaMock.match.update).toHaveBeenCalledWith({ where: { id: "live" }, data: { status: "LIVE" } });
    expect(prismaMock.match.update).toHaveBeenCalledWith({ where: { id: "done" }, data: { status: "COMPLETED" } });
    expect(out.statusChanges).toBe(2);
  });

  it("never calls the cricket APIs in local dev mode", async () => {
    localDev.isLocalDevMode.mockReturnValue(true);
    matchesQueries({ pending: [pendingMatch] });
    await syncResults(NOW);
    expect(rapid.fetchCompletedMatches).not.toHaveBeenCalled();
    expect(rapid.fetchMatchScoreboard).not.toHaveBeenCalled();
  });
});

describe("syncFixtures", () => {
  beforeEach(() => vi.clearAllMocks());

  it("upserts one shared row per fixture, tagged with its season", async () => {
    localDev.isLocalDevMode.mockReturnValue(false);
    ipl.fetchIplFixtures.mockResolvedValue([
      { iplMatchId: "1", matchDate: new Date("2027-03-25T14:00:00Z"), team1: "A", team2: "B", venue: "V" },
    ]);
    prismaMock.match.upsert.mockResolvedValue({ id: "x" });
    prismaMock.match.findMany.mockResolvedValue([{ iplMatchId: "2" }]);

    await syncFixtures();

    const args = prismaMock.match.upsert.mock.calls[0][0];
    expect(args.where).toEqual({ iplMatchId: "1" });
    expect(args.create).toMatchObject({ iplMatchId: "1", season: "2027", team1: "A", team2: "B" });
  });

  it("refuses a schedule from the other provider for a season that already has matches", async () => {
    localDev.isLocalDevMode.mockReturnValue(false);
    ipl.fetchIplFixtures.mockResolvedValue([
      {
        iplMatchId: "0b0c7e2a-5d0e-4c1b-9a51-1d2f3e4a5b6c",
        matchDate: new Date("2027-03-25T14:00:00Z"),
        team1: "A",
        team2: "B",
      },
    ]);
    prismaMock.match.findMany.mockResolvedValue([{ iplMatchId: "118000" }, { iplMatchId: "ipl-demo-1" }]);

    await expect(syncFixtures()).rejects.toThrow(/other cricket API/);
    expect(prismaMock.match.upsert).not.toHaveBeenCalled();
  });

  it("does nothing offline in local dev mode", async () => {
    localDev.isLocalDevMode.mockReturnValue(true);
    expect(await syncFixtures()).toMatchObject({ fixtures: 0 });
    expect(ipl.fetchIplFixtures).not.toHaveBeenCalled();
  });

  it("derives the season from the match date", () => {
    expect(seasonOf(new Date("2027-05-31T18:00:00Z"))).toBe("2027");
  });
});
