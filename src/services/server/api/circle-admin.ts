import { prisma } from "@/lib/prisma";
import { getCurrentUserOrThrow } from "@/lib/currentUser";
import { recalculateTournamentScores } from "@/lib/leaderboard";
import { HttpError } from "@/services/server/api/errors";
import { generateUniqueJoinCode } from "@/services/server/circle-invite";

/** The circle, if the user is its owner; otherwise 404 for strangers and 403 for members. */
async function circleOwnedBy(tournamentId: string, userId: string) {
  const circle = await prisma.tournament.findFirst({
    where: {
      id: tournamentId,
      OR: [{ ownerId: userId }, { members: { some: { userId } } }],
    },
    select: { id: true, name: true, ownerId: true },
  });
  if (!circle) throw new HttpError("Not found", 404);
  if (circle.ownerId !== userId) throw new HttpError("Only the circle owner can do that", 403);
  return circle;
}

/**
 * Takes a member out of a circle: their picks in it go too (picks change the circle's pick
 * split, and so other members' underdog bonuses), then the circle is rescored.
 */
async function removeFromCircle(tournamentId: string, userId: string) {
  await prisma.$transaction([
    prisma.vote.deleteMany({ where: { tournamentId, userId } }),
    prisma.tournamentMember.deleteMany({ where: { tournamentId, userId } }),
  ]);
  await recalculateTournamentScores(tournamentId);
}

export async function leaveCircleForCurrentUser(tournamentId: string) {
  const user = await getCurrentUserOrThrow();
  const circle = await prisma.tournament.findFirst({
    where: { id: tournamentId, members: { some: { userId: user.id } } },
    select: { id: true, ownerId: true },
  });
  if (!circle) throw new HttpError("Not found", 404);
  if (circle.ownerId === user.id) {
    throw new HttpError("Hand the circle to another member, or delete it, before you leave", 400);
  }
  await removeFromCircle(circle.id, user.id);
  return { left: true };
}

export async function removeMemberForCurrentUser(tournamentId: string, memberUserId: string) {
  const user = await getCurrentUserOrThrow();
  const circle = await circleOwnedBy(tournamentId, user.id);
  if (memberUserId === user.id) {
    throw new HttpError("You can't remove yourself; hand the circle over or delete it instead", 400);
  }
  const member = await prisma.tournamentMember.findUnique({
    where: { tournamentId_userId: { tournamentId: circle.id, userId: memberUserId } },
    select: { id: true },
  });
  if (!member) throw new HttpError("Member not found", 404);
  await removeFromCircle(circle.id, memberUserId);
  return { removed: true };
}

/** A new join code; the old one stops working at once. */
export async function regenerateJoinCodeForCurrentUser(tournamentId: string) {
  const user = await getCurrentUserOrThrow();
  const circle = await circleOwnedBy(tournamentId, user.id);
  const joinCode = await generateUniqueJoinCode();
  await prisma.tournament.update({ where: { id: circle.id }, data: { joinCode } });
  return { joinCode };
}

export async function transferOwnershipForCurrentUser(tournamentId: string, newOwnerUserId?: string) {
  const user = await getCurrentUserOrThrow();
  const circle = await circleOwnedBy(tournamentId, user.id);
  if (!newOwnerUserId || typeof newOwnerUserId !== "string") {
    throw new HttpError("ownerId is required", 400);
  }
  if (newOwnerUserId === user.id) throw new HttpError("You already own this circle", 400);
  const member = await prisma.tournamentMember.findUnique({
    where: { tournamentId_userId: { tournamentId: circle.id, userId: newOwnerUserId } },
    select: { id: true },
  });
  if (!member) throw new HttpError("The new owner must be a member of the circle", 400);
  await prisma.tournament.update({ where: { id: circle.id }, data: { ownerId: newOwnerUserId } });
  return { ownerId: newOwnerUserId };
}

/** Deletes the circle with its members and picks. The owner must type the circle's name. */
export async function deleteCircleForCurrentUser(tournamentId: string, confirmName?: string) {
  const user = await getCurrentUserOrThrow();
  const circle = await circleOwnedBy(tournamentId, user.id);
  if ((confirmName ?? "").trim() !== circle.name.trim()) {
    throw new HttpError("Type the circle's name exactly to confirm", 400);
  }
  await prisma.tournament.delete({ where: { id: circle.id } });
  return { deleted: true };
}

/** What the circle settings page shows. Members see the member list; only the owner sees the code. */
export async function getCircleSettingsForUser(tournamentId: string, userId: string) {
  const circle = await prisma.tournament.findFirst({
    where: {
      id: tournamentId,
      OR: [{ ownerId: userId }, { members: { some: { userId } } }],
    },
    select: {
      id: true,
      name: true,
      season: true,
      ownerId: true,
      joinCode: true,
      members: {
        orderBy: [{ score: "desc" }, { createdAt: "asc" }],
        select: {
          userId: true,
          score: true,
          createdAt: true,
          user: { select: { name: true, username: true, avatarUrl: true } },
        },
      },
    },
  });
  if (!circle) return null;
  const isOwner = circle.ownerId === userId;
  return {
    id: circle.id,
    name: circle.name,
    season: circle.season,
    ownerId: circle.ownerId,
    isOwner,
    joinCode: isOwner ? circle.joinCode : null,
    members: circle.members,
  };
}
