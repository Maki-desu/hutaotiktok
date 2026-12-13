import { describe, expect, it } from "vitest";
import {
  CHIBI_CLICK_PROMPTS,
  CHIBI_OPEN_PROMPT,
  getActiveChibiPrompt,
  getNextChibiPromptIndex,
  getSqueezeAnimationVariant,
} from "./chibi-reveal-prompts";

describe("chibi reveal speech bubble prompts", () => {
  it("provides exactly 4 distinct playful click-me phrases", () => {
    expect(CHIBI_CLICK_PROMPTS).toHaveLength(4);
    expect(new Set(CHIBI_CLICK_PROMPTS).size).toBe(4);
    expect(CHIBI_CLICK_PROMPTS[0].toLowerCase()).toContain("click");
  });

  it("cycles smoothly through all 4 indices and wraps back to 0", () => {
    expect(getNextChibiPromptIndex(0)).toBe(1);
    expect(getNextChibiPromptIndex(1)).toBe(2);
    expect(getNextChibiPromptIndex(2)).toBe(3);
    expect(getNextChibiPromptIndex(3)).toBe(0);
    expect(getNextChibiPromptIndex(-1)).toBe(0);
    expect(getNextChibiPromptIndex(Number.NaN)).toBe(1);
  });

  it("returns the active closed phrase or the hide label when open", () => {
    expect(getActiveChibiPrompt(false, 0)).toBe(CHIBI_CLICK_PROMPTS[0]);
    expect(getActiveChibiPrompt(false, 2)).toBe(CHIBI_CLICK_PROMPTS[2]);
    expect(getActiveChibiPrompt(false, 6)).toBe(CHIBI_CLICK_PROMPTS[2]);
    expect(getActiveChibiPrompt(true, 0)).toBe(CHIBI_OPEN_PROMPT);
    expect(getActiveChibiPrompt(true, 3)).toBe(CHIBI_OPEN_PROMPT);
  });

  it("alternates squeeze animation variants on every tap without remounting", () => {
    expect(getSqueezeAnimationVariant(0)).toBe("none");
    expect(getSqueezeAnimationVariant(-2)).toBe("none");
    expect(getSqueezeAnimationVariant(1)).toBe("a");
    expect(getSqueezeAnimationVariant(2)).toBe("b");
    expect(getSqueezeAnimationVariant(3)).toBe("a");
  });
});
