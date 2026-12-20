import { prisma } from "@/lib/prisma";
import { getCurrentUserOrThrow } from "@/lib/currentUser";
import { defaultSeason, parseSeason } from "@/lib/season";
import { HttpError } from "@/services/server/api/errors";
import { generateUniqueJoinCode } from "@/services/server/circle-invite";
import { listUserTournaments } from "@/services/server/tournaments";

export async function listTournamentsForCurrentUser() {
  const user = await getCurrentUserOrThrow();
  const tournaments = await listUserTournaments(user.id);
  return { tournaments };
}

export async function createTournamentForCurrentUser(input: {
  name?: string;
  season?: string;
}) {
  const user = await getCurrentUserOrThrow();
  const name = input?.name?.trim();
  if (!name) {
    throw new HttpError("name is required", 400);
  }

  const season = input?.season?.trim() ? parseSeason(input.season) : defaultSeason();
  if (!season) {
    throw new HttpError("Season must be an IPL year, e.g. 2027", 400);
  }

  const joinCode = await generateUniqueJoinCode();
  const tournament = await prisma.tournament.create({
    data: {
      name,
      season,
      ownerId: user.id,
      joinCode,
      members: {
        create: { userId: user.id },
      },
    },
    select: { id: true },
  });

  return { tournamentId: tournament.id };
}

export async function getTournamentForCurrentUserById(tournamentId: string) {
  const user = await getCurrentUserOrThrow();

  const tournament = await prisma.tournament.findFirst({
    where: {
      id: tournamentId,
      OR: [{ ownerId: user.id }, { members: { some: { userId: user.id } } }],
    },
    select: {
      id: true,
      name: true,
      season: true,
      type: true,
      status: true,
      ownerId: true,
    },
  });
  if (!tournament) {
    throw new HttpError("Not found", 404);
  }

  const matches = await prisma.match.findMany({
    where: { season: tournament.season },
    orderBy: { matchDate: "asc" },
    select: {
      id: true,
      iplMatchId: true,
      matchDate: true,
      venue: true,
      team1: true,
      team2: true,
      displayMeta: true,
      status: true,
      winnerTeam: true,
    },
  });

  return { tournament: { ...tournament, matches } };
}
