import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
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

describe("createVoteForCurrentUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.vote.upsert.mockResolvedValue({ id: "vote-1" });
  });

  it("only looks up the match within circles the voter belongs to", async () => {
    prismaMock.match.findFirst.mockResolvedValue({
      id: "match-1",
      status: "UPCOMING",
      matchDate: future(),
      team1: "A",
      team2: "B",
    });

    await createVoteForCurrentUser({ matchId: "match-1", teamVoted: "A" });

    const where = prismaMock.match.findFirst.mock.calls[0][0].where;
    expect(where.id).toBe("match-1");
    expect(where.tournament).toEqual({
      OR: [{ ownerId: "user-1" }, { members: { some: { userId: "user-1" } } }],
    });
  });

  it("rejects a non-member with 404 and records no vote", async () => {
    prismaMock.match.findFirst.mockResolvedValue(null);

    const err = await createVoteForCurrentUser({ matchId: "other-circle-match", teamVoted: "A" }).catch(
      (e) => e
    );

    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(404);
    expect(prismaMock.vote.upsert).not.toHaveBeenCalled();
  });

  it("rejects a vote after the lock", async () => {
    prismaMock.match.findFirst.mockResolvedValue({
      id: "match-1",
      status: "UPCOMING",
      matchDate: new Date(Date.now() + 10 * 60 * 1000), // inside the 30-minute lock
      team1: "A",
      team2: "B",
    });

    const err = await createVoteForCurrentUser({ matchId: "match-1", teamVoted: "A" }).catch((e) => e);
    expect(err.status).toBe(400);
    expect(prismaMock.vote.upsert).not.toHaveBeenCalled();
  });
});
