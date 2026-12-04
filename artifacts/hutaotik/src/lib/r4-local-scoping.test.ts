import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  finishLiveDownloadNotif,
  notifyWebFetchComplete,
  startLiveDownloadNotif,
  updateLiveDownloadNotif,
} from "./notifications";

const SRC_ROOT = path.resolve(__dirname, "..");
const JAVA_ROOT = path.resolve(
  __dirname,
  "../../android/app/src/main/java/com/hutaotik/app",
);

const USER_PLATFORM_AND_TOOL_FILES = [
  "pages/home.tsx",
  "components/youtube-section.tsx",
  "components/facebook-section.tsx",
  "components/twitter-section.tsx",
  "components/social-video-section.tsx",
  "pages/taotools.tsx",
  "components/tao-compressor.tsx",
  "components/bg-remover.tsx",
  "components/taoenhance.tsx",
  "pages/history.tsx",
  "pages/suggestions.tsx",
  "lib/background-fetch.ts",
  "lib/background-download.ts",
  "lib/youtube-native.ts",
  "lib/facebook-native.ts",
  "lib/social-native.ts",
  "lib/native-media.ts",
];

describe("R4 local-only user notification scoping", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("fires web fetch completion notifications strictly locally across all 6 platforms with zero network push calls", () => {
    const fetchSpy = vi.fn();
    const notifications: Array<{ title: string; body?: string }> = [];
    class LocalNotificationMock {
      static permission = "granted";
      constructor(title: string, options?: { body?: string }) {
        notifications.push({ title, body: options?.body });
      }
    }

    vi.stubGlobal("fetch", fetchSpy);
    vi.stubGlobal("Notification", LocalNotificationMock);
    vi.stubGlobal("window", { Notification: LocalNotificationMock });
    vi.stubGlobal("document", { visibilityState: "hidden" });

    for (const platform of ["TikTok", "YouTube", "Facebook", "X", "Instagram", "Pinterest"]) {
      notifyWebFetchComplete(platform, `${platform} clip`);
    }

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(notifications.map((n) => n.title)).toEqual([
      "TikTok Video Ready!",
      "YouTube Video Ready!",
      "Facebook Video Ready!",
      "X Video Ready!",
      "Instagram Video Ready!",
      "Pinterest Video Ready!",
    ]);
  });

  it("fires live download progress and completion strictly to the local AndroidStorageBridge without network calls", () => {
    const fetchSpy = vi.fn();
    const startLiveDownloadNotification = vi.fn();
    const updateLiveDownloadNotification = vi.fn();
    const finishLiveDownloadNotification = vi.fn();

    vi.stubGlobal("fetch", fetchSpy);
    vi.stubGlobal("window", {
      AndroidStorageBridge: {
        startLiveDownloadNotification,
        updateLiveDownloadNotification,
        finishLiveDownloadNotification,
      },
    });

    startLiveDownloadNotif("dl-1", "Sample Video", "HutaoTik");
    updateLiveDownloadNotif("dl-1", {
      percent: 64,
      loadedBytes: 6400,
      totalBytes: 10000,
      status: "Downloading…",
    });
    finishLiveDownloadNotif("dl-1", true, "sample.mp4", "HutaoTik", "");

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(startLiveDownloadNotification).toHaveBeenCalledWith("dl-1", "Sample Video", "HutaoTik");
    expect(updateLiveDownloadNotification).toHaveBeenCalledWith(
      "dl-1",
      64,
      6400,
      10000,
      "Downloading…",
    );
    expect(finishLiveDownloadNotification).toHaveBeenCalledWith(
      "dl-1",
      true,
      "sample.mp4",
      "HutaoTik",
      "",
    );
  });

  it("confirms all 6 platform downloaders, TaoTools, History, and Suggestions never trigger broadcast or multicast push endpoints", () => {
    const forbiddenPatterns = [
      /\/api\/admin\//,
      /\/api\/push-notifications\//,
      /sendMulticast/i,
      /notifyCustomPush/,
      /notifyAnnouncement/,
      /fcm\.googleapis\.com/i,
    ];

    for (const relPath of USER_PLATFORM_AND_TOOL_FILES) {
      const fullPath = path.join(SRC_ROOT, relPath);
      const source = fs.readFileSync(fullPath, "utf8");
      for (const pattern of forbiddenPatterns) {
        expect(source, `${relPath} unexpectedly matched ${pattern}`).not.toMatch(pattern);
      }
    }
  });

  it("confirms Android native notification helpers keep downloads, updates, and admin push delivery active", () => {
    const helperSource = fs.readFileSync(
      path.join(JAVA_ROOT, "HutaoNotificationHelper.java"),
      "utf8",
    );
    const syncSource = fs.readFileSync(
      path.join(JAVA_ROOT, "NotificationSyncJobService.java"),
      "utf8",
    );

    expect(helperSource).toMatch(/isDownloadsEnabled\(Context context\)\s*\{\s*return true;/);
    expect(helperSource).toMatch(/isUpdatesEnabled\(Context context\)\s*\{\s*return true;/);
    expect(helperSource).toMatch(/isAnnouncementsEnabled\(Context context\)\s*\{\s*return true;/);
    expect(syncSource).toContain("checkAppUpdates(appContext, baseUrl);");
    expect(syncSource).toContain("checkAnnouncements(appContext, baseUrl, allowAnnouncementPopup);");
    expect(syncSource).toContain("checkCustomPushNotifications(appContext, baseUrl);");
  });
});
