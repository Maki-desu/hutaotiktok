import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COMPANION_CATEGORIES,
  COMPANION_CATEGORY_OPTIONS,
  COMPANION_CHARACTER_IDS,
  COMPANION_CHARACTER_OPTIONS,
  COMPANION_POSES,
  COMPANION_STORAGE_KEY,
  COMPANION_THEME_SYNC_STORAGE_KEY,
  DEFAULT_COMPANION_CHARACTER,
  DEFAULT_COMPANION_THEME_SYNC,
  getCompanionCharacterMeta,
  getCompanionDisplayTitle,
  getCompanionPoseAsset,
  getCompanionsByCategory,
  getCompanionTheme,
  isCompanionCharacterId,
  loadCompanionCharacter,
  loadCompanionThemeSync,
  onCompanionCharacterChanged,
  saveCompanionCharacter,
  saveCompanionThemeSync,
} from "./companion-character";

describe("companion-character", () => {
  const storage = new Map<string, string>();
  const target = new EventTarget();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    vi.stubGlobal("window", {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to Hu Tao (hutao) on first open and maps character names for the app title", () => {
    expect(DEFAULT_COMPANION_CHARACTER).toBe("hutao");
    expect(loadCompanionCharacter()).toBe("hutao");
    expect(getCompanionDisplayTitle("off")).toBe("HutaoTik");
    expect(getCompanionDisplayTitle("off", "CustomTitle")).toBe("CustomTitle");
    expect(getCompanionDisplayTitle("furina")).toBe("Furina");
    expect(getCompanionDisplayTitle("perlica")).toBe("Perlica");
    expect(getCompanionDisplayTitle("frieren")).toBe("Frieren");
    expect(getCompanionDisplayTitle("hutao")).toBe("Hu Tao");
    expect(getCompanionDisplayTitle("yaemiko")).toBe("Yae Miko");
    expect(getCompanionDisplayTitle("zibai")).toBe("Zibai");
    expect(getCompanionDisplayTitle("linnea")).toBe("Linnea");
    expect(getCompanionDisplayTitle("kurumi")).toBe("Kurumi");
    expect(getCompanionDisplayTitle("eula")).toBe("Eula");
    expect(getCompanionDisplayTitle("yoimiya")).toBe("Yoimiya");
    expect(getCompanionDisplayTitle("shorekeeper")).toBe("Shorekeeper");
    expect(getCompanionDisplayTitle("phoebe")).toBe("Phoebe");
    expect(getCompanionDisplayTitle("si")).toBe("Si");
    expect(getCompanionDisplayTitle("sigrika")).toBe("Sigrika");
    expect(getCompanionDisplayTitle("hiyuki")).toBe("Hiyuki");
    expect(getCompanionDisplayTitle("iroha")).toBe("Iroha");
    expect(getCompanionDisplayTitle("aemeath")).toBe("Aemeath");
    expect(getCompanionDisplayTitle("mornye")).toBe("Mornye");
    expect(getCompanionDisplayTitle("cyrene")).toBe("Cyrene");
    expect(getCompanionDisplayTitle("skirk")).toBe("Skirk");
    expect(getCompanionDisplayTitle("citlali")).toBe("Citlali");
    expect(getCompanionDisplayTitle("miyabi")).toBe("Miyabi");

    storage.set(COMPANION_STORAGE_KEY, "unknown-character");
    expect(loadCompanionCharacter()).toBe("hutao");
    expect(getCompanionCharacterMeta("unknown-character").id).toBe("hutao");
    expect(COMPANION_CHARACTER_IDS).toEqual([
      "lily",
      "robin",
      "yangyang",
      "phrolova",
      "furina",
      "sandrone",
      "perlica",
      "frieren",
      "denia",
      "columbina",
      "hutao",
      "yaemiko",
      "zibai",
      "linnea",
      "kurumi",
      "eula",
      "yoimiya",
      "shorekeeper",
      "phoebe",
      "si",
      "sigrika",
      "hiyuki",
      "iroha",
      "aemeath",
      "mornye",
      "cyrene",
      "skirk",
      "citlali",
      "miyabi",
      "off",
    ]);
    for (const id of COMPANION_CHARACTER_IDS) {
      expect(isCompanionCharacterId(id)).toBe(true);
    }
    expect(isCompanionCharacterId("cursor")).toBe(false);
  });

  it("groups every active companion under its franchise category", () => {
    expect(COMPANION_CATEGORIES).toEqual(["genshin", "wuwa", "hsr", "endfield", "zzz", "anime"]);
    expect(COMPANION_CATEGORY_OPTIONS).toHaveLength(6);

    const activeCount = COMPANION_CHARACTER_OPTIONS.filter((o) => o.id !== "off").length;
    const groupedTotal = COMPANION_CATEGORIES.reduce(
      (sum, category) => sum + getCompanionsByCategory(category).length,
      0,
    );
    expect(groupedTotal).toBe(activeCount);
    expect(getCompanionCharacterMeta("off").category).toBeNull();

    expect(getCompanionsByCategory("genshin").map((c) => c.id)).toEqual(
      expect.arrayContaining([
        "hutao",
        "yaemiko",
        "furina",
        "sandrone",
        "columbina",
        "zibai",
        "linnea",
        "eula",
        "yoimiya",
        "skirk",
        "citlali",
      ]),
    );
    expect(getCompanionsByCategory("wuwa").map((c) => c.id)).toEqual(
      expect.arrayContaining([
        "lily",
        "yangyang",
        "phrolova",
        "denia",
        "shorekeeper",
        "phoebe",
        "sigrika",
        "hiyuki",
        "aemeath",
        "mornye",
      ]),
    );
    expect(getCompanionsByCategory("hsr").map((c) => c.id)).toEqual(
      expect.arrayContaining(["robin", "cyrene"]),
    );
    expect(getCompanionsByCategory("endfield").map((c) => c.id)).toEqual(
      expect.arrayContaining(["perlica", "si"]),
    );
    expect(getCompanionsByCategory("zzz").map((c) => c.id)).toEqual(
      expect.arrayContaining(["miyabi"]),
    );
    expect(getCompanionsByCategory("anime").map((c) => c.id)).toEqual(
      expect.arrayContaining(["frieren", "kurumi", "iroha"]),
    );
  });

  it("persists selections, broadcasts changes, and supports disabling", () => {
    const received: string[] = [];
    const unsubscribe = onCompanionCharacterChanged((id) => received.push(id));

    for (const id of COMPANION_CHARACTER_IDS) {
      const meta = saveCompanionCharacter(id);
      expect(meta.id).toBe(id);
      expect(loadCompanionCharacter()).toBe(id);
      expect(storage.get(COMPANION_STORAGE_KEY)).toBe(id);
    }

    unsubscribe();
    expect(received).toEqual([...COMPANION_CHARACTER_IDS]);

    const offMeta = getCompanionCharacterMeta("off");
    expect(offMeta.gifPath).toBeNull();
    expect(offMeta.staticPath).toBeNull();
    expect(offMeta.poses).toBeNull();
    expect(offMeta.swatchColor).toBeNull();
    expect(offMeta.theme).toBeNull();
    expect(getCompanionPoseAsset("off", "bell")).toBeNull();
    expect(getCompanionTheme("off")).toBeNull();
  });

  it("provides signature themes for every character and persists the theme-sync opt-out preference", () => {
    expect(DEFAULT_COMPANION_THEME_SYNC).toBe(true);
    expect(loadCompanionThemeSync()).toBe(true);

    expect(saveCompanionThemeSync(false)).toBe(false);
    expect(storage.get(COMPANION_THEME_SYNC_STORAGE_KEY)).toBe("false");
    expect(loadCompanionThemeSync()).toBe(false);

    expect(saveCompanionThemeSync(true)).toBe(true);
    expect(storage.get(COMPANION_THEME_SYNC_STORAGE_KEY)).toBe("true");
    expect(loadCompanionThemeSync()).toBe(true);

    const accents = new Set<string>();
    for (const option of COMPANION_CHARACTER_OPTIONS) {
      if (option.id === "off") continue;
      expect(option.swatchColor).toMatch(/^#[0-9a-f]{6}$/i);
      const theme = getCompanionTheme(option.id);
      expect(theme).not.toBeNull();
      expect(theme!.accent).toBe(option.swatchColor);
      expect(theme!.background).toMatch(/^#[0-9a-f]{6}$/i);
      expect(theme!.gradientEnd).toMatch(/^#[0-9a-f]{6}$/i);
      accents.add(theme!.accent.toLowerCase());
    }
    expect(accents.size).toBe(29);
    expect(getCompanionTheme("frieren")?.accent).toBe("#e2e8f0");
    expect(getCompanionTheme("perlica")?.accent).toBe("#facc15");
    expect(getCompanionTheme("sandrone")?.accent).toBe("#c98a5b");
    expect(getCompanionTheme("yangyang")?.accent).toBe("#38bdf8");
    expect(getCompanionTheme("hutao")).toEqual({
      accent: "#f97316",
      background: "#0a0a0a",
      gradientEnabled: false,
      gradientEnd: "#7c2d12",
    });
    expect(getCompanionTheme("yaemiko")?.accent).toBe("#fb7185");
    expect(getCompanionTheme("zibai")?.accent).toBe("#34d399");
    expect(getCompanionTheme("linnea")?.accent).toBe("#fda4af");
    expect(getCompanionTheme("kurumi")?.accent).toBe("#dc2626");
    expect(getCompanionTheme("eula")?.accent).toBe("#67e8f9");
    expect(getCompanionTheme("yoimiya")?.accent).toBe("#fb923c");
    expect(getCompanionTheme("shorekeeper")?.accent).toBe("#60a5fa");
    expect(getCompanionTheme("phoebe")?.accent).toBe("#fbbf24");
    expect(getCompanionTheme("si")?.accent).toBe("#4ade80");
    expect(getCompanionTheme("sigrika")?.accent).toBe("#f59e0b");
    expect(getCompanionTheme("hiyuki")?.accent).toBe("#f43f5e");
    expect(getCompanionTheme("iroha")?.accent).toBe("#2dd4bf");
    expect(getCompanionTheme("aemeath")?.accent).toBe("#ec4899");
    expect(getCompanionTheme("mornye")?.accent).toBe("#a5b4fc");
    expect(getCompanionTheme("cyrene")?.accent).toBe("#e879f9");
    expect(getCompanionTheme("skirk")?.accent).toBe("#8b5cf6");
    expect(getCompanionTheme("citlali")?.accent).toBe("#f0abfc");
    expect(getCompanionTheme("miyabi")?.accent).toBe("#06b6d4");
  });

  it("ships all 5 lightweight animated GIF and static PNG poses for all 29 companions", () => {
    const publicDir = path.resolve(import.meta.dirname, "../../public");
    expect(COMPANION_POSES).toEqual(["peek", "curious", "blush", "thinking", "bell"]);

    for (const option of COMPANION_CHARACTER_OPTIONS) {
      if (option.id === "off") continue;
      expect(option.poses).not.toBeNull();

      for (const pose of COMPANION_POSES) {
        const asset = getCompanionPoseAsset(option.id, pose);
        expect(asset).not.toBeNull();
        expect(asset!.pose).toBe(pose);

        const gifAbs = path.join(publicDir, asset!.gifPath.replace(/^\/+/, ""));
        const pngAbs = path.join(publicDir, asset!.staticPath.replace(/^\/+/, ""));
        expect(fs.existsSync(gifAbs)).toBe(true);
        expect(fs.existsSync(pngAbs)).toBe(true);
        // Keep assets lightweight (< 50 KB GIF / < 10 KB PNG) for fast low-end device performance
        expect(fs.statSync(gifAbs).size).toBeLessThan(50 * 1024);
        expect(fs.statSync(pngAbs).size).toBeLessThan(10 * 1024);
      }
    }
  });
});
