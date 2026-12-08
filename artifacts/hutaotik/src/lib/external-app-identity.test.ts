import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyExternalAppIdentity,
  loadExternalIdentitySync,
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

  it("switches external app identity to Lily when Lily is selected and resets to HutaoTik when disabled", async () => {
    const { setAppLauncherIdentity } = stubEnvironment();

    expect(loadExternalIdentitySync()).toBe(true);

    const lilyRes = await applyExternalAppIdentity({
      characterId: "lily",
      iconSrc: null,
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
});
