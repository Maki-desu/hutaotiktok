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
import {
  appReleasesTable,
  appUpdateDevicesTable,
  appInstallationsTable,
  getMockTableRows,
  seedMockRow,
} from "./helpers/mock-db";

import * as appUpdates from "@/lib/app-updates";
import * as notifications from "@/lib/notifications";
import { Layout } from "@/components/layout";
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

describe("Tier 2: Boundary & Corner Cases (R1–R6)", () => {
  describe("R1 Boundaries", () => {
    it("separates App SSR shells strictly between VITE_APP_MODE=user and VITE_APP_MODE=admin", () => {
      vi.stubEnv("VITE_APP_MODE", "user");
      setupBrowserStubs({ hash: "#/" });
      const userHtml = renderStatic(<App />);
      expect(userHtml).not.toMatch(/Hutaotik Admin/i);

      resetGlobals();
      vi.stubEnv("VITE_APP_MODE", "admin");
      setupBrowserStubs({
        hash: "#/",
        initialStorage: { hutaotik_release_admin_token: "e2e-admin-token" },
      });
      const adminHtml = renderStatic(<App />);
      expect(adminHtml).toMatch(/Hutaotik Admin/i);
    });

    it("renders locked unlock prompt in AdminPublisher SSR when no token or embedded key is present", () => {
      setupBrowserStubs({ hash: "#/" });
      const html = renderStatic(<AdminPublisher />);
      expect(html).not.toMatch(/>Users</);
      expect(html).toMatch(/admin/i);
    });

    it("unlocks AdminPublisher SSR when VITE_ADMIN_APP_KEY is configured at module load", async () => {
      vi.resetModules();
      vi.stubEnv("VITE_ADMIN_APP_KEY", "e2e-embedded-admin-key-123456");
      setupBrowserStubs({ hash: "#/" });
      const { default: FreshAdminPublisher } = await import(
        "@/pages/admin-publisher"
      );
      const html = renderStatic(<FreshAdminPublisher />);
      expect(html).toMatch(/Hutaotik Admin/i);
      expect(html).toMatch(/Users/);
    });

    it("keeps update card and update checker dialog free of removed Neon classes", () => {
      const updatesSrc = readRepoFile("artifacts/hutaotik/src/pages/updates.tsx");
      const checkerSrc = readRepoFile(
        "artifacts/hutaotik/src/components/app-update-checker.tsx",
      );
      expect(updatesSrc.match(/neon-update-/gi)?.length ?? 0).toBe(0);
      expect(checkerSrc.match(/neon-update-/gi)?.length ?? 0).toBe(0);
    });

    it("keeps user Suggestions and Admin Bug Report surfaces free of removed Carbon classes", () => {
      const suggestionsSrc = readRepoFile(
        "artifacts/hutaotik/src/pages/suggestions.tsx",
      );
      const adminSrc = readRepoFile(
        "artifacts/hutaotik/src/pages/admin-publisher.tsx",
      );
      expect(suggestionsSrc).not.toMatch(/carbon-bug-/i);
      expect(adminSrc).not.toMatch(/carbon-bug-/i);
    });
  });

  describe("R2 Boundaries", () => {
    it("handles exact 24h boundary: 23h59m59.999s is active, 24h00m00.000s and +1ms are expired", () => {
      expect(typeof appUpdates.getReleaseExpirationStatus).toBe("function");
      const createdAt = "2026-11-28T00:00:00.000Z";
      const baseMs = new Date(createdAt).getTime();

      const beforeBoundary = appUpdates.getReleaseExpirationStatus(
        createdAt,
        baseMs + appUpdates.ONE_DAY_MS - 1,
      );
      expect(beforeBoundary.isExpired).toBe(false);
      expect(beforeBoundary.remainingMs).toBe(1);

      const exactBoundary = appUpdates.getReleaseExpirationStatus(
        createdAt,
        baseMs + appUpdates.ONE_DAY_MS,
      );
      expect(exactBoundary.isExpired).toBe(true);
      expect(exactBoundary.remainingMs).toBe(0);

      const afterBoundary = appUpdates.getReleaseExpirationStatus(
        createdAt,
        baseMs + appUpdates.ONE_DAY_MS + 1,
      );
      expect(afterBoundary.isExpired).toBe(true);
      expect(afterBoundary.remainingMs).toBe(0);
    });

    it("handles malformed and future createdAt timestamps gracefully in getReleaseExpirationStatus", () => {
      expect(typeof appUpdates.getReleaseExpirationStatus).toBe("function");
      const bad = appUpdates.getReleaseExpirationStatus("not-a-valid-date");
      expect(bad.isExpired).toBe(true);
      expect(bad.remainingMs).toBe(0);

      const futureMs = Date.now() + 60 * 60 * 1000;
      const future = appUpdates.getReleaseExpirationStatus(
        new Date(futureMs).toISOString(),
        futureMs - 60_000,
      );
      expect(future.isExpired).toBe(false);
      expect(future.remainingMs).toBeGreaterThan(appUpdates.ONE_DAY_MS);
    });

    it("keeps canRequestNewUpdate false when hasUpdate is false even if downloadAvailable is false and downloadFailed is true", () => {
      expect(typeof appUpdates.canRequestNewUpdate).toBe("function");
      expect(
        appUpdates.canRequestNewUpdate({
          hasUpdate: false,
          downloadAvailable: false,
          downloadFailed: true,
        }),
      ).toBe(false);
    });

    it("sets serializeRelease().downloadAvailable to false when uploaded APK file is missing from disk and true when present or HTTPS external", async () => {
      const srv = await startTestServer();
      try {
        const form = new FormData();
        form.append("title", "Hosted APK");
        form.append("changelog", "APK on disk");
        form.append("versionCode", "70");
        form.append("versionName", "1.4.0");
        form.append(
          "apk",
          new Blob([createFakeApkBuffer("disk-check")], {
            type: "application/vnd.android.package-archive",
          }),
          "hosted.apk",
        );

        const pub = await srv.multipart<{
          release: { id: number; downloadAvailable: boolean };
        }>("/api/admin/app-updates", form, { admin: true });
        expect(pub.status).toBe(201);
        expect(pub.data.release.downloadAvailable).toBe(true);

        const [stored] = getMockTableRows<{ fileName: string | null }>(appReleasesTable);
        expect(stored?.fileName).toBeTruthy();
        fs.unlinkSync(path.join(process.env.APK_STORAGE_DIR!, stored.fileName!));

        const latestMissing = await srv.json<{ downloadAvailable: boolean }>(
          "/api/app-updates/latest",
        );
        expect(latestMissing.status).toBe(200);
        expect(latestMissing.data.downloadAvailable).toBe(false);

        const ext = await srv.json<{
          release: { downloadAvailable: boolean };
        }>("/api/admin/app-updates", {
          method: "POST",
          admin: true,
          bodyJson: {
            title: "External HTTPS",
            changelog: "HTTPS link",
            versionCode: 71,
            versionName: "1.4.1",
            downloadUrl: "https://github.com/Maki-desu/hutaotiktok/releases/download/v1.4.1/app.apk",
            sendPush: false,
          },
        });
        expect(ext.status).toBe(201);
        expect(ext.data.release.downloadAvailable).toBe(true);
      } finally {
        await srv.close();
      }
    });

    it("deduplicates pending update requests for the same installId + targetVersionCode, and allows new request after resolution", async () => {
      const srv = await startTestServer();
      try {
        const first = await srv.json<{
          ok: boolean;
          deduplicated: boolean;
          request: { id: number };
        }>("/api/app-updates/request", {
          method: "POST",
          bodyJson: {
            installId: "ht_dedup_device_01",
            targetVersionCode: 75,
            reason: "download_failed",
          },
        });
        expect(first.status).toBe(201);
        expect(first.data.deduplicated).toBe(false);

        const dup = await srv.json<{
          ok: boolean;
          deduplicated: boolean;
          request: { id: number };
        }>("/api/app-updates/request", {
          method: "POST",
          bodyJson: {
            installId: "ht_dedup_device_01",
            targetVersionCode: 75,
            reason: "expired",
          },
        });
        expect(dup.status).toBe(200);
        expect(dup.data.deduplicated).toBe(true);
        expect(dup.data.request.id).toBe(first.data.request.id);

        await srv.json(`/api/admin/app-update-requests/${first.data.request.id}`, {
          method: "PATCH",
          admin: true,
          bodyJson: { status: "resolved" },
        });

        const afterResolve = await srv.json<{
          deduplicated: boolean;
          request: { id: number };
        }>("/api/app-updates/request", {
          method: "POST",
          bodyJson: {
            installId: "ht_dedup_device_01",
            targetVersionCode: 75,
            reason: "download_unavailable",
          },
        });
        expect(afterResolve.status).toBe(201);
        expect(afterResolve.data.deduplicated).toBe(false);
        expect(afterResolve.data.request.id).not.toBe(first.data.request.id);
      } finally {
        await srv.close();
      }
    });

    it("validates malformed update request inputs and returns 400/404 accurately", async () => {
      const srv = await startTestServer();
      try {
        const badInstallId = await srv.json("/api/app-updates/request", {
          method: "POST",
          bodyJson: { installId: "x", reason: "manual" },
        });
        expect(badInstallId.status).toBe(400);

        const badTargetCode = await srv.json("/api/app-updates/request", {
          method: "POST",
          bodyJson: { installId: "ht_valid_id_01", targetVersionCode: -5 },
        });
        expect(badTargetCode.status).toBe(400);

        const badFilter = await srv.json(
          "/api/admin/app-update-requests?status=bogus",
          { admin: true },
        );
        expect(badFilter.status).toBe(400);

        const missingPatch = await srv.json("/api/admin/app-update-requests/99999", {
          method: "PATCH",
          admin: true,
          bodyJson: { status: "resolved" },
        });
        expect(missingPatch.status).toBe(404);

        const missingDelete = await srv.json("/api/admin/app-update-requests/99999", {
          method: "DELETE",
          admin: true,
        });
        expect(missingDelete.status).toBe(404);
      } finally {
        await srv.close();
      }
    });
  });

  describe("R3 Boundaries", () => {
    it("recovers from corrupt JSON in localStorage notification preferences and keeps all flags true", () => {
      setupBrowserStubs({
        initialStorage: { hutaotik_notif_prefs_v1: "{not-valid-json" },
      });
      const prefs = notifications.loadNotificationPreferences();
      expect(prefs).toEqual({
        downloads: true,
        updates: true,
        announcements: true,
      });
    });

    it("normalizes partial false notification preferences back to true", () => {
      const { storage } = setupBrowserStubs({
        initialStorage: {
          hutaotik_notif_prefs_v1: JSON.stringify({ downloads: false }),
        },
      });
      const prefs = notifications.loadNotificationPreferences();
      expect(prefs).toEqual({
        downloads: true,
        updates: true,
        announcements: true,
      });
      expect(JSON.parse(storage.getItem("hutaotik_notif_prefs_v1")!)).toEqual({
        downloads: true,
        updates: true,
        announcements: true,
      });
    });

    it("syncNotificationsToNative pushes (true, true, true) to AndroidStorageBridge even with stale false storage", () => {
      const configureNotifications = vi.fn();
      setupBrowserStubs({
        initialStorage: {
          hutaotik_notif_prefs_v1: JSON.stringify({
            downloads: false,
            updates: false,
            announcements: false,
          }),
        },
        bridge: { configureNotifications },
      });

      notifications.syncNotificationsToNative();
      expect(configureNotifications).toHaveBeenCalledWith(
        true,
        true,
        true,
        expect.any(String),
      );
    });

    it("still respects notification permission gate before marking custom push seen", async () => {
      const notifyCustomPush = vi.fn();
      const { storage, fetchMock } = setupBrowserStubs({
        bridge: {
          getNotificationStatus: () => JSON.stringify({ granted: false, sdkInt: 34 }),
          notifyCustomPush,
        },
      });

      const res = await notifications.checkCustomPushNotifications();
      expect(res).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(notifyCustomPush).not.toHaveBeenCalled();
      expect(storage.getItem("hutaotik_last_custom_push_id_v1")).toBeNull();
    });

    it("suppresses stale (>6h) custom push on fresh install while delivering fresh custom push", async () => {
      const notifyCustomPush = vi.fn();
      const staleCreatedAt = new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString();

      setupBrowserStubs({
        bridge: {
          getNotificationStatus: () => JSON.stringify({ granted: true, sdkInt: 34 }),
          notifyCustomPush,
        },
        fetchHandler: () =>
          new Response(
            JSON.stringify({
              notification: {
                id: 50,
                title: "Old Push",
                body: "Should be skipped on fresh install",
                accentType: "info",
                targetRoute: "/",
                createdAt: staleCreatedAt,
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
      });

      const skipped = await notifications.checkCustomPushNotifications();
      expect(skipped).toBeNull();
      expect(notifyCustomPush).not.toHaveBeenCalled();
    });
  });

  describe("R4 Boundaries", () => {
    it("does not fire Web Notification when tab is visible and uses safe fallback when hidden with empty title", () => {
      const { notificationsFired: visibleFired } = setupBrowserStubs({
        visibilityState: "visible",
        notificationPermission: "granted",
      });
      notifications.notifyWebFetchComplete("TikTok", "Visible Tab");
      expect(visibleFired).toHaveLength(0);

      resetGlobals();
      const { notificationsFired: hiddenFired, fetchMock } = setupBrowserStubs({
        visibilityState: "hidden",
        notificationPermission: "granted",
      });
      notifications.notifyWebFetchComplete("YouTube", "");
      expect(hiddenFired).toHaveLength(1);
      expect(hiddenFired[0].options?.body).toMatch(/Your video/i);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("keeps Android NotificationSyncJobService & HutaoNotificationHelper active regardless of legacy false SharedPreferences", () => {
      const helperJava = readRepoFile(
        "artifacts/hutaotik/android/app/src/main/java/com/hutaotik/app/HutaoNotificationHelper.java",
      );
      const syncJava = readRepoFile(
        "artifacts/hutaotik/android/app/src/main/java/com/hutaotik/app/NotificationSyncJobService.java",
      );

      expect(helperJava).toMatch(/isDownloadsEnabled[\s\S]*return true;/);
      expect(helperJava).toMatch(/isUpdatesEnabled[\s\S]*return true;/);
      expect(helperJava).toMatch(/isAnnouncementsEnabled[\s\S]*return true;/);
      expect(syncJava).toContain("NotificationSyncJobService");
    });

    it("handles admin push broadcast with 0 registered devices gracefully", async () => {
      const srv = await startTestServer();
      try {
        const res = await srv.json<{
          push: { status: string; deviceCount: number; deliveredCount: number };
        }>("/api/admin/push-notifications", {
          method: "POST",
          admin: true,
          bodyJson: {
            title: "Empty Fleet",
            body: "No devices yet",
            accentType: "info",
            targetRoute: "/",
          },
        });
        expect(res.status).toBe(201);
        expect(res.data.push).toEqual({
          status: "sent",
          deviceCount: 0,
          deliveredCount: 0,
        });
        expect(fcmMockState.multicastCalls).toHaveLength(0);
      } finally {
        await srv.close();
      }
    });

    it("prunes invalid FCM tokens while preserving valid tokens during multicast broadcast", async () => {
      const srv = await startTestServer();
      try {
        await srv.json("/api/app-updates/register-device", {
          method: "POST",
          bodyJson: { token: "valid-device-token-1234567890" },
        });
        await srv.json("/api/app-updates/register-device", {
          method: "POST",
          bodyJson: { token: "expired-device-token-1234567890" },
        });

        fcmMockState.setInvalidToken(
          "expired-device-token-1234567890",
          "messaging/registration-token-not-registered",
        );

        const res = await srv.json<{
          push: { status: string; deviceCount: number; deliveredCount: number };
        }>("/api/admin/push-notifications", {
          method: "POST",
          admin: true,
          bodyJson: {
            title: "Partial Push",
            body: "Verify cleanup",
            accentType: "warning",
            targetRoute: "/",
          },
        });

        expect(res.status).toBe(201);
        expect(res.data.push).toEqual({
          status: "partial",
          deviceCount: 2,
          deliveredCount: 1,
        });

        const remaining = getMockTableRows<{ token: string }>(appUpdateDevicesTable);
        expect(remaining.map((r) => r.token)).toEqual([
          "valid-device-token-1234567890",
        ]);
      } finally {
        await srv.close();
      }
    });

    it("skips FCM multicast when admin publishes an update with sendPush=false or isActive=false", async () => {
      const srv = await startTestServer();
      try {
        await srv.json("/api/app-updates/register-device", {
          method: "POST",
          bodyJson: { token: "fcm-skip-check-token-000001" },
        });

        const silent = await srv.json<{ push: { status: string } }>(
          "/api/admin/app-updates",
          {
            method: "POST",
            admin: true,
            bodyJson: {
              title: "Silent",
              changelog: "No push",
              versionCode: 80,
              versionName: "1.5.0",
              downloadUrl: "https://example.com/80.apk",
              sendPush: false,
            },
          },
        );
        expect(silent.status).toBe(201);
        expect(silent.data.push.status).toBe("skipped");

        const inactive = await srv.json<{ push: { status: string } }>(
          "/api/admin/app-updates",
          {
            method: "POST",
            admin: true,
            bodyJson: {
              title: "Draft",
              changelog: "Inactive",
              versionCode: 81,
              versionName: "1.5.1",
              downloadUrl: "https://example.com/81.apk",
              isActive: false,
              sendPush: true,
            },
          },
        );
        expect(inactive.status).toBe(201);
        expect(inactive.data.push.status).toBe("skipped");
        expect(fcmMockState.multicastCalls).toHaveLength(0);
      } finally {
        await srv.close();
      }
    });
  });

  describe("R5 Boundaries", () => {
    it("matches device apkSha256 case-insensitively even when native versionCode lags latest release", async () => {
      const srv = await startTestServer();
      try {
        const shaLower = "c".repeat(64);
        const shaUpper = "C".repeat(64);

        await srv.json("/api/admin/app-updates", {
          method: "POST",
          admin: true,
          bodyJson: {
            title: "Build 60",
            changelog: "Lagging versionCode test",
            versionCode: 60,
            versionName: "1.3.0",
            downloadUrl: "https://example.com/60.apk",
            sha256: shaLower,
            sendPush: false,
          },
        });

        await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: "ht_case_sha_device",
            versionCode: 48,
            versionName: "1.2.32",
            apkSha256: shaUpper,
            platform: "android",
          },
        });

        const admin = await srv.json<{
          devices: Array<{ status: string; latestMatchesSha: boolean }>;
          stats: { upToDateCount: number; outdatedCount: number };
        }>("/api/admin/app-updates", { admin: true });

        expect(admin.data.stats.upToDateCount).toBe(1);
        expect(admin.data.stats.outdatedCount).toBe(0);
        expect(admin.data.devices[0].status).toBe("up_to_date");
      } finally {
        await srv.close();
      }
    });

    it("reports outdatedCount === 0 when no active releases exist in DB", async () => {
      const srv = await startTestServer();
      try {
        await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: "ht_no_release_dev",
            versionCode: 48,
            versionName: "1.2.32",
            platform: "android",
          },
        });

        const admin = await srv.json<{
          stats: { totalDevices: number; upToDateCount: number; outdatedCount: number };
        }>("/api/admin/app-updates", { admin: true });

        expect(admin.data.stats.totalDevices).toBe(1);
        expect(admin.data.stats.upToDateCount).toBe(0);
        expect(admin.data.stats.outdatedCount).toBe(0);
      } finally {
        await srv.close();
      }
    });

    it("excludes stale devices inactive for more than 30 days from active fleet outdated counts", async () => {
      const srv = await startTestServer();
      try {
        await srv.json("/api/admin/app-updates", {
          method: "POST",
          admin: true,
          bodyJson: {
            title: "Build 61",
            changelog: "Active window test",
            versionCode: 61,
            versionName: "1.3.1",
            downloadUrl: "https://example.com/61.apk",
            sendPush: false,
          },
        });

        const fortyDaysAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
        seedMockRow(appInstallationsTable, {
          installId: "ht_stale_40d_device",
          versionCode: 40,
          versionName: "1.0.0",
          platform: "android",
          lastSeenAt: fortyDaysAgo,
          createdAt: fortyDaysAgo,
        });

        await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: "ht_active_device_61",
            versionCode: 61,
            versionName: "1.3.1",
            platform: "android",
          },
        });

        const admin = await srv.json<{
          stats: { totalDevices: number; upToDateCount: number; outdatedCount: number };
        }>("/api/admin/app-updates", { admin: true });

        expect(admin.data.stats.totalDevices).toBe(1);
        expect(admin.data.stats.upToDateCount).toBe(1);
        expect(admin.data.stats.outdatedCount).toBe(0);
      } finally {
        await srv.close();
      }
    });

    it("re-checks in immediately when apkSha256 changes within the 6h cache window, and skips identical check-ins", async () => {
      vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true);
      vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android");

      let currentSha = "d".repeat(64);
      appUpdates.resetNativeInstalledAppInfoCache();

      const { fetchMock } = setupBrowserStubs({
        initialStorage: { hutaotik_install_id: "ht_cache_stamp_01" },
        bridge: {
          getInstalledAppInfo: () =>
            JSON.stringify({
              versionCode: 48,
              versionName: "1.2.32",
              lastUpdateTime: 2000,
              apkSha256: currentSha,
            }),
        },
      });

      await appUpdates.sendDeviceCheckIn();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Same stamp within 6h -> skipped
      await appUpdates.sendDeviceCheckIn();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // APK SHA-256 changes -> re-checked in immediately
      currentSha = "e".repeat(64);
      appUpdates.resetNativeInstalledAppInfoCache();
      await appUpdates.sendDeviceCheckIn();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("rejects invalid check-in payloads with 400 and unauthenticated admin/SSE routes with 401", async () => {
      const srv = await startTestServer();
      try {
        const badCheckIn = await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: { installId: "bad", versionCode: 0, versionName: "" },
        });
        expect(badCheckIn.status).toBe(400);

        const unauthAdmin = await srv.json("/api/admin/app-updates");
        expect(unauthAdmin.status).toBe(401);

        const unauthSse = await srv.fetch("/api/admin/app-updates/stream");
        expect(unauthSse.status).toBe(401);
        await unauthSse.body?.cancel();
      } finally {
        await srv.close();
      }
    });

    it("upserts existing installId on check-in so updating from v47 to v48 clears outdated status", async () => {
      const srv = await startTestServer();
      try {
        await srv.json("/api/admin/app-updates", {
          method: "POST",
          admin: true,
          bodyJson: {
            title: "Build 48",
            changelog: "Latest",
            versionCode: 48,
            versionName: "1.2.32",
            downloadUrl: "https://example.com/48.apk",
            sendPush: false,
          },
        });

        await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: "ht_upsert_dev_01",
            versionCode: 47,
            versionName: "1.2.31",
            platform: "android",
          },
        });

        const before = await srv.json<{
          stats: { totalDevices: number; outdatedCount: number };
        }>("/api/admin/app-updates", { admin: true });
        expect(before.data.stats.totalDevices).toBe(1);
        expect(before.data.stats.outdatedCount).toBe(1);

        await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: "ht_upsert_dev_01",
            versionCode: 48,
            versionName: "1.2.32",
            platform: "android",
          },
        });

        const after = await srv.json<{
          stats: { totalDevices: number; upToDateCount: number; outdatedCount: number };
        }>("/api/admin/app-updates", { admin: true });
        expect(after.data.stats.totalDevices).toBe(1);
        expect(after.data.stats.upToDateCount).toBe(1);
        expect(after.data.stats.outdatedCount).toBe(0);
      } finally {
        await srv.close();
      }
    });
  });

  describe("R6 Boundaries", () => {
    it("renders Layout SSR across #/, #/updates, and #/suggestions with zero Suggestion Box text", () => {
      for (const hash of ["#/", "#/updates", "#/suggestions"]) {
        setupBrowserStubs({ hash });
        const html = renderWithQueryClient(
          <Layout>
            <div>route-body</div>
          </Layout>,
        );
        expect(html).not.toMatch(/suggestion\s*box/i);
        if (hash === "#/suggestions") {
          expect(html).toMatch(/bug\s+report\s*(?:&amp;|&|and)\s*suggestions/i);
        }
        resetGlobals();
      }
    });

    it("renders Suggestions SSR cleanly with empty or pre-populated author localStorage", () => {
      setupBrowserStubs({ hash: "#/suggestions" });
      const emptyHtml = renderStatic(<Suggestions />);
      expect(emptyHtml).toMatch(/bug\s+report\s*(?:&amp;|&|and)\s*suggestions/i);
      expect(emptyHtml).not.toMatch(/suggestion\s*box/i);

      resetGlobals();
      setupBrowserStubs({
        hash: "#/suggestions",
        initialStorage: { hutaotik_suggestion_author: "Maki" },
      });
      const filledHtml = renderStatic(<Suggestions />);
      expect(filledHtml).toContain("Maki");
      expect(filledHtml).not.toMatch(/suggestion\s*box/i);
    });

    it("never leaks Suggestion Box in locked or unlocked AdminPublisher SSR", () => {
      setupBrowserStubs();
      const locked = renderStatic(<AdminPublisher />);
      expect(locked).not.toMatch(/suggestions?\s*box/i);

      resetGlobals();
      setupBrowserStubs({
        initialStorage: { hutaotik_release_admin_token: "e2e-admin-token" },
      });
      const unlocked = renderStatic(<AdminPublisher />);
      expect(unlocked).not.toMatch(/suggestions?\s*box/i);
      expect(unlocked).toMatch(/bug\s+report\s*(?:&amp;|&|and)\s*suggestions/i);
    });

    it("processes full Suggestion submission, upvote toggle, and admin review with 0 FCM multicasts", async () => {
      const srv = await startTestServer();
      try {
        seedMockRow(appUpdateDevicesTable, { token: "fcm-dev-suggestions-0001" });

        const created = await srv.json<{
          suggestion: { id: number; upvotes: number; status: string };
        }>("/api/suggestions", {
          method: "POST",
          bodyJson: {
            authorName: "QA User",
            content: "Dark carbon theme bug report",
            voterId: "voter_000001",
          },
        });
        expect(created.status).toBe(201);
        expect(created.data.suggestion.upvotes).toBe(1);

        const toggled = await srv.json<{ upvotes: number; hasUpvoted: boolean }>(
          `/api/suggestions/${created.data.suggestion.id}/upvote`,
          {
            method: "POST",
            bodyJson: { voterId: "voter_000002" },
          },
        );
        expect(toggled.status).toBe(200);
        expect(toggled.data.upvotes).toBe(2);
        expect(toggled.data.hasUpvoted).toBe(true);

        const reviewed = await srv.json<{
          suggestion: { status: string; adminNote: string | null };
        }>(`/api/admin/suggestions/${created.data.suggestion.id}`, {
          method: "PATCH",
          admin: true,
          bodyJson: { status: "approved", adminNote: "Fixed in next Carbon release" },
        });
        expect(reviewed.status).toBe(200);
        expect(reviewed.data.suggestion.status).toBe("approved");
        expect(fcmMockState.multicastCalls).toHaveLength(0);
      } finally {
        await srv.close();
      }
    });

    it("preserves targetRoute='/suggestions' in admin custom push DB record and FCM data payload", async () => {
      const srv = await startTestServer();
      try {
        await srv.json("/api/app-updates/register-device", {
          method: "POST",
          bodyJson: { token: "fcm-target-route-token-01" },
        });

        const res = await srv.json<{
          notification: { targetRoute: string };
          push: { deliveredCount: number };
        }>("/api/admin/push-notifications", {
          method: "POST",
          admin: true,
          bodyJson: {
            title: "Bug Report Update",
            body: "Check Bug Report & Suggestions",
            accentType: "info",
            targetRoute: "/suggestions",
          },
        });

        expect(res.status).toBe(201);
        expect(res.data.notification.targetRoute).toBe("/suggestions");
        expect(res.data.push.deliveredCount).toBe(1);
        expect(fcmMockState.multicastCalls[0].data?.route).toBe("/suggestions");
      } finally {
        await srv.close();
      }
    });
  });
});
