import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyExternalAppIdentity,
  loadExternalIdentitySync,
  resolveNativeLauncherKey,
  saveExternalIdentitySync,
} from "./external-app-identity";

function stubEnvironment() {
  const store = new Map<string, string>();
  const setAppLauncherIdentity = vi.fn().mockReturnValue(true);
  const supportsDynamicLauncherIcon = vi.fn().mockReturnValue(true);

  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
  vi.stubGlobal("window", {
    dispatchEvent: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    AndroidStorageBridge: {
      supportsDynamicLauncherIcon,
      setAppLauncherIdentity,
    },
  });
  return { store, setAppLauncherIdentity };
}

describe("external-app-identity character launcher & browser sync", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps character icon selections to Android launcher alias keys", () => {
    expect(resolveNativeLauncherKey("skirk", "skirk-icon-1")).toBe("skirk");
    expect(resolveNativeLauncherKey("skirk", "skirk-icon-4")).toBe("skirk_4");
    expect(resolveNativeLauncherKey("skirk", "skirk-icon-11")).toBe("skirk_11");
    expect(resolveNativeLauncherKey("skirk", "skirk-icon-99")).toBe("skirk");
    expect(resolveNativeLauncherKey("skirk", "custom-skirk-icon-abc")).toBe("skirk");
    expect(resolveNativeLauncherKey("skirk", null)).toBe("skirk");
    expect(resolveNativeLauncherKey("off", "skirk-icon-4")).toBe("default");
  });

  it("switches external app identity to Lily when Lily is selected and resets to HutaoTik when disabled", async () => {
    const { setAppLauncherIdentity } = stubEnvironment();

    expect(loadExternalIdentitySync()).toBe(true);

    const lilyRes = await applyExternalAppIdentity({
      characterId: "lily",
      iconSrc: null,
      iconId: "lily-icon-1",
      defaultTitle: "HutaoTik",
      syncEnabled: true,
      applyNativeLauncher: true,
    });
    expect(lilyRes.appName).toBe("Lily");
    expect(lilyRes.nativeCharacterId).toBe("lily");
    expect(lilyRes.nativeUpdated).toBe(true);
    expect(setAppLauncherIdentity).toHaveBeenCalledWith("lily");

    saveExternalIdentitySync(false);
    expect(loadExternalIdentitySync()).toBe(false);

    const resetRes = await applyExternalAppIdentity({
      characterId: "lily",
      iconSrc: null,
      defaultTitle: "HutaoTik",
      syncEnabled: false,
      applyNativeLauncher: true,
    });
    expect(resetRes.appName).toBe("HutaoTik");
    expect(resetRes.nativeCharacterId).toBe("default");
    expect(setAppLauncherIdentity).toHaveBeenCalledWith("default");
  });

  it("updates the native Android launcher alias whenever the user switches icons within the same character", async () => {
    const { setAppLauncherIdentity } = stubEnvironment();

    const first = await applyExternalAppIdentity({
      characterId: "skirk",
      iconSrc: null,
      iconId: "skirk-icon-1",
      defaultTitle: "HutaoTik",
      syncEnabled: true,
      applyNativeLauncher: true,
    });
    expect(first.nativeCharacterId).toBe("skirk");
    expect(setAppLauncherIdentity).toHaveBeenLastCalledWith("skirk");

    const fourth = await applyExternalAppIdentity({
      characterId: "skirk",
      iconSrc: null,
      iconId: "skirk-icon-4",
      defaultTitle: "HutaoTik",
      syncEnabled: true,
      applyNativeLauncher: true,
    });
    expect(fourth.nativeCharacterId).toBe("skirk_4");
    expect(fourth.nativeUpdated).toBe(true);
    expect(setAppLauncherIdentity).toHaveBeenLastCalledWith("skirk_4");

    const eleventh = await applyExternalAppIdentity({
      characterId: "skirk",
      iconSrc: null,
      iconId: "skirk-icon-11",
      defaultTitle: "HutaoTik",
      syncEnabled: true,
      applyNativeLauncher: true,
    });
    expect(eleventh.nativeCharacterId).toBe("skirk_11");
    expect(eleventh.nativeUpdated).toBe(true);
    expect(setAppLauncherIdentity).toHaveBeenLastCalledWith("skirk_11");
  });
});
