import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMPANION_CHARACTER_IDS } from "./companion-character";
import {
  COMPANION_BRANDING_PACKS,
  DEFAULT_COMPANION_BRANDING_SYNC,
  getCompanionBrandingPack,
  getSelectedCompanionAsset,
  loadCompanionBrandingSelections,
  loadCompanionBrandingSync,
  onCompanionBrandingChanged,
  resolveEffectiveCompanionBranding,
  saveCompanionBrandingSelection,
  saveCompanionBrandingSync,
  type ActiveCompanionCharacterId,
  type CustomCompanionBrandingMap,
} from "./companion-branding";

describe("companion-branding", () => {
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

  it("ships verified 16:9 banners and 1:1 icons on disk for every active companion", () => {
    const publicDir = path.resolve(import.meta.dirname, "../../public");
    const activeIds = COMPANION_CHARACTER_IDS.filter(
      (id): id is ActiveCompanionCharacterId => id !== "off",
    );
    expect(activeIds).toHaveLength(24);
    expect(Object.keys(COMPANION_BRANDING_PACKS)).toHaveLength(24);

    for (const id of activeIds) {
      const pack = getCompanionBrandingPack(id);
      expect(pack).not.toBeNull();
      expect(pack!.banners.length).toBeGreaterThanOrEqual(3);
      expect(pack!.icons.length).toBeGreaterThanOrEqual(3);
      expect(pack!.banners[0].id).toBe(pack!.defaultBannerId);
      expect(pack!.banners[0].isDefault).toBe(true);
      expect(pack!.icons[0].id).toBe(pack!.defaultIconId);
      expect(pack!.icons[0].isDefault).toBe(true);

      for (const asset of [...pack!.banners, ...pack!.icons]) {
        const diskPath = path.join(publicDir, asset.src.replace(/^\/+/, ""));
        expect(fs.existsSync(diskPath)).toBe(true);
      }
    }

    expect(getCompanionBrandingPack("off")).toBeNull();
  });

  it("defaults branding sync to enabled and persists opt-out", () => {
    let changeEvents = 0;
    const unsub = onCompanionBrandingChanged(() => {
      changeEvents += 1;
    });

    expect(loadCompanionBrandingSync()).toBe(DEFAULT_COMPANION_BRANDING_SYNC);
    expect(loadCompanionBrandingSync()).toBe(true);

    expect(saveCompanionBrandingSync(false)).toBe(false);
    expect(loadCompanionBrandingSync()).toBe(false);

    const disabled = resolveEffectiveCompanionBranding("furina");
    expect(disabled.bannerSrc).toBeNull();
    expect(disabled.iconSrc).toBeNull();

    expect(saveCompanionBrandingSync(true)).toBe(true);
    const enabled = resolveEffectiveCompanionBranding("furina");
    expect(enabled.bannerId).toBe("furina-banner-1");
    expect(enabled.iconId).toBe("furina-icon-1");

    unsub();
    expect(changeEvents).toBe(2);
  });

  it("stores per-character banner and icon choices independently and falls back safely", () => {
    expect(getSelectedCompanionAsset("frieren", "banner").id).toBe("frieren-banner-1");
    expect(getSelectedCompanionAsset("frieren", "icon").id).toBe("frieren-icon-1");

    saveCompanionBrandingSelection("frieren", "banner", "frieren-banner-3");
    saveCompanionBrandingSelection("frieren", "icon", "frieren-icon-4");

    const resolvedFrieren = resolveEffectiveCompanionBranding("frieren", true);
    expect(resolvedFrieren.bannerId).toBe("frieren-banner-3");
    expect(resolvedFrieren.iconId).toBe("frieren-icon-4");
    expect(resolvedFrieren.bannerSrc).toContain("/companion-branding/frieren/banner-3.jpg");
    expect(resolvedFrieren.iconSrc).toContain("/companion-branding/frieren/icon-4.jpg");

    const resolvedPerlica = resolveEffectiveCompanionBranding("perlica", true);
    expect(resolvedPerlica.bannerId).toBe("perlica-banner-1");
    expect(resolvedPerlica.iconId).toBe("perlica-icon-1");

    const resolvedOff = resolveEffectiveCompanionBranding("off", true);
    expect(resolvedOff.bannerSrc).toBeNull();
    expect(resolvedOff.iconSrc).toBeNull();

    saveCompanionBrandingSelection("sandrone", "banner", "nonexistent-id");
    const selections = loadCompanionBrandingSelections();
    expect(selections.sandrone?.bannerId).toBe("sandrone-banner-1");
  });

  it("merges and resolves per-character user custom banners and icons cleanly", () => {
    const customAssets: CustomCompanionBrandingMap = {
      linnea: {
        banners: [
          {
            id: "custom-linnea-banner-abc1",
            label: "Custom Banner 1",
            src: "data:image/jpeg;base64,bannerdata",
            isDefault: false,
            isCustom: true,
          },
        ],
        icons: [
          {
            id: "custom-linnea-icon-xyz9",
            label: "Custom Icon 1",
            src: "data:image/png;base64,icondata",
            isDefault: false,
            isCustom: true,
          },
        ],
      },
    };

    const mergedPack = getCompanionBrandingPack("linnea", customAssets)!;
    expect(mergedPack.banners.length).toBe(COMPANION_BRANDING_PACKS.linnea.banners.length + 1);
    expect(mergedPack.icons.length).toBe(COMPANION_BRANDING_PACKS.linnea.icons.length + 1);
    expect(mergedPack.banners[mergedPack.banners.length - 1].isCustom).toBe(true);

    saveCompanionBrandingSelection("linnea", "banner", "custom-linnea-banner-abc1", customAssets);
    saveCompanionBrandingSelection("linnea", "icon", "custom-linnea-icon-xyz9", customAssets);

    // Custom selection IDs survive load even before IndexedDB map is hydrated
    const preHydration = loadCompanionBrandingSelections();
    expect(preHydration.linnea?.bannerId).toBe("custom-linnea-banner-abc1");
    expect(preHydration.linnea?.iconId).toBe("custom-linnea-icon-xyz9");

    // Resolved branding uses custom data URLs when custom assets are provided
    const resolved = resolveEffectiveCompanionBranding("linnea", true, undefined, customAssets);
    expect(resolved.bannerId).toBe("custom-linnea-banner-abc1");
    expect(resolved.bannerSrc).toBe("data:image/jpeg;base64,bannerdata");
    expect(resolved.iconId).toBe("custom-linnea-icon-xyz9");
    expect(resolved.iconSrc).toBe("data:image/png;base64,icondata");

    // Other characters remain unaffected
    const resolvedZibai = resolveEffectiveCompanionBranding("zibai", true, undefined, customAssets);
    expect(resolvedZibai.bannerId).toBe("zibai-banner-1");
    expect(resolvedZibai.iconId).toBe("zibai-icon-1");

    // Removing the custom asset falls back gracefully to default built-in
    const afterDelete = resolveEffectiveCompanionBranding("linnea", true, undefined, {});
    expect(afterDelete.bannerId).toBe("linnea-banner-1");
    expect(afterDelete.iconId).toBe("linnea-icon-1");
  });
});
