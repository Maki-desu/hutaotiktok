import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SIMPLE_MODE_STATE,
  getSimpleModeAccentLabel,
  loadSimpleModeState,
  normalizeSimpleModeState,
  resolveSimpleModeAccentHex,
  resolveSimpleModeTokens,
  saveSimpleModeState,
} from "./simple-mode";

describe("simple-mode pure helpers", () => {
  it("normalizes missing or invalid state safely to defaults", () => {
    expect(normalizeSimpleModeState(null)).toEqual(DEFAULT_SIMPLE_MODE_STATE);
    expect(
      normalizeSimpleModeState({
        enabled: true,
        polarity: "invalid" as "dark",
        accent: "not-a-hex",
      }),
    ).toEqual({
      enabled: true,
      polarity: "dark",
      accent: "monochrome",
    });
    expect(
      normalizeSimpleModeState({
        enabled: true,
        polarity: "light",
        accent: "#2563EB",
      }),
    ).toEqual({
      enabled: true,
      polarity: "light",
      accent: "#2563eb",
    });
  });

  it("computes monochrome Black & White and White & Black polarity tokens cleanly", () => {
    const darkMono = resolveSimpleModeTokens({
      enabled: true,
      polarity: "dark",
      accent: "monochrome",
    });
    expect(darkMono["--background"]).toBe("0 0% 4%");
    expect(darkMono["--foreground"]).toBe("0 0% 96%");
    expect(darkMono["--primary"]).toBe("0 0% 98%");
    expect(darkMono["--primary-foreground"]).toBe("240 10% 6%");

    const lightMono = resolveSimpleModeTokens({
      enabled: true,
      polarity: "light",
      accent: "monochrome",
    });
    expect(lightMono["--background"]).toBe("0 0% 100%");
    expect(lightMono["--foreground"]).toBe("240 10% 6%");
    expect(lightMono["--primary"]).toBe("240 10% 6%");
    expect(lightMono["--primary-foreground"]).toBe("0 0% 98%");
  });

  it("keeps canvas strictly black or white while honoring custom accent colors", () => {
    const darkBlue = resolveSimpleModeTokens({
      enabled: true,
      polarity: "dark",
      accent: "#2563eb",
    });
    expect(darkBlue["--background"]).toBe("0 0% 4%");
    expect(darkBlue["--primary"]).toContain("221 ");
    expect(darkBlue["--ring"]).toBe(darkBlue["--primary"]);

    const lightEmerald = resolveSimpleModeTokens({
      enabled: true,
      polarity: "light",
      accent: "#059669",
    });
    expect(lightEmerald["--background"]).toBe("0 0% 100%");
    expect(lightEmerald["--primary"]).toContain("161 ");
    expect(lightEmerald["--primary-foreground"]).toBe("0 0% 98%");
  });

  it("resolves accent hex and human labels", () => {
    expect(
      resolveSimpleModeAccentHex({ enabled: true, polarity: "dark", accent: "monochrome" }),
    ).toBe("#fafafa");
    expect(
      resolveSimpleModeAccentHex({ enabled: true, polarity: "light", accent: "monochrome" }),
    ).toBe("#09090b");
    expect(
      resolveSimpleModeAccentHex({ enabled: true, polarity: "dark", accent: "#e11d48" }),
    ).toBe("#e11d48");

    expect(getSimpleModeAccentLabel("monochrome")).toBe("Mono");
    expect(getSimpleModeAccentLabel("#2563eb")).toBe("Blue");
    expect(getSimpleModeAccentLabel("#12ab34")).toBe("#12AB34");
  });
});

describe("simple-mode persistence", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("persists enabled, polarity, and accent patches", () => {
    expect(loadSimpleModeState()).toEqual(DEFAULT_SIMPLE_MODE_STATE);

    const enabled = saveSimpleModeState({ enabled: true, polarity: "light" });
    expect(enabled).toEqual({ enabled: true, polarity: "light", accent: "monochrome" });
    expect(loadSimpleModeState()).toEqual(enabled);

    const accented = saveSimpleModeState({ accent: "#e11d48" });
    expect(accented).toEqual({ enabled: true, polarity: "light", accent: "#e11d48" });
    expect(loadSimpleModeState()).toEqual(accented);

    const disabled = saveSimpleModeState({ enabled: false });
    expect(disabled).toEqual({ enabled: false, polarity: "light", accent: "#e11d48" });
    expect(loadSimpleModeState()).toEqual(disabled);
  });
});
