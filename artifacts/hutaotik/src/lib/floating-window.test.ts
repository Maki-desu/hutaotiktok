import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_FLOATING_WINDOW_PREFS,
  FLOATING_WINDOW_STORAGE_KEY,
  buildFloatingWindowThemePayload,
  extractSupportedVideoUrl,
  getFloatingWindowPermissions,
  getFloatingWindowPlatformKind,
  loadFloatingWindowPrefs,
  normalizeFloatingWindowPrefs,
  saveFloatingWindowPrefs,
  supportsNativeFloatingWindow,
  syncFloatingWindowThemeToNative,
} from "./floating-window";
import { COMPANION_STORAGE_KEY } from "./companion-character";

describe("floating-window", () => {
  const storage = new Map<string, string>();
  const target = new EventTarget();
  let mockBridge: Record<string, unknown> | undefined;
  let mockPc: { platform?: string } | undefined;

  beforeEach(() => {
    storage.clear();
    mockBridge = undefined;
    mockPc = undefined;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    vi.stubGlobal("window", {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
      get AndroidStorageBridge() {
        return mockBridge;
      },
      get HutaoTikPC() {
        return mockPc;
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to optional (disabled) with auto-detect, auto-hide, and supported-apps-only enabled", () => {
    expect(DEFAULT_FLOATING_WINDOW_PREFS).toEqual({
      enabled: false,
      autoDetectOnTap: true,
      autoHideToEdge: true,
      onlyInSupportedApps: true,
    });
    expect(loadFloatingWindowPrefs()).toEqual({
      enabled: false,
      autoDetectOnTap: true,
      autoHideToEdge: true,
      onlyInSupportedApps: true,
    });
    expect(normalizeFloatingWindowPrefs({ enabled: "yes" as unknown as boolean })).toEqual({
      enabled: false,
      autoDetectOnTap: true,
      autoHideToEdge: true,
      onlyInSupportedApps: true,
    });
  });

  it("persists preferences to localStorage and syncs to native bridge", () => {
    const setPrefs = vi.fn();
    mockBridge = {
      supportsFloatingWindow: () => true,
      setFloatingWindowPrefs: setPrefs,
    };

    const next = saveFloatingWindowPrefs({ enabled: true });
    expect(next).toEqual({
      enabled: true,
      autoDetectOnTap: true,
      autoHideToEdge: true,
      onlyInSupportedApps: true,
    });
    expect(JSON.parse(storage.get(FLOATING_WINDOW_STORAGE_KEY)!)).toEqual(next);
    expect(setPrefs).toHaveBeenCalledWith(JSON.stringify(next));

    const updated = saveFloatingWindowPrefs({
      autoDetectOnTap: false,
      autoHideToEdge: false,
      onlyInSupportedApps: false,
    });
    expect(updated).toEqual({
      enabled: true,
      autoDetectOnTap: false,
      autoHideToEdge: false,
      onlyInSupportedApps: false,
    });
    expect(loadFloatingWindowPrefs()).toEqual({
      enabled: true,
      autoDetectOnTap: false,
      autoHideToEdge: false,
      onlyInSupportedApps: false,
    });
  });

  it("detects android, windows, and web platforms accurately", () => {
    expect(getFloatingWindowPlatformKind()).toBe("web");
    expect(supportsNativeFloatingWindow()).toBe(false);
    expect(getFloatingWindowPermissions()).toEqual({
      overlayGranted: false,
      accessibilityGranted: false,
      accessibilityConnected: false,
      backgroundPopupGranted: true,
      isXiaomi: false,
      running: false,
    });

    mockBridge = {
      supportsFloatingWindow: () => true,
      getFloatingWindowPermissions: () =>
        JSON.stringify({
          overlayGranted: true,
          accessibilityGranted: false,
          running: true,
        }),
    };
    expect(getFloatingWindowPlatformKind()).toBe("android");
    expect(supportsNativeFloatingWindow()).toBe(true);
    expect(getFloatingWindowPermissions()).toEqual({
      overlayGranted: true,
      accessibilityGranted: false,
      accessibilityConnected: false,
      backgroundPopupGranted: true,
      isXiaomi: false,
      running: true,
    });

    mockPc = { platform: "win32" };
    mockBridge = {
      supportsFloatingWindow: () => true,
      setFloatingWindowPrefs: vi.fn(),
    };
    saveFloatingWindowPrefs({ enabled: true });
    expect(getFloatingWindowPlatformKind()).toBe("windows");
    expect(supportsNativeFloatingWindow()).toBe(true);
    expect(getFloatingWindowPermissions()).toEqual({
      overlayGranted: true,
      accessibilityGranted: true,
      accessibilityConnected: true,
      backgroundPopupGranted: true,
      isXiaomi: false,
      running: true,
    });
  });

  it("syncs active character theme payload to native floating icon", () => {
    storage.set(COMPANION_STORAGE_KEY, "miyabi");
    const setTheme = vi.fn();
    mockBridge = {
      supportsFloatingWindow: () => true,
      setFloatingWindowTheme: setTheme,
    };

    const payload = buildFloatingWindowThemePayload();
    expect(payload.characterId).toBe("miyabi");
    expect(payload.characterName).toBe("Miyabi");

    syncFloatingWindowThemeToNative();
    expect(setTheme).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(setTheme.mock.calls[0][0] as string);
    expect(sent.characterId).toBe("miyabi");
  });

  it("detects supported video URLs from X/Twitter and other platforms while rejecting noise", () => {
    const xTarget = extractSupportedVideoUrl(
      "Watch this clip https://x.com/user/status/1899999999999999999?s=20 right now",
    );
    expect(xTarget?.platform).toBe("twitter");
    expect(xTarget?.url).toContain("x.com/user/status/1899999999999999999");

    expect(extractSupportedVideoUrl("https://twitter.com/foo/status/123456")?.platform).toBe(
      "twitter",
    );
    expect(
      extractSupportedVideoUrl("https://www.tiktok.com/@a/video/7392817465102948123")?.platform,
    ).toBe("tiktok");
    expect(extractSupportedVideoUrl("https://youtu.be/dQw4w9WgXcQ")?.platform).toBe("youtube");
    expect(extractSupportedVideoUrl("https://www.instagram.com/reel/C8xK9mZpQ2R/")?.platform).toBe(
      "instagram",
    );
    expect(extractSupportedVideoUrl("https://example.com/just-an-article")).toBeNull();
    expect(extractSupportedVideoUrl("no links here")).toBeNull();
  });
});
