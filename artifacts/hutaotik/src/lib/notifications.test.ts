import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadNotificationPreferences,
  saveNotificationPreferences,
  syncNotificationsToNative,
  getNotificationStatus,
  checkCustomPushNotifications,
  triggerUpdateNotification,
  startLiveDownloadNotif,
  updateLiveDownloadNotif,
  shouldRequireNotificationGate,
} from "./notifications";

describe("notification preferences & bridge sync", () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults all notification channels to enabled", () => {
    expect(loadNotificationPreferences()).toEqual({
      downloads: true,
      updates: true,
      announcements: true,
    });
  });

  it("forces all notification channels active and heals legacy false flags in localStorage and native bridge", () => {
    const configureNotifications = vi.fn();
    vi.stubGlobal("window", {
      AndroidStorageBridge: { configureNotifications },
    });
    storage.set(
      "hutaotik_notif_prefs_v1",
      JSON.stringify({ downloads: false, updates: false, announcements: false }),
    );

    expect(loadNotificationPreferences()).toEqual({
      downloads: true,
      updates: true,
      announcements: true,
    });
    expect(JSON.parse(storage.get("hutaotik_notif_prefs_v1") ?? "{}")).toEqual({
      downloads: true,
      updates: true,
      announcements: true,
    });

    const saved = saveNotificationPreferences({
      downloads: false,
      updates: false,
      announcements: false,
    });
    expect(saved).toEqual({
      downloads: true,
      updates: true,
      announcements: true,
    });

    syncNotificationsToNative();
    expect(configureNotifications).toHaveBeenCalledWith(
      true,
      true,
      true,
      expect.stringMatching(/^https?:\/\//),
    );
  });

  it("reports all notification channels active in getNotificationStatus even with legacy native false flags", () => {
    const status = getNotificationStatus();
    expect(status.downloads).toBe(true);
    expect(status.updates).toBe(true);
    expect(status.announcements).toBe(true);

    vi.stubGlobal("window", {
      AndroidStorageBridge: {
        getNotificationStatus: () =>
          JSON.stringify({
            granted: true,
            downloads: false,
            updates: false,
            announcements: false,
            sdkInt: 34,
          }),
      },
    });
    const nativeStatus = getNotificationStatus();
    expect(nativeStatus).toEqual({
      supported: true,
      granted: true,
      downloads: true,
      updates: true,
      announcements: true,
      sdkInt: 34,
    });
  });

  it("delivers update, live download, and custom push notifications despite legacy false flags in localStorage", async () => {
    storage.set(
      "hutaotik_notif_prefs_v1",
      JSON.stringify({ downloads: false, updates: false, announcements: false }),
    );
    const notifyUpdateAvailable = vi.fn();
    const startLiveDownloadNotification = vi.fn();
    const updateLiveDownloadNotification = vi.fn();
    const notifyCustomPush = vi.fn();

    vi.stubGlobal("window", {
      AndroidStorageBridge: {
        notifyUpdateAvailable,
        startLiveDownloadNotification,
        updateLiveDownloadNotification,
        notifyCustomPush,
        getNotificationStatus: () =>
          JSON.stringify({
            granted: true,
            downloads: false,
            updates: false,
            announcements: false,
            sdkInt: 34,
          }),
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          notification: {
            id: 77,
            title: "Admin Broadcast",
            body: "All systems operational",
            accentType: "info",
            targetRoute: "/",
            createdAt: new Date().toISOString(),
          },
        }),
      }),
    );

    triggerUpdateNotification({
      versionCode: 55,
      versionName: "1.3.0",
      title: "Neon Release",
      changelog: "Improvements",
    });
    startLiveDownloadNotif("task-1", "Sample Video", "HutaoTik");
    updateLiveDownloadNotif("task-1", {
      percent: 50,
      loadedBytes: 500,
      totalBytes: 1000,
      status: "Downloading…",
    });
    const push = await checkCustomPushNotifications();

    expect(notifyUpdateAvailable).toHaveBeenCalledWith(55, "1.3.0", "Neon Release", "Improvements");
    expect(startLiveDownloadNotification).toHaveBeenCalledWith("task-1", "Sample Video", "HutaoTik");
    expect(updateLiveDownloadNotification).toHaveBeenCalledWith("task-1", 50, 500, 1000, "Downloading…");
    expect(push?.id).toBe(77);
    expect(notifyCustomPush).toHaveBeenCalledWith(
      77,
      "Admin Broadcast",
      "All systems operational",
      "info",
      "/",
    );
  });

  it("forwards a fresh custom push notification to AndroidStorageBridge and deduplicates repeats", async () => {
    const notifyCustomPush = vi.fn();
    vi.stubGlobal("window", {
      AndroidStorageBridge: { notifyCustomPush },
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        notification: {
          id: 42,
          title: "Maintenance Window",
          body: "Server upgrade starts in 15 minutes.",
          accentType: "warning",
          targetRoute: "/updates",
          createdAt: new Date().toISOString(),
        },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = await checkCustomPushNotifications();
    expect(first?.id).toBe(42);
    expect(notifyCustomPush).toHaveBeenCalledTimes(1);
    expect(notifyCustomPush).toHaveBeenCalledWith(
      42,
      "Maintenance Window",
      "Server upgrade starts in 15 minutes.",
      "warning",
      "/updates",
    );

    const second = await checkCustomPushNotifications();
    expect(second).toBeNull();
    expect(notifyCustomPush).toHaveBeenCalledTimes(1);
  });

  it("silently records stale custom pushes (>6h old) on first launch without firing", async () => {
    const notifyCustomPush = vi.fn();
    vi.stubGlobal("window", {
      AndroidStorageBridge: { notifyCustomPush },
    });
    const staleDate = new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          notification: {
            id: 9,
            title: "Old Promo",
            body: "Sent 8 hours ago",
            accentType: "promo",
            targetRoute: "/",
            createdAt: staleDate,
          },
        }),
      }),
    );

    const result = await checkCustomPushNotifications();
    expect(result).toBeNull();
    expect(notifyCustomPush).not.toHaveBeenCalled();
    expect(storage.get("hutaotik_last_custom_push_id_v1")).toBe("9");
  });

  it("does not mark a custom push as seen when native notification permission is not yet granted", async () => {
    const notifyCustomPush = vi.fn();
    vi.stubGlobal("window", {
      AndroidStorageBridge: {
        notifyCustomPush,
        getNotificationStatus: () =>
          JSON.stringify({ granted: false, downloads: true, updates: true, announcements: true, sdkInt: 34 }),
      },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await checkCustomPushNotifications();
    expect(result).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(notifyCustomPush).not.toHaveBeenCalled();
    expect(storage.get("hutaotik_last_custom_push_id_v1")).toBeUndefined();
  });

  it("requires the notification gate whenever notifications are supported and not granted", () => {
    expect(shouldRequireNotificationGate({ supported: true, granted: false })).toBe(true);
    expect(shouldRequireNotificationGate({ supported: true, granted: true })).toBe(false);
    expect(shouldRequireNotificationGate({ supported: false, granted: false })).toBe(false);
  });
});
