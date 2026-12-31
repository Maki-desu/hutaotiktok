import { describe, expect, it } from "vitest";
import { validateTaotikUsername } from "./user-profile";

describe("user-profile", () => {
  it("rejects empty or single-character usernames", () => {
    expect(validateTaotikUsername("").valid).toBe(false);
    expect(validateTaotikUsername("   ").valid).toBe(false);
    expect(validateTaotikUsername("a").valid).toBe(false);
  });

  it("accepts valid usernames and collapses repeated whitespace", () => {
    const res = validateTaotikUsername("  maki   sensei_1.0  ");
    expect(res.valid).toBe(true);
    expect(res.normalized).toBe("maki sensei_1.0");
    expect(res.error).toBeNull();
  });

  it("rejects usernames longer than 24 characters or containing invalid symbols", () => {
    expect(validateTaotikUsername("x".repeat(25)).valid).toBe(false);
    expect(validateTaotikUsername("bad@name!").valid).toBe(false);
  });
});
