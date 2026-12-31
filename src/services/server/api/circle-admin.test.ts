import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  tournament: { findFirst: vi.fn(), update: vi.fn(), delete: vi.fn() },
  tournamentMember: { findUnique: vi.fn(), deleteMany: vi.fn() },
  vote: { deleteMany: vi.fn() },
  $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
}));
const recalc = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/currentUser", () => ({ getCurrentUserOrThrow: vi.fn(async () => ({ id: "me" })) }));
vi.mock("@/lib/leaderboard", () => ({ recalculateTournamentScores: recalc }));
vi.mock("@/services/server/circle-invite", () => ({ generateUniqueJoinCode: vi.fn(async () => "NEWCODE9") }));

import {
  deleteCircleForCurrentUser,
  leaveCircleForCurrentUser,
  regenerateJoinCodeForCurrentUser,
  removeMemberForCurrentUser,
  transferOwnershipForCurrentUser,
} from "@/services/server/api/circle-admin";

const ownedByMe = { id: "c1", name: "Office League", ownerId: "me" };
const ownedByOther = { id: "c1", name: "Office League", ownerId: "boss" };
const fail = (p: Promise<unknown>) => p.then(() => null, (e) => e);

describe("circle management", () => {
  beforeEach(() => vi.clearAllMocks());

  it("leaving deletes your picks and membership, then rescores the circle", async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(ownedByOther);
    await leaveCircleForCurrentUser("c1");
    expect(prismaMock.vote.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: "c1", userId: "me" } });
    expect(prismaMock.tournamentMember.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: "c1", userId: "me" } });
    expect(recalc).toHaveBeenCalledWith("c1");
  });

  it("the owner can't leave without handing over or deleting", async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(ownedByMe);
    expect((await fail(leaveCircleForCurrentUser("c1")))?.status).toBe(400);
    expect(prismaMock.tournamentMember.deleteMany).not.toHaveBeenCalled();
  });

  it("leaving a circle you're not in is 404", async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(null);
    expect((await fail(leaveCircleForCurrentUser("c1")))?.status).toBe(404);
  });

  it("only the owner can remove members, and not themselves", async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(ownedByOther);
    expect((await fail(removeMemberForCurrentUser("c1", "x")))?.status).toBe(403);

    prismaMock.tournament.findFirst.mockResolvedValue(ownedByMe);
    expect((await fail(removeMemberForCurrentUser("c1", "me")))?.status).toBe(400);

    prismaMock.tournamentMember.findUnique.mockResolvedValue(null);
    expect((await fail(removeMemberForCurrentUser("c1", "ghost")))?.status).toBe(404);

    prismaMock.tournamentMember.findUnique.mockResolvedValue({ id: "m" });
    await removeMemberForCurrentUser("c1", "x");
    expect(prismaMock.vote.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: "c1", userId: "x" } });
    expect(recalc).toHaveBeenCalledWith("c1");
  });

  it("a stranger gets 404, not 403, so circle ids can't be probed", async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(null);
    expect((await fail(regenerateJoinCodeForCurrentUser("c1")))?.status).toBe(404);
  });

  it("the owner can replace the join code", async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(ownedByMe);
    expect(await regenerateJoinCodeForCurrentUser("c1")).toEqual({ joinCode: "NEWCODE9" });
    expect(prismaMock.tournament.update).toHaveBeenCalledWith({ where: { id: "c1" }, data: { joinCode: "NEWCODE9" } });
  });

  it("ownership can only go to another member", async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(ownedByMe);
    expect((await fail(transferOwnershipForCurrentUser("c1", undefined)))?.status).toBe(400);
    expect((await fail(transferOwnershipForCurrentUser("c1", "me")))?.status).toBe(400);
    prismaMock.tournamentMember.findUnique.mockResolvedValue(null);
    expect((await fail(transferOwnershipForCurrentUser("c1", "outsider")))?.status).toBe(400);

    prismaMock.tournamentMember.findUnique.mockResolvedValue({ id: "m" });
    await transferOwnershipForCurrentUser("c1", "priya");
    expect(prismaMock.tournament.update).toHaveBeenCalledWith({ where: { id: "c1" }, data: { ownerId: "priya" } });
  });

  it("deleting needs the circle's exact name", async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(ownedByMe);
    expect((await fail(deleteCircleForCurrentUser("c1", "office league")))?.status).toBe(400);
    expect(prismaMock.tournament.delete).not.toHaveBeenCalled();
    await deleteCircleForCurrentUser("c1", " Office League ");
    expect(prismaMock.tournament.delete).toHaveBeenCalledWith({ where: { id: "c1" } });
  });

  it("members can't delete the circle", async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(ownedByOther);
    expect((await fail(deleteCircleForCurrentUser("c1", "Office League")))?.status).toBe(403);
  });
});
