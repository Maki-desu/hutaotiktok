import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { mockStore, setupTestEnv, TEST_ADMIN_KEY } from "./mock-env";

type Sut = Awaited<ReturnType<typeof setupTestEnv>>;

let sut: Sut;
let server: http.Server;
let baseUrl = "";

async function startServer(): Promise<void> {
  server = http.createServer(sut.app);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  baseUrl = `http://127.0.0.1:${addr.port}`;
}

async function stopServer(): Promise<void> {
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe("Notification Scoping Audit (F6 / R4)", () => {
  before(async () => {
    sut = await setupTestEnv();
    await startServer();
  });

  after(async () => {
    await stopServer();
  });

  beforeEach(() => {
    mockStore.reset();
    sut.resetAppUpdatesSchemaGuardForTests();
  });

  it("admin push routes broadcast to all registered devices while requiring admin auth", async () => {
    const tokenA = "fcm-token-alpha-0000000000000001";
    const tokenB = "fcm-token-beta-00000000000000002";

    await fetch(`${baseUrl}/api/app-updates/register-device`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: tokenA }),
    });
    await fetch(`${baseUrl}/api/app-updates/register-device`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: tokenB }),
    });

    // Unauthenticated admin push calls must fail with 401 and send zero pushes
    const unauthPush = await fetch(`${baseUrl}/api/admin/push-notifications`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Hi", body: "World" }),
    });
    assert.equal(unauthPush.status, 401);
    assert.equal(mockStore.multicastCalls.length, 0);

    // 1. Custom Push Broadcast
    const customPushRes = await fetch(`${baseUrl}/api/admin/push-notifications`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-key": TEST_ADMIN_KEY },
      body: JSON.stringify({
        title: "Maintenance Complete",
        body: "All services are back online.",
        accentType: "info",
        targetRoute: "/",
      }),
    });
    assert.equal(customPushRes.status, 201);
    assert.equal(mockStore.multicastCalls.length, 1);
    assert.deepEqual(mockStore.multicastCalls[0].tokens, [tokenA, tokenB]);

    // 2. Admin Announcement Broadcast
    const annRes = await fetch(`${baseUrl}/api/admin/announcements`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-key": TEST_ADMIN_KEY },
      body: JSON.stringify({
        content: "New feature announcement",
        colorType: "info",
        isPermanent: true,
      }),
    });
    assert.equal(annRes.status, 201);
    assert.equal(mockStore.multicastCalls.length, 2);
    assert.deepEqual(mockStore.multicastCalls[1].tokens, [tokenA, tokenB]);

    // 3. Admin Release Publish Broadcast
    const relRes = await fetch(`${baseUrl}/api/admin/app-updates`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-key": TEST_ADMIN_KEY },
      body: JSON.stringify({
        title: "Neon Release",
        changelog: "New update available",
        downloadUrl: "https://example.com/hutaotik.apk",
        sendPush: true,
      }),
    });
    assert.equal(relRes.status, 201);
    const relJson = (await relRes.json()) as { release: { id: number } };
    assert.equal(mockStore.multicastCalls.length, 3);
    assert.deepEqual(mockStore.multicastCalls[2].tokens, [tokenA, tokenB]);

    // 4. Admin Release Manual Notify Broadcast
    const notifyRes = await fetch(`${baseUrl}/api/admin/app-updates/${relJson.release.id}/notify`, {
      method: "POST",
      headers: { "x-admin-key": TEST_ADMIN_KEY },
    });
    assert.equal(notifyRes.status, 200);
    assert.equal(mockStore.multicastCalls.length, 4);
    assert.deepEqual(mockStore.multicastCalls[3].tokens, [tokenA, tokenB]);
  });

  it("user-triggered media, download, suggestion, check-in, and update-request routes NEVER trigger multicast push notifications", async () => {
    const tokenA = "fcm-token-alpha-0000000000000001";
    const tokenB = "fcm-token-beta-00000000000000002";
    mockStore.getRows("app_update_devices").push(
      { token: tokenA, lastSeenAt: new Date() },
      { token: tokenB, lastSeenAt: new Date() },
    );

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith("https://www.tikwm.com/") || url.startsWith("https://tikwm.com/")) {
        return new Response(
          JSON.stringify({
            code: 0,
            msg: "success",
            data: {
              id: "12345",
              title: "Sample TikTok",
              play: "https://cdn.example.com/video.mp4",
              cover: "https://cdn.example.com/cover.jpg",
              author: { unique_id: "creator", nickname: "Creator" },
              duration: 12,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      // TikTok fetch
      const tiktokRes = await originalFetch(`${baseUrl}/api/tiktok/fetch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://www.tiktok.com/@creator/video/12345" }),
      });
      assert.equal(tiktokRes.status, 200);

      // YouTube info validation (returns 400 without hitting yt-dlp, still verifies route path)
      const ytRes = await originalFetch(`${baseUrl}/api/youtube/info?url=https://invalid.example.com`);
      assert.equal(ytRes.status, 400);

      // Download history record
      const dlRes = await originalFetch(`${baseUrl}/api/downloads/history`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId: "12345",
          title: "My Video",
          author: "Creator",
          authorUsername: "creator",
          quality: "HD",
        }),
      });
      assert.equal(dlRes.status, 201);

      // Suggestion / Bug report submission
      const sugRes = await originalFetch(`${baseUrl}/api/suggestions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          authorName: "Tester",
          content: "Carbon bug report test item",
        }),
      });
      assert.equal(sugRes.status, 201);

      // App update check-in
      const checkinRes = await originalFetch(`${baseUrl}/api/app-updates/check-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installId: "user-device-9876",
          versionCode: 49,
          versionName: "1.2.33",
          platform: "android",
        }),
      });
      assert.equal(checkinRes.status, 204);

      // App update request
      const reqRes = await originalFetch(`${baseUrl}/api/app-updates/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installId: "user-device-9876",
          targetVersionCode: 50,
          reason: "download_unavailable",
        }),
      });
      assert.equal(reqRes.status, 201);

      assert.equal(mockStore.multicastCalls.length, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("static route audit proves only admin push routes reference push-notifications or firebase-admin", () => {
    const routesDir = path.resolve(process.cwd(), "src", "routes");
    const files = fs
      .readdirSync(routesDir)
      .filter((name) => name.endsWith(".ts"))
      .sort();

    const allowedPushRoutes = new Set([
      "announcements.ts",
      "app-updates.ts",
      "cloud-broadcasts.ts",
      "custom-push.ts",
      "database.ts",
    ]);
    const userRoutesExpected = [
      "admin.ts",
      "downloads.ts",
      "facebook.ts",
      "health.ts",
      "instagram.ts",
      "monitored_accounts.ts",
      "notifications.ts",
      "pinterest.ts",
      "proxy.ts",
      "redirect.ts",
      "showcase.ts",
      "suggestions.ts",
      "tiktok.ts",
      "twitter.ts",
      "upload.ts",
      "youtube.ts",
    ];

    for (const expected of userRoutesExpected) {
      assert.ok(files.includes(expected), `Expected route file ${expected} to exist`);
    }

    for (const file of files) {
      const content = fs.readFileSync(path.join(routesDir, file), "utf8");
      const referencesPush =
        /push-notifications|firebase-admin|sendEachForMulticast|notifyAppUpdateDevices|notifyAnnouncementDevices|notifyCustomPushDevices/.test(
          content,
        );

      if (allowedPushRoutes.has(file)) {
        assert.equal(referencesPush, true, `Expected ${file} to wire admin push notifications`);
      } else {
        assert.equal(
          referencesPush,
          false,
          `Route ${file} must NOT reference push-notifications or firebase-admin`,
        );
      }
    }
  });

  it("streams real-time push_event alerts on GET /api/push-notifications/stream and returns serverTime on /latest", async () => {
    const controller = new AbortController();
    const streamRes = await fetch(`${baseUrl}/api/push-notifications/stream`, {
      signal: controller.signal,
    });
    assert.equal(streamRes.status, 200);
    assert.match(streamRes.headers.get("content-type") ?? "", /text\/event-stream/);
    assert.ok(streamRes.body);

    const reader = streamRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const readUntilIncludes = async (needle: string): Promise<string> => {
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        if (buffer.includes(needle)) return buffer;
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
      }
      return buffer;
    };

    const initial = await readUntilIncludes('"connected"');
    assert.match(initial, /event: push_event/);

    // Admin Custom Push triggers SSE custom_push
    const pushRes = await fetch(`${baseUrl}/api/admin/push-notifications`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-key": TEST_ADMIN_KEY },
      body: JSON.stringify({
        title: "Closed App Alert",
        body: "Delivered while app is closed",
        accentType: "info",
        targetRoute: "/",
      }),
    });
    assert.equal(pushRes.status, 201);
    assert.match(await readUntilIncludes('"custom_push"'), /"type":"custom_push"/);

    // Admin Announcement triggers SSE announcement
    const annRes = await fetch(`${baseUrl}/api/admin/announcements`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-key": TEST_ADMIN_KEY },
      body: JSON.stringify({
        content: "Live SSE announcement",
        colorType: "info",
        isPermanent: true,
      }),
    });
    assert.equal(annRes.status, 201);
    assert.match(await readUntilIncludes('"announcement"'), /"type":"announcement"/);

    // Latest endpoint includes serverTime for clock-skew-safe age calculation
    const latestRes = await fetch(`${baseUrl}/api/push-notifications/latest`);
    assert.equal(latestRes.status, 200);
    const latestJson = (await latestRes.json()) as {
      notification: { title: string } | null;
      serverTime?: string;
    };
    assert.equal(latestJson.notification?.title, "Closed App Alert");
    assert.ok(latestJson.serverTime && !Number.isNaN(Date.parse(latestJson.serverTime)));

    controller.abort();
    await reader.cancel().catch(() => {});
  });
});
