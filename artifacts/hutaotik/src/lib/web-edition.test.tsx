import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  RENDER_WEB_ORIGIN,
  canOpenPcDownloadsFolder,
  clampWebAdDuration,
  isDesktopPcEdition,
  isWebEdition,
  openPcDownloadsFolder,
  pickRandomAdDuration,
  pickWebDownloadAdSlot,
  registerWebAdGateHandler,
  requestWebDownloadAdGate,
  resolveWebAppDownloadTarget,
  sanitizeWebUrl,
  setDesktopPcEditionOverrideForTests,
  setWebEditionOverrideForTests,
} from "@/lib/web-edition";
import {
  WebAppDownloadBanner,
  WebTaoToolsExclusiveScreen,
} from "@/components/web-app-download-banner";
import { AdminWebEditionPanel } from "@/components/admin-web-edition-panel";
import type { AvailableRelease } from "@/lib/app-updates";

afterEach(() => {
  setWebEditionOverrideForTests(null);
  setDesktopPcEditionOverrideForTests(null);
  registerWebAdGateHandler(null);
});

describe("web-edition utilities", () => {
  it("validates safe URLs and rejects unsafe schemes", () => {
    expect(sanitizeWebUrl("https://hutaotiktok-api-2abr.onrender.com")).toBe(
      "https://hutaotiktok-api-2abr.onrender.com/",
    );
    expect(sanitizeWebUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeWebUrl("data:text/html,<h1>x</h1>")).toBeNull();
    expect(sanitizeWebUrl("//evil.example/ad.js")).toBeNull();
    expect(sanitizeWebUrl("/api/uploads/ad_123.mp4", { allowRelativeUploads: true })).toBe(
      "/api/uploads/ad_123.mp4",
    );
    expect(sanitizeWebUrl("/api/uploads/ad_123.mp4")).toBeNull();
  });

  it("enforces 10-30s bounds on ad countdown duration", () => {
    expect(clampWebAdDuration(2)).toBe(10);
    expect(clampWebAdDuration(99)).toBe(30);
    expect(clampWebAdDuration(18)).toBe(18);

    expect(pickRandomAdDuration(10, 30, () => 0)).toBe(10);
    expect(pickRandomAdDuration(10, 30, () => 0.999)).toBe(30);
    expect(pickRandomAdDuration(20, 12, () => 0.5)).toBe(20);
  });

  it("resolves Download the App link using admin override first, then latest APK release", () => {
    const release: AvailableRelease = {
      id: 7,
      versionCode: 65,
      versionName: "1.4.0",
      title: "Latest",
      changelog: "Fixes",
      downloadUrl: "/api/app-updates/7/download",
      fileSize: 12_000_000,
      sha256: null,
      isMandatory: false,
      minSupportedVersionCode: null,
      downloadCount: 10,
      createdAt: "2026-12-10T00:00:00Z",
      downloadAvailable: true,
    };

    const autoTarget = resolveWebAppDownloadTarget({
      customDownloadUrl: null,
      latestRelease: release,
    });
    expect(autoTarget.source).toBe("latest_release");
    expect(autoTarget.versionName).toBe("1.4.0");
    expect(autoTarget.url).toContain("/api/app-updates/7/download");

    const overrideTarget = resolveWebAppDownloadTarget({
      customDownloadUrl: "https://example.com/hutaotik-latest.apk",
      latestRelease: release,
    });
    expect(overrideTarget.source).toBe("admin_override");
    expect(overrideTarget.url).toBe("https://example.com/hutaotik-latest.apk");

    const fallbackTarget = resolveWebAppDownloadTarget({
      customDownloadUrl: null,
      latestRelease: null,
    });
    expect(fallbackTarget.source).toBe("unavailable");
    expect(fallbackTarget.url).toBeNull();
  });

  it("keeps AI Studio preview and native Android APK in full app mode while forcing Render to Web Edition", () => {
    const fakeWin: {
      __HUTAOTIK_WEB_EDITION__?: boolean;
      AndroidStorageBridge?: unknown;
      location?: { hostname: string; search: string };
    } = {
      location: { hostname: "ais-dev-preview.asia-east1.run.app", search: "" },
    };
    vi.stubGlobal("window", fakeWin);
    setWebEditionOverrideForTests(null);

    try {
      // AI Studio preview opens the untouched full HutaoTik app by default
      expect(isWebEdition()).toBe(false);

      // Render hostname always activates Web Edition
      fakeWin.location = { hostname: "hutaotiktok-api-2abr.onrender.com", search: "" };
      expect(isWebEdition()).toBe(true);

      // Even if a custom domain points at Render, server-injected boot flag activates Web Edition
      fakeWin.location = { hostname: "custom-web.example.com", search: "" };
      fakeWin.__HUTAOTIK_WEB_EDITION__ = true;
      expect(isWebEdition()).toBe(true);

      // Native Android APK NEVER runs Web Edition
      fakeWin.AndroidStorageBridge = {};
      expect(isWebEdition()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rotates active sponsor ads and third-party ad network, falling back to app promo", () => {
    const sponsors = [
      {
        id: "s1",
        title: "Sponsor One",
        mediaType: "image" as const,
        mediaUrl: "/api/uploads/ad_1.jpg",
        durationSeconds: 15,
        enabled: true,
      },
      {
        id: "s2",
        title: "Disabled Sponsor",
        mediaType: "video" as const,
        mediaUrl: "/api/uploads/ad_2.mp4",
        enabled: false,
      },
    ];

    const slot0 = pickWebDownloadAdSlot(
      {
        minSeconds: 10,
        maxSeconds: 25,
        adMode: "both",
        adNetworkUrl: "https://ads.example.com/slot",
        sponsorAds: sponsors,
      },
      0,
      () => 0.5,
    );
    expect(slot0.kind).toBe("sponsor");
    expect(slot0.durationSeconds).toBe(15);

    const slot1 = pickWebDownloadAdSlot(
      {
        minSeconds: 10,
        maxSeconds: 25,
        adMode: "both",
        adNetworkUrl: "https://ads.example.com/slot",
        sponsorAds: sponsors,
      },
      1,
      () => 0,
    );
    expect(slot1.kind).toBe("network");
    expect(slot1.durationSeconds).toBe(10);

    const promoFallback = pickWebDownloadAdSlot(
      {
        minSeconds: 12,
        maxSeconds: 20,
        adMode: "both",
        adNetworkUrl: null,
        sponsorAds: [],
      },
      0,
      () => 0.99,
    );
    expect(promoFallback.kind).toBe("app_promo");
    expect(promoFallback.durationSeconds).toBe(20);
  });

  it("runs the ad gate on every download in Web Edition and skips it in full app mode", async () => {
    const spy = vi.fn(async () => "executed" as const);
    registerWebAdGateHandler(spy);

    setWebEditionOverrideForTests(false);
    expect(isWebEdition()).toBe(false);
    const nativeResult = await requestWebDownloadAdGate({ filename: "clip.mp4" });
    expect(nativeResult).toBe("approved");
    expect(spy).not.toHaveBeenCalled();

    setWebEditionOverrideForTests(true);
    expect(isWebEdition()).toBe(true);
    const webResult1 = await requestWebDownloadAdGate({ filename: "clip1.mp4" });
    const webResult2 = await requestWebDownloadAdGate({ filename: "clip2.mp4" });
    expect(webResult1).toBe("executed");
    expect(webResult2).toBe("executed");
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("renders WebAppDownloadBanner, WebTaoToolsExclusiveScreen, and AdminWebEditionPanel", () => {
    const qc = new QueryClient();

    setWebEditionOverrideForTests(false);
    const hiddenBanner = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <WebAppDownloadBanner currentPath="/" />
      </QueryClientProvider>,
    );
    expect(hiddenBanner).toBe("");

    setWebEditionOverrideForTests(true);
    const visibleBanner = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <WebAppDownloadBanner currentPath="/" />
      </QueryClientProvider>,
    );
    expect(visibleBanner).toContain("web-edition-full-app-banner");
    expect(visibleBanner).toContain("zero ads");
    expect(visibleBanner).toContain("TaoTools");

    const exclusiveHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <WebTaoToolsExclusiveScreen />
      </QueryClientProvider>,
    );
    expect(exclusiveHtml).toContain("web-taotools-exclusive-screen");
    expect(exclusiveHtml).toContain("TaoTools is Only in the Full App");

    const adminPanelHtml = renderToStaticMarkup(
      <AdminWebEditionPanel
        value={{
          webAppDownloadUrl: null,
          webAdsEnabled: true,
          webAdMinSeconds: 10,
          webAdMaxSeconds: 30,
          webAdNetworkUrl: null,
          webAdMode: "both",
          webSponsorAds: [],
        }}
        latestReleaseVersion="1.3.2"
        getUploadHeaders={() => ({})}
        onSave={() => {}}
      />,
    );
    expect(adminPanelHtml).toContain("admin-web-edition-panel");
    expect(adminPanelHtml).toContain("admin-web-ads-enabled-switch");
    expect(adminPanelHtml).toContain(RENDER_WEB_ORIGIN);
    expect(adminPanelHtml).toContain("Custom Sponsor Ads");

    const adminPanelOffHtml = renderToStaticMarkup(
      <AdminWebEditionPanel
        value={{
          webAppDownloadUrl: null,
          webAdsEnabled: false,
          webAdMinSeconds: 10,
          webAdMaxSeconds: 30,
          webAdNetworkUrl: null,
          webAdMode: "both",
          webSponsorAds: [],
        }}
        latestReleaseVersion="1.3.2"
        getUploadHeaders={() => ({})}
        onSave={() => {}}
      />,
    );
    expect(adminPanelOffHtml).toContain("Ads are turned OFF on HutaoTik Web");
  });

  it("hides Local Save card on Home and Android-only Settings/OPT/Updates on Web Edition", async () => {
    const { default: Home } = await import("@/pages/home");
    const { default: Settings } = await import("@/pages/settings");
    const { Layout } = await import("@/components/layout");
    const qc = new QueryClient();

    setWebEditionOverrideForTests(true);

    const webLayoutHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <Layout>
          <Home />
        </Layout>
      </QueryClientProvider>,
    );
    expect(webLayoutHtml).toContain("web-edition-full-app-banner");
    expect(webLayoutHtml).not.toContain("home-download-location-card");
    expect(webLayoutHtml).not.toContain("Change Download Folder");
    expect(webLayoutHtml).not.toContain("opt-cloud-trigger");
    expect(webLayoutHtml).not.toContain("desktop-sidebar");
    expect(webLayoutHtml).not.toContain("desktop-framed-header");
    expect(webLayoutHtml).not.toContain("desktop-platform-grid");
    expect(webLayoutHtml).not.toContain("desktop-quick-guide-card");

    const webSettingsHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <Settings />
      </QueryClientProvider>,
    );
    expect(webSettingsHtml).toContain("Display Size");
    expect(webSettingsHtml).not.toContain("Display &amp; Top Bar");
    expect(webSettingsHtml).not.toContain("Top Bar Height");
    expect(webSettingsHtml).not.toContain("Launcher Icon");
    expect(webSettingsHtml).not.toContain("companion-external-identity-switch");

    // Native APK mode still keeps Download Location card and Android layout untouched (no PC chrome)
    setWebEditionOverrideForTests(false);
    setDesktopPcEditionOverrideForTests(false);
    const apkLayoutHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <Layout>
          <Home />
        </Layout>
      </QueryClientProvider>,
    );
    expect(apkLayoutHtml).toContain("home-download-location-card");
    expect(apkLayoutHtml).toContain("Change Download Folder");
    expect(apkLayoutHtml).toContain("Documents/");
    expect(apkLayoutHtml).not.toContain("desktop-sidebar");
    expect(apkLayoutHtml).not.toContain("desktop-framed-header");
    expect(apkLayoutHtml).not.toContain("desktop-platform-grid");
    expect(apkLayoutHtml).not.toContain("desktop-quick-guide-card");
  });

  it("detects HutaoTik PC via window.HutaoTikPC or ?edition=pc and renders PC studio controls", async () => {
    const openSpy = vi.fn();
    const fakeWin: {
      HutaoTikPC?: { platform: string; version: string; openDownloadsFolder: () => void };
      location?: { hostname: string; search: string; hash: string };
    } = {
      location: { hostname: "localhost", search: "?edition=pc", hash: "" },
    };
    vi.stubGlobal("window", fakeWin);

    try {
      expect(isDesktopPcEdition()).toBe(true);
      expect(isWebEdition()).toBe(false);
      expect(canOpenPcDownloadsFolder()).toBe(false);
      expect(openPcDownloadsFolder()).toBe(false);

      fakeWin.location = { hostname: "localhost", search: "", hash: "" };
      fakeWin.HutaoTikPC = {
        platform: "win32",
        version: "1.3.4",
        openDownloadsFolder: openSpy,
      };
      expect(isDesktopPcEdition()).toBe(true);
      expect(canOpenPcDownloadsFolder()).toBe(true);
      expect(openPcDownloadsFolder()).toBe(true);
      expect(openSpy).toHaveBeenCalledTimes(1);

      const { default: Home } = await import("@/pages/home");
      const { Layout } = await import("@/components/layout");
      const qc = new QueryClient();

      const pcHtml = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <Layout>
            <Home />
          </Layout>
        </QueryClientProvider>,
      );
      expect(pcHtml).toContain("desktop-sidebar");
      expect(pcHtml).toContain("desktop-framed-header");
      expect(pcHtml).toContain("desktop-platform-grid");
      expect(pcHtml).toContain("desktop-open-downloads-folder");
      expect(pcHtml).toContain("home-open-pc-folder-btn");
      expect(pcHtml).toContain("Downloads/");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
