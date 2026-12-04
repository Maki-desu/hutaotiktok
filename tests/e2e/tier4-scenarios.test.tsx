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
import { appReleasesTable, getMockTableRows } from "./helpers/mock-db";

import * as appUpdates from "@/lib/app-updates";
import * as notifications from "@/lib/notifications";
import { Layout } from "@/components/layout";
import Settings from "@/pages/settings";
import Suggestions from "@/pages/suggestions";
import AdminPublisher from "@/pages/admin-publisher";

afterEach(() => {
  resetGlobals();
  vi.restoreAllMocks();
});

describe("Tier 4: Realistic End-to-End Application Scenarios", () => {
  it("Scenario 1 (R1, R2, R5): Release expires after 24h & APK disappears -> user requests new update -> Admin sees SSE update_request, republishes, and resolves", async () => {
    const srv = await startTestServer();
    try {
      const sse = await srv.openSse("/api/admin/app-updates/stream", { admin: true });
      await sse.readNextEvent();

      const form = new FormData();
      form.append("title", "Neon Launch 100");
      form.append("changelog", "Initial Neon release");
      form.append("versionCode", "100");
      form.append("versionName", "2.0.0");
      form.append(
        "apk",
        new Blob([createFakeApkBuffer("scenario1-v100")], {
          type: "application/vnd.android.package-archive",
        }),
        "hutaotik-100.apk",
      );

      const pub = await srv.multipart<{
        release: { id: number; versionCode: number; versionName: string; createdAt: string };
      }>("/api/admin/app-updates", form, { admin: true });
      expect(pub.status).toBe(201);
      await sse.waitForEvent((e) => (e.data as { type?: string })?.type === "release_changed");

      // Simulate ephemeral disk loss > 24 hours later
      const [stored] = getMockTableRows<{ fileName: string | null }>(appReleasesTable);
      fs.unlinkSync(path.join(process.env.APK_STORAGE_DIR!, stored.fileName!));

      const latest = await srv.json<{
        id: number;
        versionCode: number;
        versionName: string;
        createdAt: string;
        downloadAvailable: boolean;
      }>("/api/app-updates/latest");
      expect(latest.data.downloadAvailable).toBe(false);

      const expStatus = appUpdates.getReleaseExpirationStatus(
        latest.data.createdAt,
        new Date(latest.data.createdAt).getTime() + appUpdates.ONE_DAY_MS + 60_000,
      );
      expect(expStatus.isExpired).toBe(true);
      expect(
        appUpdates.canRequestNewUpdate({
          hasUpdate: true,
          downloadAvailable: latest.data.downloadAvailable,
          downloadFailed: false,
        }),
      ).toBe(true);

      setupBrowserStubs({
        origin: srv.baseUrl,
        initialStorage: { hutaotik_install_id: "ht_scen1_user_01" },
        fetchHandler: (input, init, nativeFetch) => {
          const url = typeof input === "string" ? input : input.toString();
          return nativeFetch(
            url.startsWith("http") ? url : `${srv.baseUrl}${url}`,
            init,
          );
        },
      });

      const reqResult = await appUpdates.requestNewUpdate({
        release: latest.data,
        reason: "expired",
        errorMessage: "24h window elapsed and APK unavailable",
      });
      expect(reqResult.ok).toBe(true);

      const sseReq = await sse.waitForEvent(
        (e) => (e.data as { type?: string })?.type === "update_request",
      );
      expect((sseReq.data as { type: string }).type).toBe("update_request");

      const adminReqs = await srv.json<{
        requests: Array<{ id: number; installId: string; status: string }>;
        pendingCount: number;
      }>("/api/admin/app-update-requests?status=pending", { admin: true });
      expect(adminReqs.data.pendingCount).toBe(1);
      expect(adminReqs.data.requests[0].installId).toBe("ht_scen1_user_01");

      // Admin publishes replacement release and resolves the pending request
      await srv.json("/api/admin/app-updates", {
        method: "POST",
        admin: true,
        bodyJson: {
          title: "Neon Re-upload 101",
          changelog: "Fresh permanent HTTPS link",
          versionCode: 101,
          versionName: "2.0.1",
          downloadUrl: "https://github.com/Maki-desu/hutaotiktok/releases/download/v2.0.1/app.apk",
          sendPush: false,
        },
      });

      await srv.json(`/api/admin/app-update-requests/${adminReqs.data.requests[0].id}`, {
        method: "PATCH",
        admin: true,
        bodyJson: { status: "resolved" },
      });

      await sse.waitForEvent(
        (e) => (e.data as { type?: string })?.type === "update_request_updated",
      );

      const afterAdmin = await srv.json<{
        stats: { updateRequestsPending: number };
      }>("/api/admin/app-updates", { admin: true });
      expect(afterAdmin.data.stats.updateRequestsPending).toBe(0);
      await sse.close();
    } finally {
      await srv.close();
    }
  });

  it("Scenario 2 (R5): Mixed fleet with lagging versionCode APK (SHA-256 matched) & web visitors updates to 0 outdated", async () => {
    const srv = await startTestServer();
    try {
      const latestSha = "9".repeat(64);
      await srv.json("/api/admin/app-updates", {
        method: "POST",
        admin: true,
        bodyJson: {
          title: "Build 102",
          changelog: "Fleet accuracy build",
          versionCode: 102,
          versionName: "2.0.2",
          downloadUrl: "https://example.com/102.apk",
          sha256: latestSha,
          sendPush: false,
        },
      });

      // 3 web visitors must never count toward APK fleet
      for (const webId of ["ht_web_1", "ht_web_2", "ht_web_3"]) {
        await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: webId,
            versionCode: 48,
            versionName: "1.2.32",
            platform: "web",
          },
        });
      }

      // 2 outdated Android devices + 1 lagging-versionCode APK whose SHA-256 matches Build 102
      await srv.json("/api/app-updates/check-in", {
        method: "POST",
        bodyJson: {
          installId: "ht_fleet_dev_a",
          versionCode: 100,
          versionName: "2.0.0",
          platform: "android",
        },
      });
      await srv.json("/api/app-updates/check-in", {
        method: "POST",
        bodyJson: {
          installId: "ht_fleet_dev_b",
          versionCode: 101,
          versionName: "2.0.1",
          platform: "android",
        },
      });
      await srv.json("/api/app-updates/check-in", {
        method: "POST",
        bodyJson: {
          installId: "ht_fleet_dev_lag_sha",
          versionCode: 48,
          versionName: "1.2.32",
          apkSha256: latestSha,
          platform: "android",
        },
      });

      const midSnapshot = await srv.json<{
        stats: { totalDevices: number; upToDateCount: number; outdatedCount: number };
      }>("/api/admin/app-updates", { admin: true });
      expect(midSnapshot.data.stats.totalDevices).toBe(3);
      expect(midSnapshot.data.stats.upToDateCount).toBe(1);
      expect(midSnapshot.data.stats.outdatedCount).toBe(2);

      // Remaining 2 devices upgrade
      const sse = await srv.openSse("/api/admin/app-updates/stream", { admin: true });
      await sse.readNextEvent();

      await srv.json("/api/app-updates/check-in", {
        method: "POST",
        bodyJson: {
          installId: "ht_fleet_dev_a",
          versionCode: 102,
          versionName: "2.0.2",
          platform: "android",
        },
      });
      await sse.waitForEvent((e) => (e.data as { type?: string })?.type === "device_checkin");

      await srv.json("/api/app-updates/check-in", {
        method: "POST",
        bodyJson: {
          installId: "ht_fleet_dev_b",
          versionCode: 102,
          versionName: "2.0.2",
          platform: "android",
        },
      });
      await sse.waitForEvent((e) => (e.data as { type?: string })?.type === "device_checkin");

      const finalSnapshot = await srv.json<{
        devices: Array<{ status: string }>;
        stats: { totalDevices: number; upToDateCount: number; outdatedCount: number };
      }>("/api/admin/app-updates", { admin: true });

      expect(finalSnapshot.data.stats.totalDevices).toBe(3);
      expect(finalSnapshot.data.stats.upToDateCount).toBe(3);
      expect(finalSnapshot.data.stats.outdatedCount).toBe(0);
      expect(finalSnapshot.data.devices.every((d) => d.status === "up_to_date")).toBe(
        true,
      );
      await sse.close();
    } finally {
      await srv.close();
    }
  });

  it("Scenario 3 (R3, R4): Upgrading user with legacy false prefs has no Settings Push menu, runs local-only downloads, and receives Admin custom push", async () => {
    const srv = await startTestServer();
    try {
      const legacyPrefs = JSON.stringify({
        downloads: false,
        updates: false,
        announcements: false,
      });

      setupBrowserStubs({
        initialStorage: { hutaotik_notif_prefs_v1: legacyPrefs },
      });
      const settingsHtml = renderStatic(<Settings />);
      expect(settingsHtml).not.toMatch(/Push Notifications/i);
      resetGlobals();

      // Local downloads & fetches across TikTok, YouTube, Instagram, TaoTools
      const startLive = vi.fn();
      const finishLive = vi.fn();
      const notifyCustomPush = vi.fn();

      const { fetchMock } = setupBrowserStubs({
        origin: srv.baseUrl,
        initialStorage: { hutaotik_notif_prefs_v1: legacyPrefs },
        bridge: {
          getNotificationStatus: () => JSON.stringify({ granted: true, sdkInt: 34 }),
          startLiveDownloadNotification: startLive,
          finishLiveDownloadNotification: finishLive,
          notifyCustomPush,
        },
      });

      notifications.startLiveDownloadNotif("tk-1", "TikTok Video", "HutaoTik");
      notifications.startLiveDownloadNotif("yt-1", "YouTube Video", "HutaoTik");
      notifications.finishLiveDownloadNotif("tk-1", true, "tk.mp4", "HutaoTik");
      notifications.finishLiveDownloadNotif("yt-1", true, "yt.mp4", "HutaoTik");

      expect(startLive).toHaveBeenCalledTimes(2);
      expect(finishLive).toHaveBeenCalledTimes(2);
      expect(fetchMock).not.toHaveBeenCalled();
      resetGlobals();

      // Admin sends custom push while user has legacy false prefs
      await srv.json("/api/app-updates/register-device", {
        method: "POST",
        bodyJson: { token: "fcm-scen3-upgraded-user-01" },
      });
      await srv.json("/api/admin/push-notifications", {
        method: "POST",
        admin: true,
        bodyJson: {
          title: "Important Admin Alert",
          body: "Delivered regardless of legacy prefs",
          accentType: "info",
          targetRoute: "/updates",
        },
      });
      expect(fcmMockState.multicastCalls).toHaveLength(1);

      // User foreground/background poll receives Admin push
      resetGlobals();
      setupBrowserStubs({
        origin: srv.baseUrl,
        initialStorage: { hutaotik_notif_prefs_v1: legacyPrefs },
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

      const received = await notifications.checkCustomPushNotifications();
      expect(received?.title).toBe("Important Admin Alert");
      expect(notifyCustomPush).toHaveBeenCalledWith(
        received!.id,
        "Important Admin Alert",
        "Delivered regardless of legacy prefs",
        "info",
        "/updates",
      );
    } finally {
      await srv.close();
    }
  });

  it("Scenario 4 (R4): Concurrent multi-platform user activity causes 0 cross-user leakage while Admin broadcasts reach 100% of registered devices", async () => {
    const srv = await startTestServer();
    try {
      const tokens = [
        "fcm-scen4-device-token-001",
        "fcm-scen4-device-token-002",
        "fcm-scen4-device-token-003",
      ];
      for (const token of tokens) {
        await srv.json("/api/app-updates/register-device", {
          method: "POST",
          bodyJson: { token },
        });
      }

      const { notificationsFired, fetchMock } = setupBrowserStubs({
        visibilityState: "hidden",
        notificationPermission: "granted",
      });
      for (const platform of [
        "TikTok",
        "YouTube",
        "Facebook",
        "X",
        "Instagram",
        "Pinterest",
      ]) {
        notifications.notifyWebFetchComplete(platform, `${platform} item`);
      }
      expect(notificationsFired).toHaveLength(6);
      expect(fetchMock).not.toHaveBeenCalled();
      resetGlobals();

      // Concurrent backend user route traffic
      await Promise.all([
        srv.json("/api/tiktok/fetch", { method: "POST", bodyJson: { url: "" } }),
        srv.json("/api/youtube/info?url=bad"),
        srv.json("/api/facebook/info"),
        srv.json("/api/twitter/info?url=bad"),
        srv.json("/api/instagram/info?url=bad"),
        srv.json("/api/pinterest/info?url=bad"),
        srv.json("/api/suggestions", {
          method: "POST",
          bodyJson: { authorName: "A", content: "TaoTools compressor check" },
        }),
      ]);
      expect(fcmMockState.multicastCalls).toHaveLength(0);

      // Admin publishes announcement and release notification -> all 3 devices receive both
      const ann = await srv.json<{ push: { deviceCount: number; deliveredCount: number } }>(
        "/api/admin/announcements",
        {
          method: "POST",
          admin: true,
          bodyJson: {
            content: "Global broadcast announcement",
            colorType: "update",
            isPermanent: true,
          },
        },
      );
      expect(ann.data.push.deviceCount).toBe(3);
      expect(ann.data.push.deliveredCount).toBe(3);

      const rel = await srv.json<{ push: { deviceCount: number; deliveredCount: number } }>(
        "/api/admin/app-updates",
        {
          method: "POST",
          admin: true,
          bodyJson: {
            title: "Build 105",
            changelog: "Broadcast release",
            versionCode: 105,
            versionName: "2.0.5",
            downloadUrl: "https://example.com/105.apk",
            sendPush: true,
          },
        },
      );
      expect(rel.data.push.deviceCount).toBe(3);
      expect(rel.data.push.deliveredCount).toBe(3);
      expect(fcmMockState.multicastCalls).toHaveLength(2);
      expect(fcmMockState.multicastCalls[0].tokens.sort()).toEqual([...tokens].sort());
      expect(fcmMockState.multicastCalls[1].tokens.sort()).toEqual([...tokens].sort());
    } finally {
      await srv.close();
    }
  });

  it("Scenario 5 (R1, R4, R6): Bug Report & Suggestions full user-to-admin workflow + targeted /suggestions push", async () => {
    const srv = await startTestServer();
    try {
      await srv.json("/api/app-updates/register-device", {
        method: "POST",
        bodyJson: { token: "fcm-scen5-device-token-001" },
      });

      setupBrowserStubs({ hash: "#/suggestions" });
      const layoutHtml = renderWithQueryClient(
        <Layout>
          <Suggestions />
        </Layout>,
      );
      expect(layoutHtml).toMatch(/bug\s+report\s*(?:&amp;|&|and)\s*suggestions/i);
      expect(layoutHtml).not.toMatch(/suggestion\s*box/i);
      resetGlobals();

      setupBrowserStubs({
        initialStorage: { hutaotik_release_admin_token: "e2e-admin-token" },
      });
      const adminHtml = renderStatic(<AdminPublisher />);
      expect(adminHtml).toMatch(/bug\s+report\s*(?:&amp;|&|and)\s*suggestions/i);
      expect(adminHtml).not.toMatch(/suggestions?\s*box/i);
      resetGlobals();

      const bug = await srv.json<{ suggestion: { id: number } }>("/api/suggestions", {
        method: "POST",
        bodyJson: {
          authorName: "Reporter",
          content: "Carbon bug report: audio sync issue",
          voterId: "ht_scen5_voter_01",
        },
      });
      expect(bug.status).toBe(201);
      expect(fcmMockState.multicastCalls).toHaveLength(0);

      const adminReview = await srv.json<{ suggestion: { status: string } }>(
        `/api/admin/suggestions/${bug.data.suggestion.id}`,
        {
          method: "PATCH",
          admin: true,
          bodyJson: { status: "approved", adminNote: "Fixed in next build" },
        },
      );
      expect(adminReview.data.suggestion.status).toBe("approved");

      const push = await srv.json<{ push: { deliveredCount: number } }>(
        "/api/admin/push-notifications",
        {
          method: "POST",
          admin: true,
          bodyJson: {
            title: "Bug Fix Landed",
            body: "See Bug Report & Suggestions for details",
            accentType: "info",
            targetRoute: "/suggestions",
          },
        },
      );
      expect(push.data.push.deliveredCount).toBe(1);
      expect(fcmMockState.multicastCalls).toHaveLength(1);
      expect(fcmMockState.multicastCalls[0].data?.route).toBe("/suggestions");
    } finally {
      await srv.close();
    }
  });

  it("Scenario 6 (R5): Real-time fleet transition 3 -> 2 -> 1 -> 0 outdated via native check-ins and SSE stream", async () => {
    const srv = await startTestServer();
    try {
      await srv.json("/api/admin/app-updates", {
        method: "POST",
        admin: true,
        bodyJson: {
          title: "Build 110",
          changelog: "Sequential update check",
          versionCode: 110,
          versionName: "2.1.0",
          downloadUrl: "https://example.com/110.apk",
          sendPush: false,
        },
      });

      const deviceIds = ["ht_seq_dev_1", "ht_seq_dev_2", "ht_seq_dev_3"];
      for (const id of deviceIds) {
        await srv.json("/api/app-updates/check-in", {
          method: "POST",
          bodyJson: {
            installId: id,
            versionCode: 109,
            versionName: "2.0.9",
            platform: "android",
          },
        });
      }

      const sse = await srv.openSse("/api/admin/app-updates/stream", { admin: true });
      await sse.readNextEvent();

      const initial = await srv.json<{
        stats: { totalDevices: number; upToDateCount: number; outdatedCount: number };
      }>("/api/admin/app-updates", { admin: true });
      expect(initial.data.stats.outdatedCount).toBe(3);

      // Interleaved web visitor does not alter counts
      await srv.json("/api/app-updates/check-in", {
        method: "POST",
        bodyJson: {
          installId: "ht_seq_web_ignored",
          versionCode: 48,
          versionName: "1.2.32",
          platform: "web",
        },
      });

      // Check in each device via real client helper sendDeviceCheckIn()
      vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true);
      vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android");

      for (let i = 0; i < deviceIds.length; i += 1) {
        appUpdates.resetNativeInstalledAppInfoCache();
        setupBrowserStubs({
          origin: srv.baseUrl,
          initialStorage: { hutaotik_install_id: deviceIds[i] },
          bridge: {
            getInstalledAppInfo: () =>
              JSON.stringify({
                versionCode: 110,
                versionName: "2.1.0",
                lastUpdateTime: 5000 + i,
                apkSha256: "",
              }),
          },
          fetchHandler: (input, init, nativeFetch) => {
            const url = typeof input === "string" ? input : input.toString();
            return nativeFetch(
              url.startsWith("http") ? url : `${srv.baseUrl}${url}`,
              init,
            );
          },
        });

        await appUpdates.sendDeviceCheckIn({ force: true });
        await sse.waitForEvent(
          (e) => (e.data as { type?: string })?.type === "device_checkin",
        );

        const snap = await srv.json<{
          stats: { totalDevices: number; upToDateCount: number; outdatedCount: number };
        }>("/api/admin/app-updates", { admin: true });
        expect(snap.data.stats.totalDevices).toBe(3);
        expect(snap.data.stats.upToDateCount).toBe(i + 1);
        expect(snap.data.stats.outdatedCount).toBe(3 - (i + 1));
        resetGlobals();
      }

      await sse.close();
    } finally {
      await srv.close();
    }
  });
});
