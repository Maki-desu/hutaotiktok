import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fcmMockState } from "./helpers/mock-fcm";
import { createFakeApkBuffer, startTestServer } from "./helpers/http-sse";
import {
  renderStatic,
  resetGlobals,
  setupBrowserStubs,
} from "./helpers/react-ssr";
import { appReleasesTable, getMockTableRows } from "./helpers/mock-db";

import * as appUpdates from "@/lib/app-updates";
import * as notifications from "@/lib/notifications";
import Settings from "@/pages/settings";
import Suggestions from "@/pages/suggestions";
import AdminPublisher from "@/pages/admin-publisher";
import App from "@/App";

const REPO_ROOT = path.resolve(__dirname, "../..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

afterEach(() => {
  resetGlobals();
  vi.restoreAllMocks();
});

describe("Tier 3: Cross-Feature Pairwise Combinations (R1–R6)", () => {
  it("R1 + R2: active Neon release within 24h & downloadable hides request button; expired & unavailable enables it", async () => {
    const srv = await startTestServer();
    try {
      const form = new FormData();
      form.append("title", "Neon Drop");
      form.append("changelog", "Fresh Neon update");
      form.append("versionCode", "90");
      form.append("versionName", "1.6.0");
      form.append(
        "apk",
        new Blob([createFakeApkBuffer("r1-r2")], {
          type: "application/vnd.android.package-archive",
        }),
        "neon-90.apk",
      );

      const pub = await srv.multipart<{
        release: {
          createdAt: string;
          downloadAvailable: boolean;
          versionCode: number;
        };
      }>("/api/admin/app-updates", form, { admin: true });
      expect(pub.status).toBe(201);

      const expActive = appUpdates.getReleaseExpirationStatus(
        pub.data.release.createdAt,
        new Date(pub.data.release.createdAt).getTime() + 60 * 60 * 1000,
      );
      expect(expActive.isExpired).toBe(false);
      expect(
        appUpdates.canRequestNewUpdate({
          hasUpdate: true,
          downloadAvailable: pub.data.release.downloadAvailable,
          downloadFailed: false,
        }),
      ).toBe(false);

      const [stored] = getMockTableRows<{ fileName: string | null }>(appReleasesTable);
      fs.unlinkSync(path.join(process.env.APK_STORAGE_DIR!, stored.fileName!));

      const latestAfterDelete = await srv.json<{
        createdAt: string;
        downloadAvailable: boolean;
      }>("/api/app-updates/latest");
      expect(latestAfterDelete.data.downloadAvailable).toBe(false);

      const expExpired = appUpdates.getReleaseExpirationStatus(
        latestAfterDelete.data.createdAt,
        new Date(latestAfterDelete.data.createdAt).getTime() +
          appUpdates.ONE_DAY_MS +
          1000,
      );
      expect(expExpired.isExpired).toBe(true);
      expect(
        appUpdates.canRequestNewUpdate({
          hasUpdate: true,
          downloadAvailable: latestAfterDelete.data.downloadAvailable,
          downloadFailed: false,
        }),
      ).toBe(true);
    } finally {
      await srv.close();
    }
  });

  it("R2 + R5: missing APK update request triggers SSE update_request and increments Admin stats.updateRequestsPending", async () => {
    const srv = await startTestServer();
    try {
      const sse = await srv.openSse("/api/admin/app-updates/stream", { admin: true });
      await sse.readNextEvent();

      setupBrowserStubs({
        origin: srv.baseUrl,
        initialStorage: { hutaotik_install_id: "ht_combo_r2_r5_01" },
        fetchHandler: (input, init, nativeFetch) => {
          const url = typeof input === "string" ? input : input.toString();
          return nativeFetch(
            url.startsWith("http") ? url : `${srv.baseUrl}${url}`,
            init,
          );
        },
      });

      const reqRes = await appUpdates.requestNewUpdate({
        release: { id: 1, versionCode: 91, versionName: "1.6.1" },
        reason: "download_unavailable",
      });
      expect(reqRes.ok).toBe(true);

      const evt = await sse.waitForEvent(
        (e) => (e.data as { type?: string })?.type === "update_request",
      );
      expect((evt.data as { type: string }).type).toBe("update_request");

      const admin = await srv.json<{
        stats: { updateRequestsPending: number };
      }>("/api/admin/app-updates", { admin: true });
      expect(admin.data.stats.updateRequestsPending).toBe(1);

      await sse.close();
    } finally {
      await srv.close();
    }
  });

  it("R2 + R5 (resolution): publishing replacement APK + resolving request + device SHA-256 check-in clears outdatedCount and pendingCount", async () => {
    const srv = await startTestServer();
    try {
      const sha = "f".repeat(64);
      const reqRes = await srv.json<{ request: { id: number } }>(
        "/api/app-updates/request",
        {
          method: "POST",
          bodyJson: {
            installId: "ht_resolve_flow_01",
            currentVersionCode: 48,
            currentVersionName: "1.2.32",
            targetVersionCode: 92,
            reason: "download_failed",
          },
        },
      );
      expect(reqRes.status).toBe(201);

      await srv.json("/api/admin/app-updates", {
        method: "POST",
        admin: true,
        bodyJson: {
          title: "Replacement 92",
          changelog: "Restored APK",
          versionCode: 92,
          versionName: "1.6.2",
          downloadUrl: "https://example.com/hutaotik-92.apk",
          sha256: sha,
          sendPush: false,
        },
      });

      await srv.json(`/api/admin/app-update-requests/${reqRes.data.request.id}`, {
        method: "PATCH",
        admin: true,
        bodyJson: { status: "resolved" },
      });

      await srv.json("/api/app-updates/check-in", {
        method: "POST",
        bodyJson: {
          installId: "ht_resolve_flow_01",
          versionCode: 48,
          versionName: "1.2.32",
          apkSha256: sha,
          platform: "android",
        },
      });

      const admin = await srv.json<{
        stats: {
          upToDateCount: number;
          outdatedCount: number;
          updateRequestsPending: number;
        };
      }>("/api/admin/app-updates", { admin: true });

      expect(admin.data.stats.upToDateCount).toBe(1);
      expect(admin.data.stats.outdatedCount).toBe(0);
      expect(admin.data.stats.updateRequestsPending).toBe(0);
    } finally {
      await srv.close();
    }
  });

  it("R3 + R4: stale false localStorage prefs + removed Settings menu keep platform notifications local-only while delivering Admin push", async () => {
    const notifyCustomPush = vi.fn();
    const srv = await startTestServer();

    try {
      await srv.json("/api/admin/push-notifications", {
        method: "POST",
        admin: true,
        bodyJson: {
          title: "Combo R3+R4",
          body: "Admin push arrives despite stale false prefs",
          accentType: "info",
          targetRoute: "/",
        },
      });

      setupBrowserStubs({
        origin: srv.baseUrl,
        visibilityState: "hidden",
        notificationPermission: "granted",
        initialStorage: {
          hutaotik_notif_prefs_v1: JSON.stringify({
            downloads: false,
            updates: false,
            announcements: false,
          }),
        },
      });
      const settingsHtml = renderStatic(<Settings />);
      expect(settingsHtml).not.toMatch(/Push Notifications/i);

      resetGlobals();
      const { notificationsFired, fetchMock } = setupBrowserStubs({
        visibilityState: "hidden",
        notificationPermission: "granted",
        initialStorage: {
          hutaotik_notif_prefs_v1: JSON.stringify({
            downloads: false,
            updates: false,
            announcements: false,
          }),
        },
      });
      notifications.notifyWebFetchComplete("TikTok", "Local Clip");
      notifications.notifyWebFetchComplete("Instagram", "Local Reel");
      expect(notificationsFired).toHaveLength(2);
      expect(fetchMock).not.toHaveBeenCalled();

      resetGlobals();
      setupBrowserStubs({
        origin: srv.baseUrl,
        initialStorage: {
          hutaotik_notif_prefs_v1: JSON.stringify({
            downloads: false,
            updates: false,
            announcements: false,
          }),
        },
        bridge: {
          getNotificationStatus: () => JSON.stringify({ granted: true, sdkInt: 34 }),
          notifyCustomPush,
        },
        fetchHandler: (input, init, nativeFetch) => {
          const url = typeof input === "string" ? input : input.toString();
          return nativeFetch(
            url.startsWith("http") ? url : `${srv.baseUrl}${url}`,
            init,
          );
        },
      });

      const delivered = await notifications.checkCustomPushNotifications();
      expect(delivered?.title).toBe("Combo R3+R4");
      expect(notifyCustomPush).toHaveBeenCalledTimes(1);
    } finally {
      await srv.close();
    }
  });

  it("R3 + R2: stale false updates pref + removed Settings menu still triggers local update notifications", () => {
    const notifyUpdateAvailable = vi.fn();
    setupBrowserStubs({
      initialStorage: {
        hutaotik_notif_prefs_v1: JSON.stringify({
          downloads: false,
          updates: false,
          announcements: false,
        }),
      },
      bridge: {
        getNotificationStatus: () => JSON.stringify({ granted: true, sdkInt: 34 }),
        notifyUpdateAvailable,
      },
    });

    const settingsHtml = renderStatic(<Settings />);
    expect(settingsHtml).not.toMatch(/App Update Alerts/i);

    notifications.triggerUpdateNotification({
      versionCode: 93,
      versionName: "1.6.3",
      title: "Neon Build",
      changelog: "Local alert active",
    });
    expect(notifyUpdateAvailable).toHaveBeenCalledTimes(1);
  });

  it("R1 + R6: Suggestions and AdminPublisher share Bug Report & Suggestions branding without Suggestion Box or Carbon classes", () => {
    setupBrowserStubs({ hash: "#/suggestions" });
    const suggestionsHtml = renderStatic(<Suggestions />);
    expect(suggestionsHtml).toMatch(/bug\s+report\s*(?:&amp;|&|and)\s*suggestions/i);
    expect(suggestionsHtml).not.toMatch(/suggestion\s*box/i);

    resetGlobals();
    setupBrowserStubs({
      initialStorage: { hutaotik_release_admin_token: "e2e-admin-token" },
    });
    const adminHtml = renderStatic(<AdminPublisher />);
    expect(adminHtml).toMatch(/bug\s+report\s*(?:&amp;|&|and)\s*suggestions/i);
    expect(adminHtml).not.toMatch(/suggestions?\s*box/i);

    const suggestionsSrc = readRepoFile("artifacts/hutaotik/src/pages/suggestions.tsx");
    const adminSrc = readRepoFile("artifacts/hutaotik/src/pages/admin-publisher.tsx");
    expect(suggestionsSrc).not.toMatch(/carbon-bug-/i);
    expect(adminSrc).not.toMatch(/carbon-bug-/i);
  });

  it("R4 + R6: user bug report submission triggers 0 FCM broadcasts while admin custom push to /suggestions broadcasts to all devices", async () => {
    const srv = await startTestServer();
    try {
      await srv.json("/api/app-updates/register-device", {
        method: "POST",
        bodyJson: { token: "fcm-r4-r6-device-token-01" },
      });
      await srv.json("/api/app-updates/register-device", {
        method: "POST",
        bodyJson: { token: "fcm-r4-r6-device-token-02" },
      });

      const bugRes = await srv.json("/api/suggestions", {
        method: "POST",
        bodyJson: {
          authorName: "User1",
          content: "Pinterest download progress bar bug",
        },
      });
      expect(bugRes.status).toBe(201);
      expect(fcmMockState.multicastCalls).toHaveLength(0);

      const pushRes = await srv.json<{
        push: { deviceCount: number; deliveredCount: number };
      }>("/api/admin/push-notifications", {
        method: "POST",
        admin: true,
        bodyJson: {
          title: "Bug Fix Update",
          body: "Check Bug Report & Suggestions",
          accentType: "update",
          targetRoute: "/suggestions",
        },
      });
      expect(pushRes.status).toBe(201);
      expect(pushRes.data.push.deviceCount).toBe(2);
      expect(pushRes.data.push.deliveredCount).toBe(2);
      expect(fcmMockState.multicastCalls).toHaveLength(1);
      expect(fcmMockState.multicastCalls[0].data?.route).toBe("/suggestions");
    } finally {
      await srv.close();
    }
  });

  it("R4 + R5: Android & Web check-ins notify Admin SSE stream only and trigger 0 FCM user broadcasts", async () => {
    const srv = await startTestServer();
    try {
      await srv.json("/api/app-updates/register-device", {
        method: "POST",
        bodyJson: { token: "fcm-r4-r5-device-token-01" },
      });

      const sse = await srv.openSse("/api/admin/app-updates/stream", { admin: true });
      await sse.readNextEvent();

      await srv.json("/api/app-updates/check-in", {
        method: "POST",
        bodyJson: {
          installId: "ht_web_combo_01",
          versionCode: 48,
          versionName: "1.2.32",
          platform: "web",
        },
      });
      await srv.json("/api/app-updates/check-in", {
        method: "POST",
        bodyJson: {
          installId: "ht_android_combo_01",
          versionCode: 48,
          versionName: "1.2.32",
          platform: "android",
        },
      });

      const evt = await sse.waitForEvent(
        (e) => (e.data as { type?: string })?.type === "device_checkin",
      );
      expect((evt.data as { type: string }).type).toBe("device_checkin");
      expect(fcmMockState.multicastCalls).toHaveLength(0);
      await sse.close();
    } finally {
      await srv.close();
    }
  });

  it("R1 + R3 + R4: App SSR in user mode on #/settings omits Push Notifications menu while local & update subsystems stay active", () => {
    vi.stubEnv("VITE_APP_MODE", "user");
    setupBrowserStubs({
      hash: "#/settings",
      initialStorage: {
        hutaotik_notif_prefs_v1: JSON.stringify({
          downloads: false,
          updates: false,
          announcements: false,
        }),
      },
    });

    const appHtml = renderStatic(<App />);
    expect(appHtml).not.toMatch(/Push Notifications/i);
    expect(notifications.loadNotificationPreferences()).toEqual({
      downloads: true,
      updates: true,
      announcements: true,
    });
  });

  it("R2 + R4: admin notify on release with missing APK broadcasts FCM push while latest reports downloadAvailable=false", async () => {
    const srv = await startTestServer();
    try {
      await srv.json("/api/app-updates/register-device", {
        method: "POST",
        bodyJson: { token: "fcm-r2-r4-device-token-01" },
      });

      const form = new FormData();
      form.append("title", "Ephemeral APK");
      form.append("changelog", "Test missing disk APK + notify");
      form.append("versionCode", "94");
      form.append("versionName", "1.6.4");
      form.append(
        "apk",
        new Blob([createFakeApkBuffer("r2-r4")], {
          type: "application/vnd.android.package-archive",
        }),
        "ephemeral-94.apk",
      );

      const pub = await srv.multipart<{ release: { id: number } }>(
        "/api/admin/app-updates",
        form,
        { admin: true },
      );

      const [stored] = getMockTableRows<{ fileName: string | null }>(appReleasesTable);
      fs.unlinkSync(path.join(process.env.APK_STORAGE_DIR!, stored.fileName!));

      const notify = await srv.json<{ push: { deliveredCount: number } }>(
        `/api/admin/app-updates/${pub.data.release.id}/notify`,
        { method: "POST", admin: true },
      );
      expect(notify.status).toBe(200);
      expect(notify.data.push.deliveredCount).toBe(1);

      const latest = await srv.json<{ downloadAvailable: boolean }>(
        "/api/app-updates/latest",
      );
      expect(latest.data.downloadAvailable).toBe(false);
      expect(
        appUpdates.canRequestNewUpdate({
          hasUpdate: true,
          downloadAvailable: latest.data.downloadAvailable,
          downloadFailed: false,
        }),
      ).toBe(true);
    } finally {
      await srv.close();
    }
  });

  it("R5 + R6: unlocked AdminPublisher SSR simultaneously renders Users tab and Bug Report & Suggestions tab", () => {
    setupBrowserStubs({
      initialStorage: { hutaotik_release_admin_token: "e2e-admin-token" },
    });
    const html = renderStatic(<AdminPublisher />);
    expect(html).toMatch(/Users/);
    expect(html).toMatch(/bug\s+report\s*(?:&amp;|&|and)\s*suggestions/i);
    expect(html).not.toMatch(/suggestions?\s*box/i);
  });

  it("R1 + R2 + R6: consistent installId flows across requestNewUpdate() and suggestions voting/submission", async () => {
    const srv = await startTestServer();
    try {
      setupBrowserStubs({
        origin: srv.baseUrl,
        initialStorage: { hutaotik_install_id: "ht_shared_identity_99" },
        fetchHandler: (input, init, nativeFetch) => {
          const url = typeof input === "string" ? input : input.toString();
          return nativeFetch(
            url.startsWith("http") ? url : `${srv.baseUrl}${url}`,
            init,
          );
        },
      });

      const installId = appUpdates.getOrCreateInstallId();
      const reqRes = await appUpdates.requestNewUpdate({
        release: { id: 2, versionCode: 95, versionName: "1.6.5" },
        reason: "expired",
      });
      expect(reqRes.ok).toBe(true);
      expect(reqRes.request?.installId).toBe(installId);

      const sugRes = await srv.json<{
        suggestion: { id: number; hasUpvoted: boolean; upvotes: number };
      }>("/api/suggestions", {
        method: "POST",
        bodyJson: {
          authorName: "Tester",
          content: "Carbon bug report with same installId",
          voterId: installId,
        },
      });
      expect(sugRes.status).toBe(201);
      expect(sugRes.data.suggestion.hasUpvoted).toBe(true);
      expect(sugRes.data.suggestion.upvotes).toBe(1);
    } finally {
      await srv.close();
    }
  });
});
