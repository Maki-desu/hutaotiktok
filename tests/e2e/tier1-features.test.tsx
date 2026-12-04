import fs from "node:fs";
import path from "node:path";
import React from "react";
import { Capacitor } from "@capacitor/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fcmMockState } from "./helpers/mock-fcm";
import { createFakeApkBuffer, startTestServer } from "./helpers/http-sse";
import {
  renderStatic,
  renderWithQueryClient,
  resetGlobals,
  setupBrowserStubs,
} from "./helpers/react-ssr";
import { seedMockRow, appUpdateDevicesTable } from "./helpers/mock-db";

import * as appUpdates from "@/lib/app-updates";
import * as notifications from "@/lib/notifications";
import { Layout } from "@/components/layout";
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

describe("Tier 1: Feature Coverage (R1–R6)", () => {
  describe("R1: Clean Update & Bug Surfaces (No Neon/Carbon Theme Overrides)", () => {
    it("omits removed Neon update classes and badges from update surfaces and stylesheet", () => {
      const updatesSrc = readRepoFile("artifacts/hutaotik/src/pages/updates.tsx");
      const checkerSrc = readRepoFile(
        "artifacts/hutaotik/src/components/app-update-checker.tsx",
      );
      const cssSrc = readRepoFile("artifacts/hutaotik/src/index.css");

      expect(/neon-update-/i.test(updatesSrc)).toBe(false);
      expect(/neon-update-/i.test(checkerSrc)).toBe(false);
      expect(/neon-update-/i.test(cssSrc)).toBe(false);
    });

    it("omits removed Carbon bug classes and badges from bug report surfaces and stylesheet", () => {
      const suggestionsSrc = readRepoFile(
        "artifacts/hutaotik/src/pages/suggestions.tsx",
      );
      const adminSrc = readRepoFile(
        "artifacts/hutaotik/src/pages/admin-publisher.tsx",
      );
      const cssSrc = readRepoFile("artifacts/hutaotik/src/index.css");

      expect(/carbon-bug-/i.test(suggestionsSrc)).toBe(false);
      expect(/carbon-bug-/i.test(adminSrc)).toBe(false);
      expect(/carbon-bug-/i.test(cssSrc)).toBe(false);
    });

    it("renders Suggestions SSR cleanly with bug-report copy", () => {
      setupBrowserStubs({ hash: "#/suggestions" });
      const html = renderStatic(<Suggestions />);
      expect(html.length).toBeGreaterThan(200);
      expect(html).not.toMatch(/suggestion\s*box/i);
      expect(html).toMatch(/bug/i);
    });

    it("renders App SSR in user mode on #/updates cleanly", () => {
      vi.stubEnv("VITE_APP_MODE", "user");
      setupBrowserStubs({ hash: "#/updates" });
      const html = renderStatic(<App />);
      expect(html.length).toBeGreaterThan(200);
      expect(html).not.toMatch(/Hutaotik Admin/i);
    });

    it("renders App SSR in admin mode mounting Hutaotik Admin cleanly", () => {
      vi.stubEnv("VITE_APP_MODE", "admin");
      setupBrowserStubs({
        hash: "#/",
        initialStorage: { hutaotik_release_admin_token: "e2e-admin-token" },
      });
      const html = renderStatic(<App />);
      expect(html).toMatch(/Hutaotik Admin/i);
    });
  });

  describe("R2: 1-Day Update Notice, Conditional Request Button & Admin Retrieval", () => {
    it("exports ONE_DAY_MS equal to 86,400,000 ms (24 hours)", () => {
      expect(appUpdates.ONE_DAY_MS).toBe(86_400_000);
    });

    it("reports pre-expiry remaining time and 1-day notice within 24h of release", () => {
      expect(typeof appUpdates.getReleaseExpirationStatus).toBe("function");
      const createdAt = "2026-11-28T00:00:00.000Z";
      const nowMs = new Date(createdAt).getTime() + 2 * 60 * 60 * 1000;
      const status = appUpdates.getReleaseExpirationStatus(createdAt, nowMs);

      expect(status.isExpired).toBe(false);
      expect(status.remainingMs).toBe(22 * 60 * 60 * 1000);
      expect(status.noticeText).toMatch(/1\s*day|24\s*h/i);
      expect(status.remainingLabel).toMatch(/remaining|22h/i);
    });

    it("reports expired status once 1 day (24h) has elapsed since release", () => {
      expect(typeof appUpdates.getReleaseExpirationStatus).toBe("function");
      const createdAt = "2026-11-28T00:00:00.000Z";
      const nowMs = new Date(createdAt).getTime() + 25 * 60 * 60 * 1000;
      const status = appUpdates.getReleaseExpirationStatus(createdAt, nowMs);

      expect(status.isExpired).toBe(true);
      expect(status.remainingMs).toBe(0);
      expect(status.remainingLabel).toMatch(/expired/i);
      expect(status.noticeText).toMatch(/expired/i);
    });

    it("hides 'click to request a newupdate' when update download is available and has not failed", () => {
      expect(typeof appUpdates.canRequestNewUpdate).toBe("function");
      expect(
        appUpdates.canRequestNewUpdate({
          hasUpdate: true,
          downloadAvailable: true,
          downloadFailed: false,
        }),
      ).toBe(false);
    });

    it("enables 'click to request a newupdate' when download is unavailable or has failed", () => {
      expect(typeof appUpdates.canRequestNewUpdate).toBe("function");
      expect(
        appUpdates.canRequestNewUpdate({
          hasUpdate: true,
          downloadAvailable: false,
          downloadFailed: false,
        }),
      ).toBe(true);
      expect(
        appUpdates.canRequestNewUpdate({
          hasUpdate: true,
          downloadAvailable: true,
          downloadFailed: true,
        }),
      ).toBe(true);
    });

    it("wires 'click to request a newupdate' and 1-day notice in updates.tsx", () => {
      const updatesSrc = readRepoFile("artifacts/hutaotik/src/pages/updates.tsx");
      expect(updatesSrc.toLowerCase()).toContain("click to request a newupdate");
      expect(updatesSrc).toMatch(/canRequestNewUpdate/);
      expect(updatesSrc).toMatch(/getReleaseExpirationStatus/);
    });

    it("submits update request via requestNewUpdate() and retrieves/resolves it in Admin API", async () => {
      expect(typeof appUpdates.requestNewUpdate).toBe("function");
      const srv = await startTestServer();
      try {
        setupBrowserStubs({
          origin: srv.baseUrl,
          initialStorage: { hutaotik_install_id: "ht_device_r2_t1_01" },
          fetchHandler: (input, init, nativeFetch) => {
            const url = typeof input === "string" ? input : input.toString();
            const target = url.startsWith("http") ? url : `${srv.baseUrl}${url}`;
            return nativeFetch(target, init);
          },
        });

        const res = await appUpdates.requestNewUpdate({
          release: { id: 12, versionCode: 55, versionName: "1.2.40" },
          reason: "download_unavailable",
          errorMessage: "APK unavailable on server",
        });

        expect(res.ok).toBe(true);
        expect(res.request?.status).toBe("pending");
        expect(res.request?.targetVersionCode).toBe(55);

        const adminList = await srv.json<{
          requests: Array<{ id: number; installId: string; status: string }>;
          pendingCount: number;
        }>("/api/admin/app-update-requests", { admin: true });

        expect(adminList.status).toBe(200);
        expect(adminList.data.pendingCount).toBe(1);
        expect(adminList.data.requests[0].installId).toBe("ht_device_r2_t1_01");

        const patched = await srv.json<{
          ok: boolean;
          request: { status: string; resolvedAt: string | null };
        }>(`/api/admin/app-update-requests/${adminList.data.requests[0].id}`, {
          method: "PATCH",
          admin: true,
          bodyJson: { status: "resolved" },
        });
        expect(patched.status).toBe(200);
        expect(patched.data.request.status).toBe("resolved");
        expect(patched.data.request.resolvedAt).toBeTruthy();
      } finally {
        await srv.close();
      }
    });
  });

  describe("R3: Settings Push Notifications Menu Removal & Active Delivery", () => {
    it("removes the Push Notifications menu/section and its toggles from Settings SSR", () => {
      setupBrowserStubs({ hash: "#/settings" });
      const html = renderStatic(<Settings />);
      expect(html).not.toMatch(/Push Notifications/i);
      expect(html).not.toMatch(/Live Download Notifications/i);
      expect(html).not.toMatch(/App Update Alerts/i);
      expect(html).not.toMatch(/Announcement Alerts/i);
    });

    it("keeps remaining Settings sections intact after Push Notifications menu removal", () => {
      setupBrowserStubs({ hash: "#/settings" });
      const html = renderStatic(<Settings />);
      expect(html).toMatch(/Display Size/i);
      expect(html).toMatch(/Font Style/i);
      expect(html).toMatch(/Themes/i);
      expect(html).toMatch(/Storage/i);
    });

    it("keeps downloads, updates, and announcements active despite legacy false localStorage prefs", () => {
      setupBrowserStubs({
        initialStorage: {
          hutaotik_notif_prefs_v1: JSON.stringify({
            downloads: false,
            updates: false,
            announcements: false,
          }),
        },
      });
      const prefs = notifications.loadNotificationPreferences();
      const status = notifications.getNotificationStatus();

      expect(prefs).toEqual({
        downloads: true,
        updates: true,
        announcements: true,
      });
      expect(status.downloads).toBe(true);
      expect(status.updates).toBe(true);
      expect(status.announcements).toBe(true);
    });

    it("still fires native update and live download notifications with stale false prefs", () => {
      const notifyUpdateAvailable = vi.fn();
      const startLiveDownloadNotification = vi.fn();
      const updateLiveDownloadNotification = vi.fn();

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
          startLiveDownloadNotification,
          updateLiveDownloadNotification,
        },
      });

      notifications.triggerUpdateNotification({
        versionCode: 52,
        versionName: "1.2.36",
        title: "Neon Update",
        changelog: "Fixes",
      });
      notifications.startLiveDownloadNotif("task-1", "Sample Video", "HutaoTik");
      notifications.updateLiveDownloadNotif("task-1", {
        percent: 55,
        loadedBytes: 550,
        totalBytes: 1000,
        status: "Downloading...",
      });

      expect(notifyUpdateAvailable).toHaveBeenCalledTimes(1);
      expect(startLiveDownloadNotification).toHaveBeenCalledTimes(1);
      expect(updateLiveDownloadNotification).toHaveBeenCalledTimes(1);
    });

    it("still fetches and delivers admin custom push notifications with stale false announcements pref", async () => {
      const notifyCustomPush = vi.fn();
      const { fetchMock } = setupBrowserStubs({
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
        fetchHandler: () =>
          new Response(
            JSON.stringify({
              notification: {
                id: 99,
                title: "Maintenance Notice",
                body: "Admin push active",
                accentType: "info",
                targetRoute: "/",
                createdAt: new Date().toISOString(),
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
      });

      const delivered = await notifications.checkCustomPushNotifications();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(delivered?.id).toBe(99);
      expect(notifyCustomPush).toHaveBeenCalledWith(
        99,
        "Maintenance Notice",
        "Admin push active",
        "info",
        "/",
      );
    });
  });

  describe("R4: Local-Only User Notifications & Admin Broadcast Delivery", () => {
    it("fires notifyWebFetchComplete strictly locally across all 6 platforms with 0 network fetch calls", () => {
      const { fetchMock, notificationsFired } = setupBrowserStubs({
        visibilityState: "hidden",
        notificationPermission: "granted",
      });

      const platforms = [
        "TikTok",
        "YouTube",
        "Facebook",
        "X",
        "Instagram",
        "Pinterest",
      ];
      for (const platform of platforms) {
        notifications.notifyWebFetchComplete(platform, `${platform} clip`);
      }

      expect(notificationsFired).toHaveLength(6);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("fires live download lifecycle notifications locally via AndroidStorageBridge with 0 network fetch calls", () => {
      const startLiveDownloadNotification = vi.fn();
      const updateLiveDownloadNotification = vi.fn();
      const finishLiveDownloadNotification = vi.fn();

      const { fetchMock } = setupBrowserStubs({
        bridge: {
          getNotificationStatus: () => JSON.stringify({ granted: true, sdkInt: 34 }),
          startLiveDownloadNotification,
          updateLiveDownloadNotification,
          finishLiveDownloadNotification,
        },
      });

      notifications.startLiveDownloadNotif("dl-1", "Clip", "HutaoTik");
      notifications.updateLiveDownloadNotif("dl-1", {
        percent: 50,
        loadedBytes: 500,
        totalBytes: 1000,
        status: "Downloading",
      });
      notifications.finishLiveDownloadNotif("dl-1", true, "clip.mp4", "HutaoTik");

      expect(startLiveDownloadNotification).toHaveBeenCalledTimes(1);
      expect(updateLiveDownloadNotification).toHaveBeenCalledTimes(1);
      expect(finishLiveDownloadNotification).toHaveBeenCalledTimes(1);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("confirms all 6 platform UI modules, TaoTools, and History never invoke admin push or broadcast endpoints", () => {
      const userFeatureFiles = [
        "artifacts/hutaotik/src/pages/home.tsx",
        "artifacts/hutaotik/src/components/youtube-section.tsx",
        "artifacts/hutaotik/src/components/facebook-section.tsx",
        "artifacts/hutaotik/src/components/twitter-section.tsx",
        "artifacts/hutaotik/src/components/social-video-section.tsx",
        "artifacts/hutaotik/src/pages/taotools.tsx",
        "artifacts/hutaotik/src/components/tao-compressor.tsx",
        "artifacts/hutaotik/src/components/bg-remover.tsx",
        "artifacts/hutaotik/src/components/taoenhance.tsx",
        "artifacts/hutaotik/src/pages/history.tsx",
      ];

      for (const relPath of userFeatureFiles) {
        const src = readRepoFile(relPath);
        expect(src).not.toMatch(/\/api\/admin\/push-notifications/);
        expect(src).not.toMatch(/\/api\/admin\/announcements/);
        expect(src).not.toMatch(/\/api\/admin\/app-updates\/\d+\/notify/);
        expect(src).not.toMatch(/firebase-admin/);
      }
    });

    it("confirms Android native notification services post strictly locally and perform only GET syncs", () => {
      const helperJava = readRepoFile(
        "artifacts/hutaotik/android/app/src/main/java/com/hutaotik/app/HutaoNotificationHelper.java",
      );
      const fgJava = readRepoFile(
        "artifacts/hutaotik/android/app/src/main/java/com/hutaotik/app/DownloadForegroundService.java",
      );
      const syncJava = readRepoFile(
        "artifacts/hutaotik/android/app/src/main/java/com/hutaotik/app/NotificationSyncJobService.java",
      );

      expect(helperJava).toMatch(/NotificationManagerCompat/);
      expect(fgJava).not.toMatch(/POST|push-notifications/);
      expect(syncJava).not.toMatch(/setRequestMethod\("POST"\)|\/api\/admin\//);
    });

    it("verifies backend user routes across all 6 platforms, suggestions, and update requests trigger 0 FCM multicasts", async () => {
      const srv = await startTestServer();
      try {
        seedMockRow(appUpdateDevicesTable, { token: "fcm-token-user-isolation-000001" });

        await srv.json("/api/tiktok/fetch", { method: "POST", bodyJson: { url: "" } });
        await srv.json("/api/youtube/info?url=https://example.com/not-yt");
        await srv.json("/api/facebook/info");
        await srv.json("/api/twitter/info?url=https://example.com/not-x");
        await srv.json("/api/instagram/info?url=https://example.com/not-ig");
        await srv.json("/api/pinterest/info?url=https://example.com/not-pin");
        await srv.json("/api/suggestions", {
          method: "POST",
          bodyJson: { authorName: "Tester", content: "Bug report local check" },
        });
        await srv.json("/api/app-updates/request", {
          method: "POST",
          bodyJson: { installId: "ht_user_r4_01", reason: "download_unavailable" },
        });
        await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: "ht_user_r4_01",
            versionCode: 48,
            versionName: "1.2.32",
            platform: "android",
          },
        });

        expect(fcmMockState.multicastCalls).toHaveLength(0);
      } finally {
        await srv.close();
      }
    });

    it("broadcasts admin custom push notifications to all registered devices via FCM multicast", async () => {
      const srv = await startTestServer();
      try {
        await srv.json("/api/app-updates/register-device", {
          method: "POST",
          bodyJson: { token: "fcm-registered-device-token-alpha-01" },
        });
        await srv.json("/api/app-updates/register-device", {
          method: "POST",
          bodyJson: { token: "fcm-registered-device-token-beta-02" },
        });

        const res = await srv.json<{
          notification: { id: number; targetRoute: string };
          push: { status: string; deviceCount: number; deliveredCount: number };
        }>("/api/admin/push-notifications", {
          method: "POST",
          admin: true,
          bodyJson: {
            title: "All Hands Alert",
            body: "Broadcast to everyone",
            accentType: "info",
            targetRoute: "/updates",
          },
        });

        expect(res.status).toBe(201);
        expect(res.data.push.status).toBe("sent");
        expect(res.data.push.deviceCount).toBe(2);
        expect(res.data.push.deliveredCount).toBe(2);
        expect(fcmMockState.multicastCalls).toHaveLength(1);
        expect(fcmMockState.multicastCalls[0].tokens.sort()).toEqual([
          "fcm-registered-device-token-alpha-01",
          "fcm-registered-device-token-beta-02",
        ]);
      } finally {
        await srv.close();
      }
    });

    it("broadcasts admin release publish, release notify, and announcements to all registered devices", async () => {
      const srv = await startTestServer();
      try {
        await srv.json("/api/app-updates/register-device", {
          method: "POST",
          bodyJson: { token: "fcm-broadcast-device-token-00001" },
        });
        await srv.json("/api/app-updates/register-device", {
          method: "POST",
          bodyJson: { token: "fcm-broadcast-device-token-00002" },
        });

        const form = new FormData();
        form.append("title", "Neon Release");
        form.append("changelog", "New features");
        form.append("versionCode", "60");
        form.append("versionName", "1.3.0");
        form.append(
          "apk",
          new Blob([createFakeApkBuffer("r4-release")], {
            type: "application/vnd.android.package-archive",
          }),
          "hutaotik.apk",
        );

        const pub = await srv.multipart<{
          release: { id: number };
          push: { deviceCount: number; deliveredCount: number };
        }>("/api/admin/app-updates", form, { admin: true });
        expect(pub.status).toBe(201);
        expect(pub.data.push.deliveredCount).toBe(2);

        const notify = await srv.json<{
          push: { deviceCount: number; deliveredCount: number };
        }>(`/api/admin/app-updates/${pub.data.release.id}/notify`, {
          method: "POST",
          admin: true,
        });
        expect(notify.status).toBe(200);
        expect(notify.data.push.deliveredCount).toBe(2);

        const ann = await srv.json<{
          push: { deviceCount: number; deliveredCount: number };
        }>("/api/admin/announcements", {
          method: "POST",
          admin: true,
          bodyJson: {
            content: "New announcement for all users",
            colorType: "info",
            isPermanent: true,
          },
        });
        expect(ann.status).toBe(201);
        expect(ann.data.push.deliveredCount).toBe(2);
        expect(fcmMockState.multicastCalls).toHaveLength(3);
      } finally {
        await srv.close();
      }
    });
  });

  describe("R5: Real-Time Hutaotik Admin Users Accuracy", () => {
    it("includes apkSha256 and recognizedVersionCode in sendDeviceCheckIn() for native devices", async () => {
      vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true);
      vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android");
      appUpdates.resetNativeInstalledAppInfoCache();

      const sha = "a".repeat(64);
      const { fetchMock } = setupBrowserStubs({
        initialStorage: {
          hutaotik_install_id: "ht_native_checkin_01",
          hutaotik_installed_release: JSON.stringify({ code: 55, lastUpdateTime: 1000 }),
        },
        bridge: {
          getInstalledAppInfo: () =>
            JSON.stringify({
              versionCode: 48,
              versionName: "1.2.32",
              lastUpdateTime: 1000,
              apkSha256: sha,
            }),
          getDeviceInfo: () =>
            JSON.stringify({ model: "Pixel 9", androidVersion: "15" }),
        },
      });

      await appUpdates.sendDeviceCheckIn({ force: true });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
      expect(body.apkSha256).toBe(sha);
      expect(body.recognizedVersionCode).toBe(55);
      expect(body.platform).toBe("android");
    });

    it("excludes platform='web' check-ins from Android APK fleet counts", async () => {
      const srv = await startTestServer();
      try {
        await srv.json("/api/admin/app-updates", {
          method: "POST",
          admin: true,
          bodyJson: {
            title: "Build 50",
            changelog: "Release 50",
            versionCode: 50,
            versionName: "1.2.50",
            downloadUrl: "https://example.com/hutaotik-50.apk",
            sendPush: false,
          },
        });

        const webRes = await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: "ht_web_visitor_001",
            versionCode: 48,
            versionName: "1.2.32",
            platform: "web",
          },
        });
        expect(webRes.status).toBe(204);

        const admin = await srv.json<{
          devices: unknown[];
          stats: { totalDevices: number; upToDateCount: number; outdatedCount: number };
        }>("/api/admin/app-updates", { admin: true });

        expect(admin.data.stats.totalDevices).toBe(0);
        expect(admin.data.stats.upToDateCount).toBe(0);
        expect(admin.data.stats.outdatedCount).toBe(0);
        expect(admin.data.devices).toHaveLength(0);
      } finally {
        await srv.close();
      }
    });

    it("reports outdatedCount === 0 when all Android devices are up to date via versionCode, recognizedVersionCode, or sha256", async () => {
      const srv = await startTestServer();
      try {
        const latestSha = "b".repeat(64);
        await srv.json("/api/admin/app-updates", {
          method: "POST",
          admin: true,
          bodyJson: {
            title: "Build 51",
            changelog: "Release 51",
            versionCode: 51,
            versionName: "1.2.51",
            downloadUrl: "https://example.com/hutaotik-51.apk",
            sha256: latestSha,
            sendPush: false,
          },
        });

        await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: "ht_dev_ver_51",
            versionCode: 51,
            versionName: "1.2.51",
            platform: "android",
          },
        });
        await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: "ht_dev_rec_51",
            versionCode: 48,
            versionName: "1.2.32",
            recognizedVersionCode: 51,
            platform: "android",
          },
        });
        await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: "ht_dev_sha_51",
            versionCode: 48,
            versionName: "1.2.32",
            apkSha256: latestSha,
            platform: "android",
          },
        });

        const admin = await srv.json<{
          devices: Array<{ installId: string; status: string }>;
          stats: { totalDevices: number; upToDateCount: number; outdatedCount: number };
        }>("/api/admin/app-updates", { admin: true });

        expect(admin.data.stats.totalDevices).toBe(3);
        expect(admin.data.stats.upToDateCount).toBe(3);
        expect(admin.data.stats.outdatedCount).toBe(0);
        expect(admin.data.devices.every((d) => d.status === "up_to_date")).toBe(true);
      } finally {
        await srv.close();
      }
    });

    it("returns accurate per-user devices[] status breakdown for mixed up-to-date and outdated devices", async () => {
      const srv = await startTestServer();
      try {
        await srv.json("/api/admin/app-updates", {
          method: "POST",
          admin: true,
          bodyJson: {
            title: "Build 52",
            changelog: "Release 52",
            versionCode: 52,
            versionName: "1.2.52",
            downloadUrl: "https://example.com/hutaotik-52.apk",
            sendPush: false,
          },
        });

        await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: "ht_dev_new_52",
            versionCode: 52,
            versionName: "1.2.52",
            platform: "android",
            deviceModel: "Pixel 8",
          },
        });
        await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: "ht_dev_old_47",
            versionCode: 47,
            versionName: "1.2.31",
            platform: "android",
            deviceModel: "Galaxy S22",
          },
        });

        const admin = await srv.json<{
          devices: Array<{ installId: string; status: string; effectiveVersionCode: number }>;
          stats: { totalDevices: number; upToDateCount: number; outdatedCount: number };
        }>("/api/admin/app-updates", { admin: true });

        expect(admin.data.stats.totalDevices).toBe(2);
        expect(admin.data.stats.upToDateCount).toBe(1);
        expect(admin.data.stats.outdatedCount).toBe(1);

        const byId = new Map(admin.data.devices.map((d) => [d.installId, d]));
        expect(byId.get("ht_dev_new_52")?.status).toBe("up_to_date");
        expect(byId.get("ht_dev_new_52")?.effectiveVersionCode).toBe(52);
        expect(byId.get("ht_dev_old_47")?.status).toBe("outdated");
        expect(byId.get("ht_dev_old_47")?.effectiveVersionCode).toBe(47);
      } finally {
        await srv.close();
      }
    });

    it("emits real-time SSE fleet_update event on /api/admin/app-updates/stream when a device checks in", async () => {
      const srv = await startTestServer();
      try {
        const sse = await srv.openSse("/api/admin/app-updates/stream", { admin: true });
        expect(sse.status).toBe(200);
        expect(sse.headers.get("content-type")).toMatch(/text\/event-stream/i);

        const connected = await sse.readNextEvent();
        expect(connected.event).toBe("fleet_update");
        expect((connected.data as { type: string }).type).toBe("connected");

        await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: "ht_sse_dev_01",
            versionCode: 50,
            versionName: "1.2.50",
            platform: "android",
          },
        });

        const evt = await sse.waitForEvent(
          (e) =>
            e.event === "fleet_update" &&
            (e.data as { type?: string })?.type === "device_checkin",
        );
        expect((evt.data as { type: string }).type).toBe("device_checkin");
        await sse.close();
      } finally {
        await srv.close();
      }
    });

    it("renders Users tab in unlocked AdminPublisher SSR and wires SSE stream subscription", () => {
      setupBrowserStubs({
        initialStorage: { hutaotik_release_admin_token: "e2e-admin-token" },
      });
      const html = renderStatic(<AdminPublisher />);
      expect(html).toMatch(/Users/);

      const adminSrc = readRepoFile("artifacts/hutaotik/src/pages/admin-publisher.tsx");
      expect(adminSrc).toMatch(/\/api\/admin\/app-updates\/stream/);
    });

    it("integrates /api/admin/app-update-requests in AdminPublisher", () => {
      const adminSrc = readRepoFile("artifacts/hutaotik/src/pages/admin-publisher.tsx");
      expect(adminSrc).toMatch(/\/api\/admin\/app-update-requests/);
    });
  });

  describe("R6: Rename Suggestion Box to Bug Report and Suggestions", () => {
    it("displays Bug Report and Suggestions in Layout navigation when at #/suggestions", () => {
      setupBrowserStubs({ hash: "#/suggestions" });
      const html = renderWithQueryClient(
        <Layout>
          <div>child</div>
        </Layout>,
      );

      expect(html).toMatch(/bug\s+report\s*(?:&amp;|&|and)\s*suggestions/i);
      expect(html).not.toMatch(/suggestion\s*box/i);
    });

    it("displays Bug Report and Suggestions on Suggestions page SSR without Suggestion Box", () => {
      setupBrowserStubs({ hash: "#/suggestions" });
      const html = renderStatic(<Suggestions />);
      expect(html).toMatch(/bug\s+report\s*(?:&amp;|&|and)\s*suggestions/i);
      expect(html).not.toMatch(/suggestion\s*box/i);
    });

    it("displays Bug Report and Suggestions in unlocked AdminPublisher SSR without Box/Suggestion Box", () => {
      setupBrowserStubs({
        initialStorage: { hutaotik_release_admin_token: "e2e-admin-token" },
      });
      const html = renderStatic(<AdminPublisher />);
      expect(html).toMatch(/bug\s+report\s*(?:&amp;|&|and)\s*suggestions/i);
      expect(html).not.toMatch(/suggestions?\s*box/i);
      expect(html).not.toMatch(/>Box</i);
    });

    it("renames CUSTOM_PUSH_ROUTE_LABELS['/suggestions'] in AdminPublisher source", () => {
      const adminSrc = readRepoFile("artifacts/hutaotik/src/pages/admin-publisher.tsx");
      expect(adminSrc).not.toMatch(/["']\/suggestions["']\s*:\s*["']Suggestions?\s*Box["']/i);
      expect(adminSrc).toMatch(/["']\/suggestions["']\s*:\s*["']Bug Report\s*(?:&|and)\s*Suggestions["']/i);
    });

    it("contains zero user-facing 'Suggestion Box' or 'Suggestions Box' strings across Layout, Suggestions, and AdminPublisher", () => {
      const files = [
        "artifacts/hutaotik/src/components/layout.tsx",
        "artifacts/hutaotik/src/pages/suggestions.tsx",
        "artifacts/hutaotik/src/pages/admin-publisher.tsx",
      ];

      for (const relPath of files) {
        const src = readRepoFile(relPath);
        expect(src).not.toMatch(/Suggestions?\s*Box/i);
      }
    });

    it("publishes app updates without requiring a manual Build / versionCode field", async () => {
      const srv = await startTestServer();
      try {
        const res = await srv.json<{
          release: { versionCode: number; versionName: string };
        }>("/api/admin/app-updates", {
          method: "POST",
          admin: true,
          bodyJson: {
            title: "Clean Version Release",
            changelog: "No build number needed when publishing",
            versionName: "1.2.38",
            downloadUrl: "https://example.com/hutaotik-1.2.38.apk",
            sendPush: false,
          },
        });
        expect(res.status).toBe(201);
        expect(res.data.release.versionName).toBe("1.2.38");
        expect(res.data.release.versionCode).toBeGreaterThanOrEqual(55);
      } finally {
        await srv.close();
      }
    });
  });
});
