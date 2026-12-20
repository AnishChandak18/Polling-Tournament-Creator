import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  tournament: { findFirst: vi.fn() },
  match: { findFirst: vi.fn() },
  vote: { upsert: vi.fn() },
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/currentUser", () => ({
  getCurrentUserOrThrow: vi.fn(async () => ({ id: "user-1" })),
}));

import { createVoteForCurrentUser } from "@/services/server/api/votes";
import { HttpError } from "@/services/server/api/errors";

const future = () => new Date(Date.now() + 24 * 60 * 60 * 1000);
const openMatch = () => ({ id: "match-1", status: "UPCOMING", matchDate: future(), team1: "A", team2: "B" });

describe("createVoteForCurrentUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.vote.upsert.mockResolvedValue({ id: "vote-1" });
    prismaMock.tournament.findFirst.mockResolvedValue({ id: "circle-1", season: "2027" });
  });

  it("checks membership of the circle and that the match is in the circle's season", async () => {
    prismaMock.match.findFirst.mockResolvedValue(openMatch());

    await createVoteForCurrentUser({ tournamentId: "circle-1", matchId: "match-1", teamVoted: "A" });

    expect(prismaMock.tournament.findFirst.mock.calls[0][0].where).toEqual({
      id: "circle-1",
      OR: [{ ownerId: "user-1" }, { members: { some: { userId: "user-1" } } }],
    });
    expect(prismaMock.match.findFirst.mock.calls[0][0].where).toEqual({ id: "match-1", season: "2027" });
  });

  it("stores the pick for that circle only", async () => {
    prismaMock.match.findFirst.mockResolvedValue(openMatch());

    await createVoteForCurrentUser({ tournamentId: "circle-1", matchId: "match-1", teamVoted: "B" });

    const args = prismaMock.vote.upsert.mock.calls[0][0];
    expect(args.where).toEqual({
      tournamentId_matchId_userId: { tournamentId: "circle-1", matchId: "match-1", userId: "user-1" },
    });
    expect(args.create).toEqual({ tournamentId: "circle-1", matchId: "match-1", userId: "user-1", teamVoted: "B" });
  });

  it("rejects a non-member with 404 and records no vote", async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(null);

    const err = await createVoteForCurrentUser({ tournamentId: "other", matchId: "match-1", teamVoted: "A" }).catch(
      (e) => e
    );

    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(404);
    expect(prismaMock.match.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.vote.upsert).not.toHaveBeenCalled();
  });

  it("rejects a match from another season with 404", async () => {
    prismaMock.match.findFirst.mockResolvedValue(null);
    const err = await createVoteForCurrentUser({ tournamentId: "circle-1", matchId: "old", teamVoted: "A" }).catch(
      (e) => e
    );
    expect(err.status).toBe(404);
    expect(prismaMock.vote.upsert).not.toHaveBeenCalled();
  });

  it("requires the circle", async () => {
    const err = await createVoteForCurrentUser({ matchId: "match-1", teamVoted: "A" }).catch((e) => e);
    expect(err.status).toBe(400);
  });

  it("rejects a vote after the lock", async () => {
    prismaMock.match.findFirst.mockResolvedValue({
      ...openMatch(),
      matchDate: new Date(Date.now() + 10 * 60 * 1000), // inside the 30-minute lock
    });

    const err = await createVoteForCurrentUser({ tournamentId: "circle-1", matchId: "match-1", teamVoted: "A" }).catch(
      (e) => e
    );
    expect(err.status).toBe(400);
    expect(prismaMock.vote.upsert).not.toHaveBeenCalled();
  });
});
