import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  tournament: { findFirst: vi.fn() },
  match: { findFirst: vi.fn() },
  vote: { upsert: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
  $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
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
    prismaMock.vote.upsert.mockResolvedValue({ id: "vote-1", doubled: false });
    prismaMock.vote.findMany.mockResolvedValue([]);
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
    expect(args.create).toEqual({ tournamentId: "circle-1", matchId: "match-1", userId: "user-1", teamVoted: "B", doubled: false });
    expect(args.update).toEqual({ teamVoted: "B" }); // changing the team keeps the double as it was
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

  describe("weekly double-up", () => {
    const sameWeekMatch = (status: string, msFromNow: number) => ({
      id: "other-vote",
      match: { matchDate: new Date(Date.now() + msFromNow), status, team1: "C", team2: "D" },
    });

    it("moves the double from another open match in the same week", async () => {
      const kickoff = future();
      prismaMock.match.findFirst.mockResolvedValue({ ...openMatch(), matchDate: kickoff });
      // Same kickoff time, so certainly the same Monday–Sunday week.
      prismaMock.vote.findMany.mockResolvedValue([sameWeekMatch("UPCOMING", kickoff.getTime() - Date.now())]);
      prismaMock.vote.upsert.mockResolvedValue({ id: "vote-1", doubled: true });

      const out = await createVoteForCurrentUser({ tournamentId: "circle-1", matchId: "match-1", teamVoted: "A", doubled: true });

      expect(prismaMock.vote.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["other-vote"] } }, data: { doubled: false } });
      expect(prismaMock.vote.upsert.mock.calls[0][0].update).toEqual({ teamVoted: "A", doubled: true });
      expect(out).toEqual({ voteId: "vote-1", doubled: true, movedDouble: true });
    });

    it("refuses when this week's double is on a match that has already locked", async () => {
      const kickoff = future();
      prismaMock.match.findFirst.mockResolvedValue({ ...openMatch(), matchDate: kickoff });
      prismaMock.vote.findMany.mockResolvedValue([sameWeekMatch("LIVE", kickoff.getTime() - Date.now())]);

      const err = await createVoteForCurrentUser({ tournamentId: "circle-1", matchId: "match-1", teamVoted: "A", doubled: true }).catch((e) => e);

      expect(err.status).toBe(409);
      expect(err.message).toContain("C vs D");
      expect(prismaMock.vote.upsert).not.toHaveBeenCalled();
    });

    it("ignores doubles in other weeks", async () => {
      prismaMock.match.findFirst.mockResolvedValue(openMatch());
      prismaMock.vote.findMany.mockResolvedValue([sameWeekMatch("COMPLETED", -14 * 24 * 3600_000)]);
      prismaMock.vote.upsert.mockResolvedValue({ id: "vote-1", doubled: true });

      const out = await createVoteForCurrentUser({ tournamentId: "circle-1", matchId: "match-1", teamVoted: "A", doubled: true });

      expect(prismaMock.vote.updateMany).not.toHaveBeenCalled();
      expect(out.movedDouble).toBe(false);
    });

    it("rejects a non-boolean doubled", async () => {
      prismaMock.match.findFirst.mockResolvedValue(openMatch());
      const err = await createVoteForCurrentUser({
        tournamentId: "circle-1",
        matchId: "match-1",
        teamVoted: "A",
        doubled: "yes" as unknown as boolean,
      }).catch((e) => e);
      expect(err.status).toBe(400);
    });
  });
});
