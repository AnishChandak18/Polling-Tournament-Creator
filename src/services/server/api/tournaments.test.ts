import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  tournament: { findFirst: vi.fn() },
  match: { findFirst: vi.fn(), update: vi.fn() },
}));
const recalcMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/currentUser", () => ({
  getCurrentUserOrThrow: vi.fn(async () => ({ id: "owner-1" })),
}));
vi.mock("@/lib/leaderboard", () => ({ recalculateTournamentScores: recalcMock }));
// Not used by setMatchWinnerForOwner; stubbed so the test doesn't load network/sync code.
vi.mock("@/services/server/api/sync", () => ({ upsertIplFixturesForTournament: vi.fn() }));
vi.mock("@/services/server/fixture-sync", () => ({ isUserFixtureSyncFresh: vi.fn() }));
vi.mock("@/services/server/circle-invite", () => ({ generateUniqueJoinCode: vi.fn() }));
vi.mock("@/services/server/tournaments", () => ({ listUserTournaments: vi.fn() }));

import { setMatchWinnerForOwner } from "@/services/server/api/tournaments";

describe("setMatchWinnerForOwner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.tournament.findFirst.mockResolvedValue({ id: "t-1" });
  });

  it("refuses to set a result before the match has started", async () => {
    prismaMock.match.findFirst.mockResolvedValue({
      id: "m-1",
      team1: "A",
      team2: "B",
      matchDate: new Date(Date.now() + 60 * 60 * 1000),
    });

    const err = await setMatchWinnerForOwner({ tournamentId: "t-1", matchId: "m-1", winnerTeam: "A" }).catch(
      (e) => e
    );

    expect(err.status).toBe(400);
    expect(prismaMock.match.update).not.toHaveBeenCalled();
    expect(recalcMock).not.toHaveBeenCalled();
  });

  it("records the result and rescores once the match has started", async () => {
    prismaMock.match.findFirst.mockResolvedValue({
      id: "m-1",
      team1: "A",
      team2: "B",
      matchDate: new Date(Date.now() - 60 * 60 * 1000),
    });

    await expect(
      setMatchWinnerForOwner({ tournamentId: "t-1", matchId: "m-1", winnerTeam: "B" })
    ).resolves.toEqual({ ok: true });

    expect(prismaMock.match.update).toHaveBeenCalledWith({
      where: { id: "m-1" },
      data: { status: "COMPLETED", winnerTeam: "B" },
    });
    expect(recalcMock).toHaveBeenCalledWith("t-1");
  });

  it("only lets the owner set results", async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(null);
    const err = await setMatchWinnerForOwner({ tournamentId: "t-1", matchId: "m-1", winnerTeam: "A" }).catch(
      (e) => e
    );
    expect(err.status).toBe(404);
    expect(prismaMock.tournament.findFirst.mock.calls[0][0].where).toEqual({ id: "t-1", ownerId: "owner-1" });
  });
});
