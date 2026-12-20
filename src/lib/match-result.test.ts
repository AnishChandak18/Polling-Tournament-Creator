import { describe, expect, it } from "vitest";
import {
  MATCH_ASSUMED_DURATION_MS,
  inferWinnerFromScoreboard,
  isNoResultScoreboard,
  isNoResultText,
  matchTeamName,
  nextMatchStatus,
} from "@/lib/match-result";

const CSK = "Chennai Super Kings";
const MI = "Mumbai Indians";

describe("inferWinnerFromScoreboard", () => {
  it("ignores the toss: 'X won the toss' is not a result", () => {
    const scoreboard = {
      status: "Chennai Super Kings won the toss and opted to bat",
      innings: [{ runs: 180 }],
    };
    expect(inferWinnerFromScoreboard(scoreboard, CSK, MI)).toBeNull();
  });

  it("ignores toss text even when it appears before the real result", () => {
    const scoreboard = {
      tossStatus: "Chennai Super Kings won the toss and elected to bat",
      status: "Mumbai Indians won by 5 wkts",
    };
    expect(inferWinnerFromScoreboard(scoreboard, CSK, MI)).toBe(MI);
  });

  it("reads 'A beat B' as A, even though both teams are named", () => {
    const scoreboard = { status: "Chennai Super Kings beat Mumbai Indians by 12 runs" };
    expect(inferWinnerFromScoreboard(scoreboard, CSK, MI)).toBe(CSK);
  });

  it("uses an explicit winner field first", () => {
    expect(inferWinnerFromScoreboard({ winnerTeamName: "Mumbai Indians" }, CSK, MI)).toBe(MI);
    expect(
      inferWinnerFromScoreboard({ response: { winningTeam: "Chennai Super Kings" } }, CSK, MI)
    ).toBe(CSK);
  });

  it("uses the isWinner flag in a teams array", () => {
    const scoreboard = {
      teamInfo: [
        { name: "Chennai Super Kings", isWinner: false },
        { name: "Mumbai Indians", isWinner: true },
      ],
    };
    expect(inferWinnerFromScoreboard(scoreboard, CSK, MI)).toBe(MI);
  });

  it("returns null for a no-result or abandoned match", () => {
    expect(inferWinnerFromScoreboard({ status: "Match abandoned due to rain" }, CSK, MI)).toBeNull();
    expect(inferWinnerFromScoreboard({ status: "No result" }, CSK, MI)).toBeNull();
  });

  it("returns null for empty or non-object payloads", () => {
    expect(inferWinnerFromScoreboard(null, CSK, MI)).toBeNull();
    expect(inferWinnerFromScoreboard("Mumbai Indians won", CSK, MI)).toBeNull();
  });
});

describe("matchTeamName", () => {
  it("maps text naming exactly one team", () => {
    expect(matchTeamName("Mumbai Indians", CSK, MI)).toBe(MI);
  });

  it("returns null when both or neither team is named", () => {
    expect(matchTeamName("Chennai Super Kings vs Mumbai Indians", CSK, MI)).toBeNull();
    expect(matchTeamName("Gujarat Titans", CSK, MI)).toBeNull();
  });

  it("matches whole words only", () => {
    // "Kings" alone must not match "Chennai Super Kings".
    expect(matchTeamName("Kings", CSK, MI)).toBeNull();
  });
});

describe("nextMatchStatus", () => {
  const kickoff = new Date("2027-04-01T14:00:00Z");
  const at = (offsetMs: number) => kickoff.getTime() + offsetMs;

  it("follows the clock when no winner is recorded", () => {
    const m = { matchDate: kickoff, winnerTeam: null };
    expect(nextMatchStatus(m, at(-60_000))).toBe("UPCOMING");
    expect(nextMatchStatus(m, at(60_000))).toBe("LIVE");
    expect(nextMatchStatus(m, at(MATCH_ASSUMED_DURATION_MS))).toBe("COMPLETED");
  });

  it("keeps a match with a recorded winner COMPLETED, even before the clock says so", () => {
    const m = { matchDate: kickoff, winnerTeam: MI };
    expect(nextMatchStatus(m, at(-60_000))).toBe("COMPLETED");
    expect(nextMatchStatus(m, at(60_000))).toBe("COMPLETED");
  });
});

describe("no-result detection", () => {
  it("recognises washed-out and abandoned matches", () => {
    expect(isNoResultText("No result")).toBe(true);
    expect(isNoResultText("Match abandoned due to rain")).toBe(true);
    expect(isNoResultText("Match called off without a ball bowled")).toBe(true);
    expect(isNoResultScoreboard({ response: { status: "Match abandoned due to rain" } })).toBe(true);
  });

  it("does not fire on normal results or play in progress", () => {
    expect(isNoResultText("Mumbai Indians won by 5 wkts")).toBe(false);
    expect(isNoResultText("Rain stops play")).toBe(false);
    expect(isNoResultScoreboard({ status: "Chennai Super Kings won the toss and opted to bat" })).toBe(false);
    expect(isNoResultScoreboard(null)).toBe(false);
  });

  it("keeps a NO_RESULT match final", () => {
    const m = { matchDate: new Date("2027-04-01T14:00:00Z"), winnerTeam: null, status: "NO_RESULT" };
    expect(nextMatchStatus(m, Date.parse("2027-04-01T15:00:00Z"))).toBe("NO_RESULT");
  });
});
