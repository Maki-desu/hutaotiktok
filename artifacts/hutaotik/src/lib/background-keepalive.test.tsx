import fs from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PERSISTENT_USER_ROUTES, Router } from "@/App";

const REPO_ROOT = path.resolve(__dirname, "../../../..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

describe("Background Notifications & Menu Navigation Keep-Alive", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("configures boot/update receiver, persistent HutaoPushListenerService, swipe-away recovery, and Render cold-start timeouts for closed-app notifications", () => {
    const manifest = readRepoFile("artifacts/hutaotik/android/app/src/main/AndroidManifest.xml");
    expect(manifest).toContain("android.permission.RECEIVE_BOOT_COMPLETED");
    expect(manifest).toContain("android.permission.ACCESS_NETWORK_STATE");
    expect(manifest).toContain("android.permission.FOREGROUND_SERVICE_SPECIAL_USE");
    expect(manifest).toContain("android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS");
    expect(manifest).toContain('android:name=".HutaoPushListenerService"');
    expect(manifest).toContain('android:stopWithTask="false"');
    expect(manifest).toContain('android:foregroundServiceType="specialUse"');
    expect(manifest).toContain('android:name=".NotificationBootReceiver"');
    expect(manifest).toContain("android.intent.action.BOOT_COMPLETED");
    expect(manifest).toContain("android.intent.action.MY_PACKAGE_REPLACED");

    const pushService = readRepoFile(
      "artifacts/hutaotik/android/app/src/main/java/com/hutaotik/app/HutaoPushListenerService.java",
    );
    expect(pushService).toContain("/api/push-notifications/stream");
    expect(pushService).toContain("FAST_POLL_INTERVAL_MS = 10_000L");
    expect(pushService).toContain("FOREGROUND_SERVICE_TYPE_SPECIAL_USE");
    expect(pushService).toContain("onTaskRemoved");
    expect(pushService).toContain("setAndAllowWhileIdle");
    expect(pushService).toContain("START_STICKY");
    expect(pushService).not.toMatch(/setRequestMethod\("POST"\)|\/api\/admin\//);

    const adminPushStub = readRepoFile(
      "artifacts/hutaotik/android/app/src/admin/java/com/hutaotik/app/HutaoPushListenerService.java",
    );
    expect(adminPushStub).toContain("class HutaoPushListenerService extends Service");

    const mainBootReceiver = readRepoFile(
      "artifacts/hutaotik/android/app/src/main/java/com/hutaotik/app/NotificationBootReceiver.java",
    );
    expect(mainBootReceiver).toContain("ACTION_RESTART_PUSH_LISTENER");
    expect(mainBootReceiver).toContain("HutaoPushListenerService.startIfPermitted");
    expect(mainBootReceiver).toContain("NotificationSyncJobService.schedule");
    expect(mainBootReceiver).toContain("NotificationSyncJobService.checkNowWithCompletion");

    const adminBootStub = readRepoFile(
      "artifacts/hutaotik/android/app/src/admin/java/com/hutaotik/app/NotificationBootReceiver.java",
    );
    expect(adminBootStub).toContain("class NotificationBootReceiver extends BroadcastReceiver");

    const syncService = readRepoFile(
      "artifacts/hutaotik/android/app/src/main/java/com/hutaotik/app/NotificationSyncJobService.java",
    );
    expect(syncService).toContain("PERIODIC_JOB_ID = 7401");
    expect(syncService).toContain("FAST_CHAIN_JOB_ID = 7402");
    expect(syncService).toContain("EXPEDITED_NOW_JOB_ID = 7403");
    expect(syncService).toContain("setPersisted(true)");
    expect(syncService).toContain("serverTime");
    expect(syncService).toContain("HTTP_CONNECT_TIMEOUT_MS = 25_000");
    expect(syncService).toContain("HTTP_READ_TIMEOUT_MS = 45_000");
    expect(syncService).not.toMatch(/setRequestMethod\("POST"\)|\/api\/admin\//);

    const mainActivity = readRepoFile(
      "artifacts/hutaotik/android/app/src/main/java/com/hutaotik/app/MainActivity.java",
    );
    expect(mainActivity).toContain("HutaoPushListenerService.startIfPermitted");
    expect(mainActivity).toContain("ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS");
  });

  it("keeps Home, Taotools, and Updates in PERSISTENT_USER_ROUTES so menu navigation does not unmount active tasks", () => {
    expect(PERSISTENT_USER_ROUTES).toEqual(["/", "/taotools", "/updates"]);

    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
      clear: () => {},
    });
    vi.stubGlobal("window", {
      location: { hash: "#/" },
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <Router />
      </QueryClientProvider>,
    );

    expect(html).toContain('data-testid="persistent-screen-home"');
    expect(html).toContain('data-testid="keepalive-section-tiktok"');
  });

  it("preserves per-platform downloader sections and avoids resetting TikTok fetches when switching platforms", () => {
    const homeSrc = readRepoFile("artifacts/hutaotik/src/pages/home.tsx");
    expect(homeSrc).toContain("keepalive-section-facebook");
    expect(homeSrc).toContain("keepalive-section-youtube");
    expect(homeSrc).toContain("keepalive-section-twitter");
    expect(homeSrc).toContain("keepalive-section-pinterest");
    expect(homeSrc).toContain("keepalive-section-instagram");
    expect(homeSrc).toContain("keepalive-section-reddit");
    expect(homeSrc).toContain("keepalive-section-threads");
    expect(homeSrc).toContain("keepalive-section-terabox");
    expect(homeSrc).toContain("keepalive-section-tiktok");

    const selectPlatformMatch = homeSrc.match(/const selectPlatform =[\s\S]*?;\n/);
    expect(selectPlatformMatch?.[0] ?? "").not.toContain("fetchMutation.reset()");
    expect(selectPlatformMatch?.[0] ?? "").not.toContain('""');
  });
});
