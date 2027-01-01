import { describe, expect, it } from "vitest";
import scard from "@/lib/__fixtures__/cricbuzz-scard.json";
import comm from "@/lib/__fixtures__/cricbuzz-comm.json";
import { inferWinnerFromScoreboard } from "@/lib/match-result";
import {
  formatInnings,
  inningsForTeam,
  commentaryKind,
  parseCommentary,
  parseInnings,
  parseMiniscore,
  parseStatusLine,
} from "@/lib/live-score";

describe("Cricbuzz scard", () => {
  const innings = parseInnings(scard);

  it("reads each innings", () => {
    expect(innings).toEqual([
      { team: "Kolkata Knight Riders", teamShort: "KKR", runs: 174, wickets: 8, overs: "20" },
      { team: "Royal Challengers Bengaluru", teamShort: "RCB", runs: 177, wickets: 3, overs: "16.2" },
    ]);
  });

  it("finds a team's innings by name and formats it", () => {
    expect(formatInnings(inningsForTeam(innings, "Royal Challengers Bengaluru"))).toBe("177/3");
    expect(formatInnings(inningsForTeam(innings, "Chennai Super Kings"))).toBe("—");
  });

  it("reads the status line and the winner", () => {
    expect(parseStatusLine(scard)).toBe("Royal Challengers Bengaluru won by 7 wkts");
    expect(inferWinnerFromScoreboard(scard, "Kolkata Knight Riders", "Royal Challengers Bengaluru")).toBe(
      "Royal Challengers Bengaluru"
    );
  });

  it("reads the newer lower-case scorecard shape", () => {
    const v2 = { scorecard: [{ batteamname: "Mumbai Indians", batteamsname: "MI", score: 201, wickets: 10, overs: 19.4 }] };
    expect(parseInnings(v2)).toEqual([{ team: "Mumbai Indians", teamShort: "MI", runs: 201, wickets: 10, overs: "19.4" }]);
    expect(formatInnings(parseInnings(v2)[0])).toBe("201");
  });
});

describe("parseCommentary", () => {
  it("reads commentaryList and fills in bold placeholders", () => {
    expect(parseCommentary(comm)).toEqual([
      { text: "Narine to Kohli, FOUR, driven through the covers", over: "16.2", kind: "boundary" },
      { text: "Strategic timeout", over: null, kind: "other" },
    ]);
  });

  it("is empty without a commentary payload", () => {
    expect(parseCommentary(null)).toEqual([]);
  });
});

describe("commentaryKind", () => {
  it("trusts the Cricbuzz event tag", () => {
    expect(commentaryKind("Bumrah to Head, out Caught by Pant", "WICKET")).toBe("wicket");
    expect(commentaryKind("Bumrah to Head, SIX", "SIX")).toBe("boundary");
    expect(commentaryKind("Bumrah to Head, FOUR, brings up fifty", "FOUR,FIFTY")).toBe("boundary");
    expect(commentaryKind("Out of the attack after this over", "over-break")).toBe("other");
  });

  it("falls back to whole words in the text", () => {
    expect(commentaryKind("Bumrah to Head, out Caught by Pant", "NONE")).toBe("wicket");
    expect(commentaryKind("Bumrah to Head, FOUR, through cover")).toBe("boundary");
    expect(commentaryKind("Bumrah to Head, no run, played without a shot")).toBe("other");
    expect(commentaryKind("Fourth over of the spell")).toBe("other");
  });
});

describe("parseMiniscore", () => {
  it("reads batters, bowler and pace from Cricbuzz comm", () => {
    const m = parseMiniscore(comm, scard);
    expect(m.striker).toEqual({ name: "Virat Kohli", runs: 59, balls: 31, fours: 6, sixes: 2 });
    expect(m.nonStriker).toMatchObject({ name: "Rajat Patidar", runs: 17, balls: 12 });
    expect(m.bowler).toEqual({ name: "Sunil Narine", overs: "3.2", maidens: 0, runs: 29, wickets: 1 });
    expect(m.pace).toEqual({
      currentRunRate: 10.84,
      requiredRunRate: 1.09,
      target: 175,
      partnership: { runs: 41, balls: 25 },
      lastWicket: "Phil Salt c Rinku Singh b Narine 34(19) - 136/3 in 12.1 ov.",
      recentOvers: "... 1 4 0 1 1 6 | 4",
    });
  });

  it("reads the lower-case variant", () => {
    const m = parseMiniscore({
      miniscore: {
        batsmanstriker: { name: "Rohit Sharma", runs: 12, balls: 9 },
        bowlerstriker: { name: "Jasprit Bumrah", overs: "2", maidens: 1, runs: 8, wickets: 2 },
        crr: 7.5,
        rrr: 0,
      },
    });
    expect(m.striker).toMatchObject({ name: "Rohit Sharma", runs: 12, balls: 9 });
    expect(m.bowler).toMatchObject({ name: "Jasprit Bumrah", wickets: 2 });
    expect(m.pace.currentRunRate).toBe(7.5);
    expect(m.pace.requiredRunRate).toBeNull();
  });

  it("falls back to the scorecard's run rate and is empty without commentary", () => {
    const m = parseMiniscore(null, scard);
    expect(m.striker).toBeNull();
    expect(m.bowler).toBeNull();
    expect(m.pace.currentRunRate).toBe(10.84);
    expect(parseMiniscore(null, null).pace.currentRunRate).toBeNull();
  });

  it("works the run rate out from runs and overs when none is given (16.2 overs = 98 balls)", () => {
    const sb = { scoreCard: [{ batTeamDetails: { batTeamName: "Chennai Super Kings" }, scoreDetails: { runs: 150, wickets: 4, overs: 16.2 } }] };
    expect(parseMiniscore(null, sb).pace.currentRunRate).toBe(9.18);
  });
});
