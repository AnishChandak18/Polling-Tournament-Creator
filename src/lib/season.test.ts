import { describe, expect, it } from "vitest";
import { defaultSeason, parseSeason } from "@/lib/season";

describe("defaultSeason", () => {
  it("is this year until June, next year from July", () => {
    expect(defaultSeason(new Date("2027-03-01T00:00:00Z"))).toBe("2027");
    expect(defaultSeason(new Date("2027-06-30T23:00:00Z"))).toBe("2027");
    expect(defaultSeason(new Date("2026-07-01T00:00:00Z"))).toBe("2027");
    expect(defaultSeason(new Date("2026-12-20T00:00:00Z"))).toBe("2027");
  });
});

describe("parseSeason", () => {
  const now = new Date("2026-12-20T00:00:00Z");
  it("reads a year out of free text", () => {
    expect(parseSeason("2027", now)).toBe("2027");
    expect(parseSeason(" IPL 2026 ", now)).toBe("2026");
  });
  it("rejects text without a plausible IPL year", () => {
    expect(parseSeason("", now)).toBeNull();
    expect(parseSeason("next year", now)).toBeNull();
    expect(parseSeason("2007", now)).toBeNull();
    expect(parseSeason("2031", now)).toBeNull();
  });
});
