import { Capacitor } from "@capacitor/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ONE_DAY_MS,
  canRequestNewUpdate,
  compareVersionNames,
  fetchLatestRelease,
  fetchReleaseHistory,
  getInstalledAppVersion,
  getReleaseExpirationStatus,
  isAvailableRelease,
  isDirectApkInstallUrl,
  isReleaseAlreadyInstalled,
  isReleaseInstalledOnDevice,
  isUpdateNewer,
  normalizeAvailableRelease,
  registerAppUpdateProgressListener,
  requestNewUpdate,
  resetNativeInstalledAppInfoCache,
  sendDeviceCheckIn,
  startAppUpdateInstall,
  type AppUpdateProgressEvent,
} from "./app-updates";

describe("app-updates client utilities", () => {
  beforeEach(() => {
    resetNativeInstalledAppInfoCache();
    vi.stubGlobal("window", {});
  });

  afterEach(() => {
    resetNativeInstalledAppInfoCache();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("compares installed and remote version codes accurately", () => {
    expect(isUpdateNewer(31, 30)).toBe(true);
    expect(isUpdateNewer(30, 30)).toBe(false);
    expect(isUpdateNewer(29, 30)).toBe(false);
  });

  it("treats a release as installed when the build is not newer or the APK SHA-256 matches", () => {
    const sha = "b".repeat(64);
    expect(isReleaseAlreadyInstalled({ versionCode: 45, sha256: null }, { versionCode: 45 })).toBe(true);
    expect(isReleaseAlreadyInstalled({ versionCode: 44, sha256: null }, { versionCode: 45 })).toBe(true);
    expect(isReleaseAlreadyInstalled({ versionCode: 46, sha256: null }, { versionCode: 45 })).toBe(false);
    // Admin typed Build 46 but the uploaded APK is the one already installed (same bytes)
    expect(
      isReleaseAlreadyInstalled({ versionCode: 46, sha256: sha.toUpperCase() }, { versionCode: 45, apkSha256: sha }),
    ).toBe(true);
    expect(
      isReleaseAlreadyInstalled({ versionCode: 46, sha256: "c".repeat(64) }, { versionCode: 45, apkSha256: sha }),
    ).toBe(false);
  });

  it("identifies direct APK URLs vs external share links", () => {
    const apiBase = "https://hutaotiktok-mja6.onrender.com/";
    expect(
      isDirectApkInstallUrl(
        "https://github.com/user/repo/releases/download/v1.2.15/hutaotik.apk",
        apiBase,
      ),
    ).toBe(true);
    expect(isDirectApkInstallUrl("/api/app-updates/12/download", apiBase)).toBe(true);
    expect(
      isDirectApkInstallUrl("https://drive.google.com/file/d/123456/view?usp=sharing", apiBase),
    ).toBe(false);
    expect(
      isDirectApkInstallUrl("https://www.mediafire.com/file/abc123/hutaotik.apk/file", apiBase),
    ).toBe(false);
    expect(isDirectApkInstallUrl("http://insecure.example.com/app.apk", apiBase)).toBe(false);
  });

  it("validates release payloads and dispatches native progress updates", () => {
    expect(
      isAvailableRelease({
        id: 5,
        versionCode: 31,
        versionName: "1.2.15",
        changelog: "New update center",
        downloadUrl: "https://github.com/org/repo/releases/download/v1.2.15/hutaotik.apk",
        sha256: null,
      }),
    ).toBe(true);
    expect(isAvailableRelease({ versionCode: "31" })).toBe(false);

    const events: AppUpdateProgressEvent[] = [];
    const unsubscribe = registerAppUpdateProgressListener((event) => events.push(event));
    window.onAppUpdateProgress?.(
      JSON.stringify({
        status: "downloading",
        percent: 42.6,
        loadedBytes: 42_000_000,
        totalBytes: 100_000_000,
      }),
    );
    unsubscribe();
    window.onAppUpdateProgress?.(JSON.stringify({ status: "installing", percent: 100 }));

    expect(events).toEqual([
      {
        status: "downloading",
        percent: 43,
        loadedBytes: 42_000_000,
        totalBytes: 100_000_000,
        message: undefined,
      },
    ]);
  });

  it("invokes AndroidStorageBridge.installAppUpdate bound to its receiver (no Illegal invocation)", () => {
    const calls: Array<{ url: string; sha256: string }> = [];
    const bridge = {
      installAppUpdate(this: unknown, url: string, sha256: string) {
        if (this !== bridge) {
          throw new TypeError("Illegal invocation");
        }
        calls.push({ url, sha256 });
        return "started";
      },
    };
    vi.stubGlobal("window", {
      AndroidStorageBridge: bridge,
      location: { origin: "https://hutaotiktok-mja6.onrender.com" },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));

    const outcome = startAppUpdateInstall({
      id: 12,
      versionCode: 38,
      versionName: "1.2.22",
      title: "Update",
      changelog: "Fixes",
      downloadUrl: "https://hutaotiktok-mja6.onrender.com/api/app-updates/12/download",
      fileSize: 98_000_000,
      sha256: "a".repeat(64),
      isMandatory: false,
      minSupportedVersionCode: null,
      downloadCount: 0,
      createdAt: new Date().toISOString(),
    });

    expect(outcome).toBe("started");
    expect(calls).toEqual([
      {
        url: "https://hutaotiktok-mja6.onrender.com/api/app-updates/12/download",
        sha256: "a".repeat(64),
      },
    ]);
  });

  it("preserves downloadAvailable in normalizeAvailableRelease", () => {
    const unavailable = normalizeAvailableRelease({
      id: 1,
      versionCode: 50,
      versionName: "1.3.0",
      changelog: "Update",
      downloadUrl: "https://hutaotiktok-mja6.onrender.com/api/app-updates/1/download",
      downloadAvailable: false,
    });
    const available = normalizeAvailableRelease({
      id: 2,
      versionCode: 51,
      versionName: "1.3.1",
      changelog: "Update",
      downloadUrl: "https://hutaotiktok-mja6.onrender.com/api/app-updates/2/download",
      downloadAvailable: true,
    });
    expect(unavailable.downloadAvailable).toBe(false);
    expect(available.downloadAvailable).toBe(true);
  });

  it("computes 1-day expiration status for pre-expiry and expired timestamps", () => {
    expect(ONE_DAY_MS).toBe(24 * 60 * 60 * 1000);
    const createdAt = "2026-11-28T00:00:00.000Z";
    const createdMs = new Date(createdAt).getTime();

    const preExpiry = getReleaseExpirationStatus(createdAt, createdMs + 5 * 60 * 60 * 1000 + 30 * 60 * 1000);
    expect(preExpiry.isExpired).toBe(false);
    expect(preExpiry.remainingMs).toBe(18.5 * 60 * 60 * 1000);
    expect(preExpiry.remainingLabel).toBe("18h 30m remaining");
    expect(preExpiry.noticeText).toContain("1 day");
    expect(preExpiry.noticeText).toContain("18h 30m remaining");

    const expired = getReleaseExpirationStatus(createdAt, createdMs + ONE_DAY_MS + 1000);
    expect(expired.isExpired).toBe(true);
    expect(expired.remainingMs).toBe(0);
    expect(expired.remainingLabel).toBe("Expired");
    expect(expired.noticeText).toContain("Expired");
  });

  it("gates request-new-update button visibility strictly on unavailable or failed update downloads", () => {
    expect(canRequestNewUpdate({ hasUpdate: false, downloadAvailable: false, downloadFailed: true })).toBe(false);
    expect(canRequestNewUpdate({ hasUpdate: true, downloadAvailable: true, downloadFailed: false })).toBe(false);
    expect(canRequestNewUpdate({ hasUpdate: true, downloadAvailable: false, downloadFailed: false })).toBe(true);
    expect(canRequestNewUpdate({ hasUpdate: true, downloadAvailable: true, downloadFailed: true })).toBe(true);
  });

  it("submits update requests to POST /api/app-updates/request with device metadata", async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    });
    vi.stubGlobal("window", {
      AndroidStorageBridge: {
        getDeviceInfo: () => JSON.stringify({ model: "Pixel 9", androidVersion: "15" }),
        getInstalledAppInfo: () =>
          JSON.stringify({
            versionCode: 48,
            versionName: "1.2.32",
            lastUpdateTime: 1000,
            apkSha256: "d".repeat(64),
          }),
      },
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () =>
        JSON.stringify({
          ok: true,
          request: { id: 99, status: "pending", reason: "download_failed" },
        }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await requestNewUpdate({
      release: { id: 12, versionCode: 52, versionName: "1.3.2" },
      reason: "download_failed",
      errorMessage: "HTTP 404",
    });

    expect(result.ok).toBe(true);
    expect(result.request?.id).toBe(99);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/app-updates/request");
    expect(init.method).toBe("POST");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.targetReleaseId).toBe(12);
    expect(body.targetVersionCode).toBe(52);
    expect(body.reason).toBe("download_failed");
    expect(body.errorMessage).toBe("HTTP 404");
    expect(body.deviceModel).toBe("Pixel 9");
    expect(body.androidVersion).toBe("15");
  });

  it("skips sendDeviceCheckIn on web and sends apkSha256 + recognizedVersionCode on native Android", async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    });
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(false);
    vi.spyOn(Capacitor, "getPlatform").mockReturnValue("web");
    await sendDeviceCheckIn();
    expect(fetchMock).not.toHaveBeenCalled();

    const sha = "e".repeat(64);
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true);
    vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android");
    vi.stubGlobal("window", {
      AndroidStorageBridge: {
        getDeviceInfo: () => JSON.stringify({ model: "Galaxy S24", androidVersion: "14" }),
        getInstalledAppInfo: () =>
          JSON.stringify({
            versionCode: 48,
            versionName: "1.2.32",
            lastUpdateTime: 2000,
            apkSha256: sha,
          }),
      },
    });

    // Simulate SHA-256 recognition recognizing release build 53 before check-in
    const matched = isReleaseInstalledOnDevice({
      id: 20,
      versionCode: 53,
      versionName: "1.3.3",
      title: "Hotfix",
      changelog: "Fix",
      downloadUrl: "https://hutaotiktok-mja6.onrender.com/api/app-updates/20/download",
      fileSize: 1024,
      sha256: sha,
      isMandatory: false,
      minSupportedVersionCode: null,
      downloadCount: 0,
      createdAt: new Date().toISOString(),
    });
    expect(matched).toBe(true);

    await sendDeviceCheckIn();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body1 = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)) as Record<
      string,
      unknown
    >;
    expect(body1.platform).toBe("android");
    expect(body1.apkSha256).toBe(sha);
    expect(body1.recognizedVersionCode).toBe(53);
    expect(body1.versionCode).toBe(53);

    // Cached within 6h unless forced
    await sendDeviceCheckIn();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await sendDeviceCheckIn({ force: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("compares semantic version names accurately and detects same/newer versionName even with higher DB versionCode", () => {
    expect(compareVersionNames("1.3.2", "1.3.2")).toBe(0);
    expect(compareVersionNames("v1.3.2", "1.3.2")).toBe(0);
    expect(compareVersionNames("1.3.3", "1.3.2")).toBe(1);
    expect(compareVersionNames("1.3.2", "1.3.3")).toBe(-1);
    expect(compareVersionNames("1.3.2.1", "1.3.2")).toBe(1);
    expect(compareVersionNames("1.10.0", "1.9.9")).toBe(1);
    expect(compareVersionNames("beta", "1.3.2")).toBeNull();

    // Already on 1.3.2 (build 61), admin publishes 1.3.2 via external link (build 62, sha256 null)
    expect(
      isReleaseAlreadyInstalled(
        { versionCode: 62, versionName: "1.3.2", sha256: null },
        { versionCode: 61, versionName: "1.3.2", apkSha256: "a".repeat(64) },
      ),
    ).toBe(true);

    // Already on 1.3.2 (build 61), admin publishes 1.3.2 APK with different hash (build 62)
    expect(
      isReleaseAlreadyInstalled(
        { versionCode: 62, versionName: "1.3.2", sha256: "b".repeat(64) },
        { versionCode: 61, versionName: "1.3.2", apkSha256: "a".repeat(64) },
      ),
    ).toBe(true);

    // Already on 1.3.3 (build 61), server has 1.3.2 (build 62) -> still treated as already installed
    expect(
      isReleaseAlreadyInstalled(
        { versionCode: 62, versionName: "1.3.2", sha256: null },
        { versionCode: 61, versionName: "1.3.3" },
      ),
    ).toBe(true);

    // Genuine newer release 1.3.3 (build 62) when on 1.3.2 (build 61) -> update IS available
    expect(
      isReleaseAlreadyInstalled(
        { versionCode: 62, versionName: "1.3.3", sha256: "b".repeat(64) },
        { versionCode: 61, versionName: "1.3.2", apkSha256: "a".repeat(64) },
      ),
    ).toBe(false);
  });

  it("refreshes native installed APK info after an update install so the prompt stops looping", async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    });

    let nativeState = {
      versionCode: 61,
      versionName: "1.3.2",
      lastUpdateTime: 1000,
      apkSha256: "a".repeat(64),
    };

    const bridge = {
      getInstalledAppInfo: () => JSON.stringify(nativeState),
      installAppUpdate: () => "started",
    };

    vi.stubGlobal("window", {
      AndroidStorageBridge: bridge,
      location: { origin: "https://hutaotiktok-mja6.onrender.com" },
    });

    const releasePayload = {
      id: 42,
      versionCode: 62,
      versionName: "1.3.3",
      title: "New Release",
      changelog: "Improvements",
      downloadUrl: "https://hutaotiktok-mja6.onrender.com/api/app-updates/42/download",
      fileSize: 10_000_000,
      sha256: null,
      isMandatory: true,
      minSupportedVersionCode: 62,
      downloadCount: 0,
      createdAt: new Date().toISOString(),
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => releasePayload,
    });
    vi.stubGlobal("fetch", fetchMock);

    // Before install: 1.3.3 is detected as an available update
    const beforeRelease = await fetchLatestRelease();
    expect(beforeRelease).not.toBeNull();
    expect(isReleaseInstalledOnDevice(beforeRelease!)).toBe(false);

    // User taps update -> records PENDING_INSTALL_KEY with lastUpdateTime: 1000
    expect(startAppUpdateInstall(beforeRelease!)).toBe("started");

    // Android installs APK (bumps lastUpdateTime even if APK still reported build 61)
    nativeState = {
      versionCode: 61,
      versionName: "1.3.2",
      lastUpdateTime: 5000,
      apkSha256: "b".repeat(64),
    };

    // Next update check refreshes cached native info immediately, resolves pending install, and stops prompting
    const afterRelease = await fetchLatestRelease();
    expect(afterRelease).not.toBeNull();
    expect(isReleaseInstalledOnDevice(afterRelease!)).toBe(true);
    expect(getInstalledAppVersion().versionCode).toBe(62);
  });

  it("returns null/empty gracefully instead of throwing SyntaxError when update endpoints return HTML", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "text/html; charset=utf-8" }),
        text: async () => "<!doctype html><html><body>SPA fallback</body></html>",
        json: async () => {
          throw new SyntaxError('Unexpected token \'<\'');
        },
      }),
    );

    await expect(fetchLatestRelease()).resolves.toBeNull();
    await expect(fetchReleaseHistory()).resolves.toEqual([]);
  });
});
