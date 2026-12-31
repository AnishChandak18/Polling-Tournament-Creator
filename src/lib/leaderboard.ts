import { prisma } from "@/lib/prisma";
import { computeCircleScores } from "@/lib/scoring";

/**
 * Recomputes every member's score in one circle (see `@/lib/scoring` for the rules) and
 * writes only the rows that changed.
 */
export async function recalculateTournamentScores(tournamentId: string) {
  const circle = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      season: true,
      members: { select: { id: true, userId: true, score: true, correctPicks: true, bonusPoints: true } },
    },
  });
  if (!circle) return;

  const [matches, votes] = await Promise.all([
    prisma.match.findMany({
      where: { season: circle.season, status: { in: ["COMPLETED", "NO_RESULT"] } },
      select: { id: true, matchDate: true, winnerTeam: true },
    }),
    prisma.vote.findMany({
      where: { tournamentId, match: { status: { in: ["COMPLETED", "NO_RESULT"] } } },
      select: { userId: true, matchId: true, teamVoted: true, doubled: true },
    }),
  ]);

  const scores = computeCircleScores({
    matches,
    votes,
    userIds: circle.members.map((m) => m.userId),
  });

  const changed = circle.members.flatMap((m) => {
    const s = scores.get(m.userId)!;
    if (m.score === s.total && m.correctPicks === s.correct && m.bonusPoints === s.bonus) return [];
    return [{ id: m.id, score: s.total, correctPicks: s.correct, bonusPoints: s.bonus }];
  });
  if (changed.length === 0) return;
  await prisma.$transaction(
    changed.map(({ id, ...data }) => prisma.tournamentMember.update({ where: { id }, data }))
  );
}
