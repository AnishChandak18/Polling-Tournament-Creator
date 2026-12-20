/**
 * Circle scoring rules (pure; no database access).
 *
 * - Correct pick: 1 point.
 * - Double-up: one pick per week (Monday–Sunday, India time) can be marked "double";
 *   if it is correct it earns 1 extra point. A wrong double costs nothing.
 * - Underdog bonus: +1 for a correct pick of the team fewer than half of the circle picked.
 * - Streak bonus: +1 for every 3 correct picks in a row. A wrong or missed pick resets the
 *   run; matches with no result are skipped. The run starts at the player's first pick
 *   in the circle, so joining late doesn't count as missed matches.
 *
 * Matches without a winner (upcoming, live, no result) never score.
 */

export const STREAK_LENGTH = 3;

export type ScoringMatch = {
  id: string;
  matchDate: Date;
  winnerTeam: string | null;
};

export type ScoringVote = {
  userId: string;
  matchId: string;
  teamVoted: string;
  doubled: boolean;
};

export type ScoreBreakdown = {
  /** Number of correct picks. */
  correct: number;
  underdog: number;
  streak: number;
  double: number;
  /** Bonus points: underdog + streak + double. */
  bonus: number;
  total: number;
};

export const emptyBreakdown = (): ScoreBreakdown => ({
  correct: 0,
  underdog: 0,
  streak: 0,
  double: 0,
  bonus: 0,
  total: 0,
});

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The double-up week a match belongs to: the date (YYYY-MM-DD) of its Monday in India time. */
export function doubleWeekKey(matchDate: Date): string {
  const ist = new Date(matchDate.getTime() + IST_OFFSET_MS);
  const daysSinceMonday = (ist.getUTCDay() + 6) % 7;
  const monday = new Date(ist.getTime() - daysSinceMonday * DAY_MS);
  return monday.toISOString().slice(0, 10);
}

export type PickSplit = { total: number; byTeam: Record<string, number> };

/** How many picks each team got on one match in one circle. */
export function pickSplit(teamsVoted: readonly string[]): PickSplit {
  const byTeam: Record<string, number> = {};
  for (const t of teamsVoted) byTeam[t] = (byTeam[t] ?? 0) + 1;
  return { total: teamsVoted.length, byTeam };
}

/** True when `team` was picked by fewer than half of the circle's picks on the match. */
export function isUnderdogPick(split: PickSplit, team: string): boolean {
  if (split.total === 0) return false;
  return (split.byTeam[team] ?? 0) * 2 < split.total;
}

export function computeCircleScores(input: {
  matches: readonly ScoringMatch[];
  votes: readonly ScoringVote[];
  userIds: readonly string[];
}): Map<string, ScoreBreakdown> {
  const scores = new Map<string, ScoreBreakdown>();
  for (const id of input.userIds) scores.set(id, emptyBreakdown());

  const matches = [...input.matches].sort((a, b) => a.matchDate.getTime() - b.matchDate.getTime());
  const matchById = new Map(matches.map((m) => [m.id, m]));

  const votesByMatch = new Map<string, ScoringVote[]>();
  const voteByUserMatch = new Map<string, ScoringVote>();
  for (const v of input.votes) {
    if (!matchById.has(v.matchId)) continue;
    const list = votesByMatch.get(v.matchId) ?? [];
    list.push(v);
    votesByMatch.set(v.matchId, list);
    voteByUserMatch.set(`${v.userId}:${v.matchId}`, v);
  }

  // Only the first doubled pick of each week counts (the vote API allows one; this guards
  // against anything else).
  const countedDouble = new Set<string>();
  const doubleWeeksUsed = new Set<string>();
  for (const m of matches) {
    for (const v of votesByMatch.get(m.id) ?? []) {
      if (!v.doubled) continue;
      const key = `${v.userId}:${doubleWeekKey(m.matchDate)}`;
      if (doubleWeeksUsed.has(key)) continue;
      doubleWeeksUsed.add(key);
      countedDouble.add(`${v.userId}:${m.id}`);
    }
  }

  for (const userId of input.userIds) {
    const s = scores.get(userId)!;
    let run = 0;
    let started = false;

    for (const m of matches) {
      const vote = voteByUserMatch.get(`${userId}:${m.id}`);
      if (vote) started = true;
      if (!started || !m.winnerTeam) continue; // before first pick, or no winner yet / no result

      const correct = vote?.teamVoted === m.winnerTeam;
      if (!correct) {
        run = 0;
        continue;
      }

      s.correct += 1;
      if (countedDouble.has(`${userId}:${m.id}`)) s.double += 1;
      const split = pickSplit((votesByMatch.get(m.id) ?? []).map((v) => v.teamVoted));
      if (isUnderdogPick(split, vote!.teamVoted)) s.underdog += 1;
      run += 1;
      if (run % STREAK_LENGTH === 0) s.streak += 1;
    }

    s.bonus = s.underdog + s.streak + s.double;
    s.total = s.correct + s.bonus;
  }

  return scores;
}
