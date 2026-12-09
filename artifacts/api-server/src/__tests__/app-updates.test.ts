import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import type { AppRelease } from "@workspace/db/schema";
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

function makeRelease(overrides: Partial<AppRelease> = {}): AppRelease {
  const now = new Date("2026-11-28T00:00:00.000Z");
  return {
    id: 1,
    versionCode: 49,
    versionName: "1.2.33",
    title: "Neon Update",
    changelog: "Bug fixes and improvements",
    downloadUrl: null,
    fileName: null,
    fileSize: 12_345_678,
    sha256: "a".repeat(64),
    isMandatory: false,
    showOneDayNotice: false,
    minSupportedVersionCode: null,
    isActive: true,
    downloadCount: 3,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function seedRelease(overrides: Partial<AppRelease> = {}): AppRelease {
  const row = makeRelease({
    id: mockStore.nextId("app_releases"),
    ...overrides,
  });
  mockStore.getRows("app_releases").push(row as unknown as Record<string, unknown>);
  return row;
}

describe("App Updates API (F1–F5)", () => {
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

  describe("F1: ensureAppUpdatesSchema runtime DDL guard", () => {
    it("runs idempotent CREATE/ALTER DDL statements once and safely handles mock/failing executors", async () => {
      sut.resetAppUpdatesSchemaGuardForTests();
      await sut.ensureAppUpdatesSchema({
        execute: async (query: unknown) => {
          void query;
          mockStore.executedSql.push("called");
          return { rows: [] };
        },
      } as never);
      assert.equal(mockStore.executedSql.length, 5);

      // Deduplicated on subsequent calls
      await sut.ensureAppUpdatesSchema({
        execute: async () => {
          mockStore.executedSql.push("should-not-run");
          return { rows: [] };
        },
      } as never);
      assert.equal(mockStore.executedSql.length, 5);

      // Safe no-op on lightweight mock without execute()
      sut.resetAppUpdatesSchemaGuardForTests();
      await sut.ensureAppUpdatesSchema({} as never);

      // Safe no-op when execute() throws
      sut.resetAppUpdatesSchemaGuardForTests();
      await sut.ensureAppUpdatesSchema({
        execute: async () => {
          throw new Error("boom");
        },
      } as never);
    });
  });

  describe("F2: serializeRelease downloadAvailable", () => {
    it("accurately checks hosted APK existence and external HTTPS URLs while preserving existing fields", async () => {
      const tempApkDir = fs.mkdtempSync(path.join(os.tmpdir(), "hutaotik-apk-check-"));
      try {
        const presentName = "hutaotik-v49.apk";
        fs.writeFileSync(path.join(tempApkDir, presentName), Buffer.from("PK\x03\x04"));

        const presentLocal = sut.serializeRelease(
          makeRelease({ id: 10, fileName: presentName, downloadUrl: null, isMandatory: true }),
          null,
          tempApkDir,
        );
        assert.equal(presentLocal.downloadAvailable, true);
        assert.equal(presentLocal.hasUploadedApk, true);
        assert.equal(presentLocal.fileSize, 12_345_678);
        assert.equal(presentLocal.isMandatory, true);
        assert.equal(presentLocal.downloadUrl, "/api/app-updates/10/download");

        const missingLocal = sut.serializeRelease(
          makeRelease({ id: 11, fileName: "missing.apk", downloadUrl: null }),
          null,
          tempApkDir,
        );
        assert.equal(missingLocal.downloadAvailable, false);
        assert.equal(missingLocal.hasUploadedApk, true);

        const emptyBoth = sut.serializeRelease(
          makeRelease({ id: 12, fileName: null, downloadUrl: null }),
          null,
          tempApkDir,
        );
        assert.equal(emptyBoth.downloadAvailable, false);

        const validExternal = sut.serializeRelease(
          makeRelease({
            id: 13,
            fileName: null,
            downloadUrl: "https://github.com/Maki-desu/hutaotiktok/releases/download/v1.2.33/app.apk",
          }),
          null,
          tempApkDir,
        );
        assert.equal(validExternal.downloadAvailable, true);

        const insecureHttp = sut.serializeRelease(
          makeRelease({ id: 14, fileName: null, downloadUrl: "http://example.com/app.apk" }),
          null,
          tempApkDir,
        );
        assert.equal(insecureHttp.downloadAvailable, false);

        const credentialUrl = sut.serializeRelease(
          makeRelease({ id: 15, fileName: null, downloadUrl: "https://user:pass@example.com/app.apk" }),
          null,
          tempApkDir,
        );
        assert.equal(credentialUrl.downloadAvailable, false);
      } finally {
        fs.rmSync(tempApkDir, { recursive: true, force: true });
      }
    });

    it("exposes downloadAvailable in GET /api/app-updates/latest and /history", async () => {
      seedRelease({
        versionCode: 49,
        versionName: "1.2.33",
        fileName: "missing-on-disk.apk",
        downloadUrl: null,
        isActive: true,
      });

      const latestRes = await fetch(`${baseUrl}/api/app-updates/latest`);
      assert.equal(latestRes.status, 200);
      const latestBody = (await latestRes.json()) as { downloadAvailable: boolean; fileSize: number };
      assert.equal(latestBody.downloadAvailable, false);
      assert.equal(latestBody.fileSize, 12_345_678);

      const historyRes = await fetch(`${baseUrl}/api/app-updates/history`);
      assert.equal(historyRes.status, 200);
      const historyBody = (await historyRes.json()) as {
        releases: Array<{ downloadAvailable: boolean }>;
      };
      assert.equal(historyBody.releases.length, 1);
      assert.equal(historyBody.releases[0].downloadAvailable, false);
    });
  });

  describe("F3: Update Request API", () => {
    it("creates, deduplicates pending requests, requires admin auth, updates resolvedAt, and deletes", async () => {
      // Unauthenticated admin access fails
      const unauthGet = await fetch(`${baseUrl}/api/admin/app-update-requests`);
      assert.equal(unauthGet.status, 401);

      // Invalid payload returns 400
      const badReq = await fetch(`${baseUrl}/api/app-updates/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetVersionCode: -5 }),
      });
      assert.equal(badReq.status, 400);

      // Create first request (201)
      const createRes = await fetch(`${baseUrl}/api/app-updates/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installId: "device-alpha-1234",
          currentVersionCode: 48,
          currentVersionName: "1.2.32",
          targetReleaseId: 1,
          targetVersionCode: 49,
          targetVersionName: "1.2.33",
          reason: "download_unavailable",
          errorMessage: "APK missing on server",
          deviceModel: "Pixel 8",
          androidVersion: "15",
        }),
      });
      assert.equal(createRes.status, 201);
      const createdJson = (await createRes.json()) as {
        ok: boolean;
        deduplicated: boolean;
        request: { id: number; status: string; resolvedAt: string | null };
      };
      assert.equal(createdJson.ok, true);
      assert.equal(createdJson.deduplicated, false);
      assert.equal(createdJson.request.status, "pending");
      assert.equal(createdJson.request.resolvedAt, null);

      // Deduplicate same (installId, targetVersionCode) while pending (200)
      const dupRes = await fetch(`${baseUrl}/api/app-updates/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installId: "device-alpha-1234",
          currentVersionCode: 48,
          targetVersionCode: 49,
          reason: "download_failed",
          errorMessage: "HTTP 404",
        }),
      });
      assert.equal(dupRes.status, 200);
      const dupJson = (await dupRes.json()) as {
        ok: boolean;
        deduplicated: boolean;
        request: { id: number; reason: string; errorMessage: string | null };
      };
      assert.equal(dupJson.deduplicated, true);
      assert.equal(dupJson.request.id, createdJson.request.id);
      assert.equal(dupJson.request.reason, "download_failed");
      assert.equal(dupJson.request.errorMessage, "HTTP 404");

      // Admin GET lists pending request and count
      const adminListRes = await fetch(`${baseUrl}/api/admin/app-update-requests`, {
        headers: { "x-admin-key": TEST_ADMIN_KEY },
      });
      assert.equal(adminListRes.status, 200);
      const adminListJson = (await adminListRes.json()) as {
        requests: Array<{ id: number }>;
        pendingCount: number;
      };
      assert.equal(adminListJson.requests.length, 1);
      assert.equal(adminListJson.pendingCount, 1);

      // Admin PATCH to resolved sets resolvedAt
      const resolveRes = await fetch(
        `${baseUrl}/api/admin/app-update-requests/${createdJson.request.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "x-admin-key": TEST_ADMIN_KEY,
          },
          body: JSON.stringify({ status: "resolved" }),
        },
      );
      assert.equal(resolveRes.status, 200);
      const resolveJson = (await resolveRes.json()) as {
        ok: boolean;
        request: { status: string; resolvedAt: string | null };
      };
      assert.equal(resolveJson.request.status, "resolved");
      assert.ok(resolveJson.request.resolvedAt);

      // Once resolved, another request for same (installId, targetVersionCode) creates a new row (201)
      const secondRes = await fetch(`${baseUrl}/api/app-updates/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installId: "device-alpha-1234",
          targetVersionCode: 49,
          reason: "manual",
        }),
      });
      assert.equal(secondRes.status, 201);
      const secondJson = (await secondRes.json()) as {
        deduplicated: boolean;
        request: { id: number };
      };
      assert.equal(secondJson.deduplicated, false);
      assert.notEqual(secondJson.request.id, createdJson.request.id);

      // Re-opening resolved request to pending clears resolvedAt
      const reopenRes = await fetch(
        `${baseUrl}/api/admin/app-update-requests/${createdJson.request.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "x-admin-key": TEST_ADMIN_KEY,
          },
          body: JSON.stringify({ status: "pending" }),
        },
      );
      assert.equal(reopenRes.status, 200);
      const reopenJson = (await reopenRes.json()) as {
        request: { status: string; resolvedAt: string | null };
      };
      assert.equal(reopenJson.request.status, "pending");
      assert.equal(reopenJson.request.resolvedAt, null);

      // Admin DELETE removes row
      const deleteRes = await fetch(
        `${baseUrl}/api/admin/app-update-requests/${createdJson.request.id}`,
        {
          method: "DELETE",
          headers: { "x-admin-key": TEST_ADMIN_KEY },
        },
      );
      assert.equal(deleteRes.status, 200);
      const deleteJson = (await deleteRes.json()) as { success: boolean; id: number };
      assert.deepEqual(deleteJson, { success: true, id: createdJson.request.id });
    });
  });

  describe("F4: Fleet Accuracy & Check-In Fix", () => {
    it("reports 0 outdated when active Android users update via versionCode, apkSha256, or recognizedVersionCode and excludes web & >30d stale rows", async () => {
      const latestSha = "b".repeat(64);
      seedRelease({
        versionCode: 49,
        versionName: "1.2.33",
        sha256: latestSha,
        isActive: true,
      });

      // Seed a legacy web row and a >30d stale Android row directly in DB
      const staleDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
      mockStore.getRows("app_installations").push(
        {
          installId: "legacy-web-visitor",
          versionCode: 48,
          versionName: "1.2.32",
          platform: "web",
          deviceModel: "Chrome",
          androidVersion: null,
          apkSha256: null,
          recognizedVersionCode: null,
          lastSeenAt: new Date(),
          createdAt: new Date(),
        },
        {
          installId: "stale-android-user",
          versionCode: 47,
          versionName: "1.2.31",
          platform: "android",
          deviceModel: "Old Phone",
          androidVersion: "12",
          apkSha256: null,
          recognizedVersionCode: null,
          lastSeenAt: staleDate,
          createdAt: staleDate,
        },
      );

      // Web check-in should be ignored
      const webCheckIn = await fetch(`${baseUrl}/api/app-updates/check-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installId: "web-session-9999",
          versionCode: 48,
          versionName: "1.2.32",
          platform: "web",
        }),
      });
      assert.equal(webCheckIn.status, 204);
      assert.equal(
        mockStore.getRows("app_installations").some((r) => r.installId === "web-session-9999"),
        false,
      );

      // Device 1: updated via raw versionCode 49
      const d1 = await fetch(`${baseUrl}/api/app-updates/check-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installId: "android-user-0001",
          versionCode: 49,
          versionName: "1.2.33",
          platform: "android",
          deviceModel: "Pixel 9",
          androidVersion: "15",
        }),
      });
      assert.equal(d1.status, 204);

      // Device 2: baked versionCode 48, but apkSha256 matches latest release (uppercase hex normalized)
      const d2 = await fetch(`${baseUrl}/api/app-updates/check-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installId: "android-user-0002",
          versionCode: 48,
          versionName: "1.2.32",
          platform: "android",
          apkSha256: latestSha.toUpperCase(),
        }),
      });
      assert.equal(d2.status, 204);

      // Device 3: baked versionCode 48, recognizedVersionCode 49
      const d3 = await fetch(`${baseUrl}/api/app-updates/check-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installId: "android-user-0003",
          versionCode: 48,
          versionName: "1.2.32",
          platform: "android",
          recognizedVersionCode: 49,
        }),
      });
      assert.equal(d3.status, 204);

      // Create 1 pending update request to verify stats.updateRequestsPending
      await fetch(`${baseUrl}/api/app-updates/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ installId: "android-user-0002", targetVersionCode: 49 }),
      });

      const adminRes = await fetch(`${baseUrl}/api/admin/app-updates`, {
        headers: { "x-admin-key": TEST_ADMIN_KEY },
      });
      assert.equal(adminRes.status, 200);
      const adminBody = (await adminRes.json()) as {
        devices: Array<{
          installId: string;
          effectiveVersionCode: number;
          versionName: string;
          status: string;
        }>;
        stats: {
          totalDevices: number;
          activeLast7Days: number;
          activeLast30Days: number;
          pushTokenCount: number;
          firebaseConfigured: boolean;
          githubUploadConfigured: boolean;
          upToDateCount: number;
          outdatedCount: number;
          updateRequestsPending: number;
          versionBreakdown: Array<{ versionCode: number; versionName: string; count: number }>;
        };
      };

      assert.equal(adminBody.devices.length, 3);
      assert.equal(adminBody.stats.totalDevices, 3);
      assert.equal(adminBody.stats.activeLast7Days, 3);
      assert.equal(adminBody.stats.activeLast30Days, 3);
      assert.equal(adminBody.stats.upToDateCount, 3);
      assert.equal(adminBody.stats.outdatedCount, 0);
      assert.equal(adminBody.stats.updateRequestsPending, 1);
      assert.equal(adminBody.stats.pushTokenCount, 0);
      assert.equal(adminBody.stats.firebaseConfigured, true);
      assert.deepEqual(adminBody.stats.versionBreakdown, [
        { versionCode: 49, versionName: "1.2.33", count: 3 },
      ]);
      assert.ok(adminBody.devices.every((d) => d.status === "up_to_date" && d.effectiveVersionCode === 49));
    });
  });

  describe("F5: Real-Time SSE Stream", () => {
    it("enforces admin auth on SSE stream and emits live fleet_update events", async () => {
      const unauth = await fetch(`${baseUrl}/api/admin/app-updates/stream`);
      assert.equal(unauth.status, 401);

      // Header-based auth works
      const headerController = new AbortController();
      const headerStreamRes = await fetch(`${baseUrl}/api/admin/app-updates/stream`, {
        headers: { "x-admin-key": TEST_ADMIN_KEY },
        signal: headerController.signal,
      });
      assert.equal(headerStreamRes.status, 200);
      assert.match(headerStreamRes.headers.get("content-type") ?? "", /text\/event-stream/);
      headerController.abort();
      await headerStreamRes.body?.cancel().catch(() => {});

      const controller = new AbortController();
      const streamRes = await fetch(
        `${baseUrl}/api/admin/app-updates/stream?adminKey=${encodeURIComponent(TEST_ADMIN_KEY)}`,
        { signal: controller.signal },
      );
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

      const initialText = await readUntilIncludes('"connected"');
      assert.match(initialText, /event: fleet_update/);
      assert.match(initialText, /"type":"connected"/);

      // Trigger device_checkin
      await fetch(`${baseUrl}/api/app-updates/check-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installId: "sse-device-0001",
          versionCode: 49,
          versionName: "1.2.33",
          platform: "android",
        }),
      });
      assert.match(await readUntilIncludes('"device_checkin"'), /"type":"device_checkin"/);

      // Trigger update_request
      const reqRes = await fetch(`${baseUrl}/api/app-updates/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ installId: "sse-device-0001", targetVersionCode: 50 }),
      });
      const reqJson = (await reqRes.json()) as { request: { id: number } };
      assert.match(await readUntilIncludes('"update_request"'), /"type":"update_request"/);

      // Trigger update_request_updated
      await fetch(`${baseUrl}/api/admin/app-update-requests/${reqJson.request.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-admin-key": TEST_ADMIN_KEY },
        body: JSON.stringify({ status: "resolved" }),
      });
      assert.match(
        await readUntilIncludes('"update_request_updated"'),
        /"type":"update_request_updated"/,
      );

      // Trigger release_changed
      await fetch(`${baseUrl}/api/admin/app-updates`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-key": TEST_ADMIN_KEY },
        body: JSON.stringify({
          title: "SSE Release",
          changelog: "Testing SSE release_changed",
          downloadUrl: "https://example.com/app.apk",
          sendPush: false,
        }),
      });
      assert.match(await readUntilIncludes('"release_changed"'), /"type":"release_changed"/);

      controller.abort();
      await reader.cancel().catch(() => {});
    });
  });

  describe("F6: Optional 1-Day Update Notice Toggle (default OFF)", () => {
    it("defaults showOneDayNotice to false on publish and allows toggling ON/OFF via POST and PATCH", async () => {
      // Publish without specifying showOneDayNotice -> defaults to false
      const defaultRes = await fetch(`${baseUrl}/api/admin/app-updates`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-key": TEST_ADMIN_KEY },
        body: JSON.stringify({
          title: "Default Notice Off",
          changelog: "No 1-day banner",
          versionCode: 60,
          versionName: "1.2.60",
          downloadUrl: "https://example.com/hutaotik-60.apk",
          sendPush: false,
        }),
      });
      assert.equal(defaultRes.status, 201);
      const defaultBody = (await defaultRes.json()) as {
        release: { id: number; showOneDayNotice: boolean };
      };
      assert.equal(defaultBody.release.showOneDayNotice, false);

      const latestOffRes = await fetch(`${baseUrl}/api/app-updates/latest`);
      assert.equal(latestOffRes.status, 200);
      const latestOffBody = (await latestOffRes.json()) as { showOneDayNotice: boolean };
      assert.equal(latestOffBody.showOneDayNotice, false);

      // PATCH to enable showOneDayNotice -> true
      const patchOnRes = await fetch(
        `${baseUrl}/api/admin/app-updates/${defaultBody.release.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "x-admin-key": TEST_ADMIN_KEY },
          body: JSON.stringify({ showOneDayNotice: true }),
        },
      );
      assert.equal(patchOnRes.status, 200);
      const patchOnBody = (await patchOnRes.json()) as {
        release: { showOneDayNotice: boolean };
      };
      assert.equal(patchOnBody.release.showOneDayNotice, true);

      const latestOnRes = await fetch(`${baseUrl}/api/app-updates/latest`);
      const latestOnBody = (await latestOnRes.json()) as { showOneDayNotice: boolean };
      assert.equal(latestOnBody.showOneDayNotice, true);

      // PATCH back to false -> false
      const patchOffRes = await fetch(
        `${baseUrl}/api/admin/app-updates/${defaultBody.release.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "x-admin-key": TEST_ADMIN_KEY },
          body: JSON.stringify({ showOneDayNotice: false }),
        },
      );
      assert.equal(patchOffRes.status, 200);
      const patchOffBody = (await patchOffRes.json()) as {
        release: { showOneDayNotice: boolean };
      };
      assert.equal(patchOffBody.release.showOneDayNotice, false);

      // Publish with showOneDayNotice: true -> true
      const enabledRes = await fetch(`${baseUrl}/api/admin/app-updates`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-key": TEST_ADMIN_KEY },
        body: JSON.stringify({
          title: "Explicit Notice On",
          changelog: "Show 1-day banner",
          versionCode: 61,
          versionName: "1.2.61",
          downloadUrl: "https://example.com/hutaotik-61.apk",
          showOneDayNotice: true,
          sendPush: false,
        }),
      });
      assert.equal(enabledRes.status, 201);
      const enabledBody = (await enabledRes.json()) as {
        release: { showOneDayNotice: boolean };
      };
      assert.equal(enabledBody.release.showOneDayNotice, true);
    });
  });

  describe("F7: Version Name Recognition & No Phantom Version Bump", () => {
    it("uses DEFAULT_APP_VERSION_CODE when publishing v1.3.2 via link on a fresh DB, avoids forcing mandatory on matching versionName, and counts matching versionName devices as up_to_date", async () => {
      // Publish v1.3.2 via Download Link when DB has no releases yet -> should use 61, not 62
      const publishRes = await fetch(`${baseUrl}/api/admin/app-updates`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-key": TEST_ADMIN_KEY },
        body: JSON.stringify({
          title: "Hiyuki Release",
          versionName: "1.3.2",
          changelog: "Added Hiyuki character theme",
          downloadUrl: "https://github.com/Maki-desu/hutaotiktok/releases/download/v1.3.2/hutaotik.apk",
          sendPush: false,
        }),
      });
      assert.equal(publishRes.status, 201);
      const publishBody = (await publishRes.json()) as {
        release: { versionCode: number; versionName: string };
      };
      assert.equal(publishBody.release.versionCode, 61);
      assert.equal(publishBody.release.versionName, "1.3.2");

      // Re-publishing v1.3.2 bumps DB versionCode to 62 with minSupportedVersionCode 62
      const republishRes = await fetch(`${baseUrl}/api/admin/app-updates`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-key": TEST_ADMIN_KEY },
        body: JSON.stringify({
          title: "Hiyuki Release Mirror",
          versionName: "1.3.2",
          changelog: "Updated download mirror",
          downloadUrl: "https://example.com/hutaotik-1.3.2.apk",
          minSupportedVersionCode: 62,
          sendPush: false,
        }),
      });
      assert.equal(republishRes.status, 201);
      const republishBody = (await republishRes.json()) as {
        release: { versionCode: number; versionName: string };
      };
      assert.equal(republishBody.release.versionCode, 62);

      // Device already on v1.3.2 (build 61) querying /latest should NOT be forced mandatory by minSupportedVersionCode 62
      const sameVersionLatest = await fetch(
        `${baseUrl}/api/app-updates/latest?currentVersionCode=61&currentVersionName=1.3.2`,
      );
      assert.equal(sameVersionLatest.status, 200);
      const sameVersionJson = (await sameVersionLatest.json()) as { isMandatory: boolean };
      assert.equal(sameVersionJson.isMandatory, false);

      // Older device on v1.3.1 (build 60) SHOULD still be forced mandatory
      const olderVersionLatest = await fetch(
        `${baseUrl}/api/app-updates/latest?currentVersionCode=60&currentVersionName=1.3.1`,
      );
      assert.equal(olderVersionLatest.status, 200);
      const olderVersionJson = (await olderVersionLatest.json()) as { isMandatory: boolean };
      assert.equal(olderVersionJson.isMandatory, true);

      // Check in one device on v1.3.2 (build 61) and one older device on v1.3.1 (build 60)
      await fetch(`${baseUrl}/api/app-updates/check-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installId: "android-v132-user",
          versionCode: 61,
          versionName: "1.3.2",
          platform: "android",
        }),
      });
      await fetch(`${baseUrl}/api/app-updates/check-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installId: "android-v131-user",
          versionCode: 60,
          versionName: "1.3.1",
          platform: "android",
        }),
      });

      const fleetRes = await fetch(`${baseUrl}/api/admin/app-updates`, {
        headers: { "x-admin-key": TEST_ADMIN_KEY },
      });
      assert.equal(fleetRes.status, 200);
      const fleetBody = (await fleetRes.json()) as {
        devices: Array<{ installId: string; status: string; effectiveVersionCode: number }>;
        stats: { upToDateCount: number; outdatedCount: number };
      };
      assert.equal(fleetBody.stats.upToDateCount, 1);
      assert.equal(fleetBody.stats.outdatedCount, 1);
      const v132Device = fleetBody.devices.find((d) => d.installId === "android-v132-user");
      const v131Device = fleetBody.devices.find((d) => d.installId === "android-v131-user");
      assert.equal(v132Device?.status, "up_to_date");
      assert.equal(v132Device?.effectiveVersionCode, 62);
      assert.equal(v131Device?.status, "outdated");
    });
  });
});
