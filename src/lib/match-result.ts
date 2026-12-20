/**
 * Pure helpers for match status and turning cricket-API payloads into a winning team.
 * Kept free of Prisma / network so they can be unit-tested.
 */

/** ~T20 window: after this from kickoff, treat match as finished for UI status. */
export const MATCH_ASSUMED_DURATION_MS = 5.5 * 60 * 60 * 1000;

export type MatchStatusValue = "UPCOMING" | "LIVE" | "COMPLETED" | "NO_RESULT";

/**
 * How long after the scheduled end we keep asking the API for a result. After this a
 * match without a winner is left alone (it scores nothing) instead of being retried forever.
 */
export const RESULT_LOOKUP_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Status a match should have at `nowMs`. A match with a recorded winner is final and
 * stays COMPLETED, so a result set early (or by the owner) can never reopen voting.
 */
export function nextMatchStatus(
  match: { matchDate: Date; winnerTeam: string | null; status?: string },
  nowMs: number
): MatchStatusValue {
  if (match.winnerTeam) return "COMPLETED";
  if (match.status === "NO_RESULT") return "NO_RESULT";
  const start = match.matchDate.getTime();
  if (nowMs >= start + MATCH_ASSUMED_DURATION_MS) return "COMPLETED";
  if (nowMs >= start) return "LIVE";
  return "UPCOMING";
}

export function normalizeName(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function containsTeam(normalizedText: string, team: string) {
  const t = normalizeName(team);
  if (!t) return false;
  return ` ${normalizedText} `.includes(` ${t} `);
}

/**
 * Map free text that names one team (e.g. "Mumbai Indians") onto team1/team2.
 * Returns null when neither or both teams appear, so ambiguous text never picks a winner.
 */
export function matchTeamName(text: string, team1: string, team2: string): string | null {
  const n = normalizeName(text);
  if (!n) return null;
  const has1 = containsTeam(n, team1);
  const has2 = containsTeam(n, team2);
  if (has1 && !has2) return team1;
  if (has2 && !has1) return team2;
  return null;
}

/** Text about the coin toss ("X won the toss and elected to bat") is never a match result. */
function isTossText(normalizedText: string) {
  return /\btoss\b/.test(normalizedText) || /\b(elected|opted|chose) to (bat|bowl|field)\b/.test(normalizedText);
}

const RESULT_VERBS = ["won", "beat", "beats", "defeated", "win by", "wins by"];

/**
 * Finds "<team> won …" / "<team> beat …" in a result sentence. The team must be the
 * subject (directly before the verb), so "CSK beat MI by 5 runs" resolves to CSK.
 */
function winnerFromResultSentence(text: string, team1: string, team2: string): string | null {
  const n = normalizeName(text);
  if (!n || isTossText(n)) return null;

  const winners = new Set<string>();
  for (const team of [team1, team2]) {
    const t = normalizeName(team);
    if (!t) continue;
    for (const verb of RESULT_VERBS) {
      if (` ${n} `.includes(` ${t} ${verb} `)) winners.add(team);
    }
  }
  return winners.size === 1 ? [...winners][0] : null;
}

function collectStringsDeep(value: unknown, out: string[], depth = 0) {
  if (depth > 4 || out.length > 120) return;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed) out.push(trimmed);
    return;
  }
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectStringsDeep(item, out, depth + 1);
    return;
  }
  for (const v of Object.values(value as Record<string, unknown>)) {
    collectStringsDeep(v, out, depth + 1);
  }
}

export function inferWinnerFromScoreboard(
  scoreboard: unknown,
  team1: string,
  team2: string
): string | null {
  if (!scoreboard || typeof scoreboard !== "object") return null;
  let root = scoreboard as Record<string, unknown>;
  if (root.response && typeof root.response === "object") {
    root = root.response as Record<string, unknown>;
  }

  const directWinner =
    (typeof root.winnerTeamName === "string" && root.winnerTeamName) ||
    (typeof root.winningTeam === "string" && root.winningTeam) ||
    (typeof root.winner === "string" && root.winner) ||
    (typeof root.resultWinnerTeam === "string" && root.resultWinnerTeam) ||
    (typeof root.matchWinner === "string" && root.matchWinner);

  if (typeof directWinner === "string" && directWinner.trim()) {
    const team = matchTeamName(directWinner, team1, team2);
    if (team) return team;
  }

  const teamInfo = (root.teamInfo ?? root.teams) as unknown;
  if (Array.isArray(teamInfo)) {
    for (const t of teamInfo) {
      if (!t || typeof t !== "object") continue;
      const obj = t as Record<string, unknown>;
      const isWinner = obj.isWinner === true || obj.winner === true;
      if (!isWinner) continue;
      for (const key of ["teamName", "name", "shortName"]) {
        const candidate = obj[key];
        if (typeof candidate !== "string") continue;
        const team = matchTeamName(candidate, team1, team2);
        if (team) return team;
      }
    }
  }

  // Last resort: a result sentence somewhere in the payload ("MI won by 5 wkts").
  // Toss lines and sentences naming both teams as winners are ignored.
  const strings: string[] = [];
  collectStringsDeep(scoreboard, strings);
  for (const s of strings) {
    const team = winnerFromResultSentence(s, team1, team2);
    if (team) return team;
  }

  return null;
}

const NO_RESULT_PATTERNS = [
  /\bno result\b/,
  /\babandoned\b/,
  /\bcalled off\b/,
  /\bwashed out\b/,
  /\bcancell?ed\b/,
];

/** True for result text such as "No result", "Match abandoned due to rain". */
export function isNoResultText(text: string): boolean {
  const n = normalizeName(text);
  return NO_RESULT_PATTERNS.some((re) => re.test(n));
}

/**
 * True when a scoreboard payload says the match ended without a winner. Only checked
 * after {@link inferWinnerFromScoreboard} found no winner.
 */
export function isNoResultScoreboard(scoreboard: unknown): boolean {
  if (!scoreboard || typeof scoreboard !== "object") return false;
  const strings: string[] = [];
  collectStringsDeep(scoreboard, strings);
  return strings.some((s) => isNoResultText(s));
}
