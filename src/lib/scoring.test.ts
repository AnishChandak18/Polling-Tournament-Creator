import { describe, expect, it } from "vitest";
import {
  computeCircleScores,
  doubleWeekKey,
  isUnderdogPick,
  pickSplit,
  type ScoringMatch,
  type ScoringVote,
} from "@/lib/scoring";

const day = (n: number) => new Date(Date.UTC(2027, 3, n, 14, 0)); // April 2027, 7:30pm IST
const m = (id: string, n: number, winnerTeam: string | null): ScoringMatch => ({ id, matchDate: day(n), winnerTeam });
const v = (userId: string, matchId: string, teamVoted: string, doubled = false): ScoringVote => ({
  userId,
  matchId,
  teamVoted,
  doubled,
});

describe("doubleWeekKey", () => {
  it("groups matches by Monday-to-Sunday weeks in India time", () => {
    // 2027-04-05 is a Monday.
    expect(doubleWeekKey(day(5))).toBe("2027-04-05");
    expect(doubleWeekKey(day(11))).toBe("2027-04-05"); // Sunday
    expect(doubleWeekKey(day(12))).toBe("2027-04-12");
  });

  it("uses India time: Sunday 19:00 UTC is already Monday in India", () => {
    expect(doubleWeekKey(new Date(Date.UTC(2027, 3, 11, 19, 0)))).toBe("2027-04-12");
  });
});

describe("pick split and underdog", () => {
  it("counts picks per team", () => {
    expect(pickSplit(["A", "B", "A"])).toEqual({ total: 3, byTeam: { A: 2, B: 1 } });
  });

  it("an underdog is picked by fewer than half; an even split is not an underdog", () => {
    const split = pickSplit(["A", "A", "B"]);
    expect(isUnderdogPick(split, "B")).toBe(true);
    expect(isUnderdogPick(split, "A")).toBe(false);
    expect(isUnderdogPick(pickSplit(["A", "B"]), "A")).toBe(false);
    expect(isUnderdogPick(pickSplit([]), "A")).toBe(false);
  });
});

describe("computeCircleScores", () => {
  it("gives 1 point per correct pick and nothing for no result or undecided matches", () => {
    const s = computeCircleScores({
      matches: [m("1", 1, "A"), m("2", 2, null), m("3", 3, "B")],
      votes: [v("u", "1", "A"), v("u", "2", "A"), v("u", "3", "A"), v("x", "1", "A"), v("x", "3", "A")],
      userIds: ["u", "x", "idle"],
    });
    expect(s.get("u")).toMatchObject({ correct: 1, bonus: 0, total: 1 });
    expect(s.get("idle")).toMatchObject({ correct: 0, total: 0 });
  });

  it("adds an underdog bonus for a correct minority pick", () => {
    const s = computeCircleScores({
      matches: [m("1", 1, "B")],
      votes: [v("a", "1", "A"), v("b", "1", "A"), v("c", "1", "B")],
      userIds: ["a", "b", "c"],
    });
    expect(s.get("c")).toMatchObject({ correct: 1, underdog: 1, total: 2 });
    expect(s.get("a")).toMatchObject({ total: 0 });
  });

  it("adds a streak bonus for every 3 correct in a row; a wrong pick resets the run", () => {
    const matches = [1, 2, 3, 4, 5, 6, 7].map((n) => m(String(n), n, "A"));
    const picks = ["A", "A", "A", "B", "A", "A", "A"];
    // Keep A the majority so no underdog bonus muddles the count.
    const votes = picks.flatMap((t, i) => [v("u", String(i + 1), t), v("f1", String(i + 1), "A"), v("f2", String(i + 1), "A")]);
    const s = computeCircleScores({ matches, votes, userIds: ["u", "f1"] });
    expect(s.get("u")).toMatchObject({ correct: 6, streak: 2, total: 8 });
    expect(s.get("f1")).toMatchObject({ correct: 7, streak: 2, total: 9 });
  });

  it("a missed match breaks the streak, a no-result match doesn't, and the run starts at the first pick", () => {
    const matches = [m("0", 1, "A"), m("1", 2, "A"), m("2", 3, "A"), m("nr", 4, null), m("3", 5, "A"), m("4", 6, "A"), m("5", 7, "A")];
    const votes = [
      // joined late: no pick on match 0 (doesn't count as missed)
      v("u", "1", "A"),
      v("u", "2", "A"),
      v("u", "3", "A"), // 3 in a row across the no-result match → +1
      // missed match 4 → reset
      v("u", "5", "A"),
    ];
    const s = computeCircleScores({ matches, votes, userIds: ["u"] });
    expect(s.get("u")).toMatchObject({ correct: 4, streak: 1 });
  });

  it("a correct double earns 1 extra; a wrong double costs nothing", () => {
    const s = computeCircleScores({
      matches: [m("1", 5, "A"), m("2", 12, "B")],
      votes: [v("u", "1", "A", true), v("u", "2", "A", true), v("f", "1", "A"), v("f", "2", "A")],
      userIds: ["u"],
    });
    expect(s.get("u")).toMatchObject({ correct: 1, double: 1, total: 2 });
  });

  it("only the first double of a week counts", () => {
    const s = computeCircleScores({
      matches: [m("1", 5, "A"), m("2", 6, "A")],
      votes: [v("u", "1", "A", true), v("u", "2", "A", true), v("f", "1", "A"), v("f", "2", "A")],
      userIds: ["u"],
    });
    expect(s.get("u")?.double).toBe(1);
  });

  it("bonuses stack: an underdog double that completes a streak", () => {
    const matches = [m("1", 5, "A"), m("2", 6, "A"), m("3", 7, "B")];
    const votes = [
      v("u", "1", "A"),
      v("u", "2", "A"),
      v("u", "3", "B", true),
      v("f", "3", "A"),
      v("g", "3", "A"),
    ];
    const s = computeCircleScores({ matches, votes, userIds: ["u"] });
    expect(s.get("u")).toMatchObject({ correct: 3, underdog: 1, streak: 1, double: 1, bonus: 3, total: 6 });
  });
});
