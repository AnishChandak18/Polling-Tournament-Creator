import { prisma } from "@/lib/prisma";

/** Recomputes every member's score in one circle: one point per pick that matched the winner. */
export async function recalculateTournamentScores(tournamentId: string) {
  const votes = await prisma.vote.findMany({
    where: { tournamentId, match: { winnerTeam: { not: null } } },
    select: { userId: true, teamVoted: true, match: { select: { winnerTeam: true } } },
  });

  const scoreByUserId = new Map<string, number>();
  for (const v of votes) {
    if (v.teamVoted === v.match.winnerTeam) {
      scoreByUserId.set(v.userId, (scoreByUserId.get(v.userId) ?? 0) + 1);
    }
  }

  const members = await prisma.tournamentMember.findMany({
    where: { tournamentId },
    select: { id: true, userId: true, score: true },
  });

  const changed = members.filter((m) => m.score !== (scoreByUserId.get(m.userId) ?? 0));
  if (changed.length === 0) return;
  await prisma.$transaction(
    changed.map((m) =>
      prisma.tournamentMember.update({
        where: { id: m.id },
        data: { score: scoreByUserId.get(m.userId) ?? 0 },
      })
    )
  );
}
