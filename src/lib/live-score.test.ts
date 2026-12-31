import { describe, expect, it } from "vitest";
import scard from "@/lib/__fixtures__/cricbuzz-scard.json";
import comm from "@/lib/__fixtures__/cricbuzz-comm.json";
import { inferWinnerFromScoreboard } from "@/lib/match-result";
import { formatInnings, inningsForTeam, parseCommentary, parseInnings, parseStatusLine } from "@/lib/live-score";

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

describe("CricAPI match_info", () => {
  const data = {
    status: "Mumbai Indians won by 5 wkts",
    matchWinner: "Mumbai Indians",
    score: [
      { r: 180, w: 6, o: 20, inning: "Chennai Super Kings Inning 1" },
      { r: 181, w: 5, o: 19.1, inning: "Mumbai Indians Inning 1" },
    ],
  };

  it("reads innings, status and winner", () => {
    expect(formatInnings(inningsForTeam(parseInnings(data), "Mumbai Indians"))).toBe("181/5");
    expect(parseStatusLine(data)).toBe("Mumbai Indians won by 5 wkts");
    expect(inferWinnerFromScoreboard(data, "Chennai Super Kings", "Mumbai Indians")).toBe("Mumbai Indians");
  });

  it("does not show the API's own success flag as the match status", () => {
    expect(parseStatusLine({ status: "success", data: { score: [] } })).toBeNull();
  });
});

describe("parseCommentary", () => {
  it("reads commentaryList and fills in bold placeholders", () => {
    expect(parseCommentary(comm)).toEqual([
      { text: "Narine to Kohli, FOUR, driven through the covers", over: "16.2" },
      { text: "Strategic timeout", over: null },
    ]);
  });

  it("is empty for CricAPI, which has no commentary", () => {
    expect(parseCommentary(null)).toEqual([]);
  });
});
