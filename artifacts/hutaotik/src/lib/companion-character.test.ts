import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COMPANION_CHARACTER_IDS,
  COMPANION_CHARACTER_OPTIONS,
  COMPANION_POSES,
  COMPANION_STORAGE_KEY,
  DEFAULT_COMPANION_CHARACTER,
  getCompanionCharacterMeta,
  getCompanionPoseAsset,
  isCompanionCharacterId,
  loadCompanionCharacter,
  onCompanionCharacterChanged,
  saveCompanionCharacter,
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

  it("defaults to Lily and falls back cleanly on unknown saved values", () => {
    expect(DEFAULT_COMPANION_CHARACTER).toBe("lily");
    expect(loadCompanionCharacter()).toBe("lily");

    storage.set(COMPANION_STORAGE_KEY, "unknown-character");
    expect(loadCompanionCharacter()).toBe("lily");
    expect(isCompanionCharacterId("lily")).toBe(true);
    expect(isCompanionCharacterId("robin")).toBe(true);
    expect(isCompanionCharacterId("yangyang")).toBe(true);
    expect(isCompanionCharacterId("off")).toBe(true);
    expect(isCompanionCharacterId("cursor")).toBe(false);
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
    expect(getCompanionPoseAsset("off", "bell")).toBeNull();
  });

  it("ships all 5 lightweight animated GIF and static PNG poses for Lily, Robin, and Yangyang", () => {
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
