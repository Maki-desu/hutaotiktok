import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SEASONAL_THEME_CONFIG,
  SEASONAL_SNOW_HIDDEN_KEY,
  SEASONAL_THEME_CACHE_KEY,
  deriveEffectiveSeasonalTheme,
  getEffectiveSeasonalTheme,
  loadCachedSeasonalTheme,
  loadSnowHiddenByUser,
  normalizeSeasonalThemeConfig,
  normalizeSnowIntensity,
  saveCachedSeasonalTheme,
  saveSnowHiddenByUser,
} from "./seasonal-theme";

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => {
      map.clear();
    },
  };
}

describe("seasonal-theme", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("normalizes snow intensity safely", () => {
    expect(normalizeSnowIntensity("gentle")).toBe("gentle");
    expect(normalizeSnowIntensity("NORMAL")).toBe("normal");
    expect(normalizeSnowIntensity(" Heavy ")).toBe("heavy");
    expect(normalizeSnowIntensity("blizzard")).toBe("normal");
    expect(normalizeSnowIntensity(null)).toBe("normal");
  });

  it("defaults to Christmas off and normal intensity", () => {
    expect(loadCachedSeasonalTheme()).toEqual(DEFAULT_SEASONAL_THEME_CONFIG);
    expect(loadSnowHiddenByUser()).toBe(false);
    const effective = getEffectiveSeasonalTheme();
    expect(effective.festiveActive).toBe(false);
    expect(effective.snowActive).toBe(false);
  });

  it("decouples falling snow toggle from festive look when admin enables Christmas", () => {
    const enabledConfig = normalizeSeasonalThemeConfig({
      christmasEnabled: true,
      snowIntensity: "heavy",
      updatedAt: "2026-12-21T10:00:00.000Z",
    });

    const visible = deriveEffectiveSeasonalTheme(enabledConfig, false);
    expect(visible.festiveActive).toBe(true);
    expect(visible.snowActive).toBe(true);
    expect(visible.snowIntensity).toBe("heavy");

    const hiddenSnow = deriveEffectiveSeasonalTheme(enabledConfig, true);
    expect(hiddenSnow.festiveActive).toBe(true);
    expect(hiddenSnow.snowActive).toBe(false);
    expect(hiddenSnow.snowHiddenByUser).toBe(true);
  });

  it("turns off both festive accents and snow when admin disables Christmas", () => {
    const disabledConfig = normalizeSeasonalThemeConfig({
      christmasEnabled: false,
      snowIntensity: "gentle",
      updatedAt: null,
    });
    const state = deriveEffectiveSeasonalTheme(disabledConfig, false);
    expect(state.festiveActive).toBe(false);
    expect(state.snowActive).toBe(false);
  });

  it("persists cached server config and user snow preference independently", () => {
    saveCachedSeasonalTheme({
      christmasEnabled: true,
      snowIntensity: "gentle",
      updatedAt: "2026-12-21T12:00:00.000Z",
    });
    expect(localStorage.getItem(SEASONAL_THEME_CACHE_KEY)).toContain('"christmasEnabled":true');

    saveSnowHiddenByUser(true);
    expect(localStorage.getItem(SEASONAL_SNOW_HIDDEN_KEY)).toBe("true");
    expect(getEffectiveSeasonalTheme()).toMatchObject({
      christmasEnabled: true,
      snowIntensity: "gentle",
      snowHiddenByUser: true,
      festiveActive: true,
      snowActive: false,
    });

    saveSnowHiddenByUser(false);
    expect(getEffectiveSeasonalTheme().snowActive).toBe(true);
  });
});
