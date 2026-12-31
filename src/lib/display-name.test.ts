import { describe, expect, it } from "vitest";
import { publicDisplayName, publicHandleLine, publicInitial } from "@/lib/display-name";

describe("display-name", () => {
  it("prefers name, then @username, then the fallback", () => {
    expect(publicDisplayName({ name: "Anish", username: "ani" })).toBe("Anish");
    expect(publicDisplayName({ name: "  ", username: "ani" })).toBe("@ani");
    expect(publicDisplayName({ name: null, username: null })).toBe("Player");
    expect(publicDisplayName({}, "Someone")).toBe("Someone");
  });

  it("never derives anything from an email address", () => {
    const withEmail = { name: null, username: null, email: "private@example.com" };
    expect(publicDisplayName(withEmail)).toBe("Player");
    expect(publicInitial(withEmail)).toBe("?");
    expect(publicHandleLine(withEmail)).toBeNull();
  });

  it("shows the handle line only under a real name", () => {
    expect(publicHandleLine({ name: "Anish", username: "ani" })).toBe("@ani");
    expect(publicHandleLine({ name: null, username: "ani" })).toBeNull();
  });

  it("builds initials from public fields", () => {
    expect(publicInitial({ name: "anish" })).toBe("A");
    expect(publicInitial({ username: "zed" })).toBe("Z");
  });
});
