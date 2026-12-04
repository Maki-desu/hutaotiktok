import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, vi } from "vitest";
import { fcmMockState, resetMockFcm } from "./helpers/mock-fcm";
import { resetMockDb } from "./helpers/mock-db";

export const TEST_ADMIN_APP_KEY = "e2e-admin-app-key-0123456789abcdef";
export const TEST_ADMIN_PASSWORD = "e2e-admin-password-secure";
export const TEST_ADMIN_SESSION_SECRET =
  "e2e-admin-session-secret-at-least-32-chars";
export const TEST_FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
  type: "service_account",
  project_id: "hutaotik-e2e",
  private_key_id: "e2e-key-id",
  private_key:
    "-----BEGIN PRIVATE KEY-----\nMIIBVQIBADANBgkqhkiG9w0BAQEFAASCAT8wggE7AgEAAkEA\n-----END PRIVATE KEY-----\n",
  client_email: "firebase-adminsdk-e2e@hutaotik-e2e.iam.gserviceaccount.com",
  client_id: "123456789012345678901",
});

export const TEST_APK_STORAGE_DIR = path.join(
  os.tmpdir(),
  `hutaotik-e2e-apks-${process.pid}-${Date.now()}`,
);

fs.mkdirSync(TEST_APK_STORAGE_DIR, { recursive: true });

process.env.ADMIN_APP_KEY = TEST_ADMIN_APP_KEY;
process.env.ADMIN_PASSWORD = TEST_ADMIN_PASSWORD;
process.env.ADMIN_SESSION_SECRET = TEST_ADMIN_SESSION_SECRET;
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = TEST_FIREBASE_SERVICE_ACCOUNT;
process.env.APK_STORAGE_DIR = TEST_APK_STORAGE_DIR;
process.env.LOG_LEVEL = "silent";

vi.mock("firebase-admin/app", () => ({
  cert: vi.fn((svc: unknown) => ({ svc })),
  getApps: vi.fn(() => fcmMockState.getApps()),
  initializeApp: vi.fn((options: unknown, name?: string) =>
    fcmMockState.initializeApp(options, name),
  ),
}));

vi.mock("firebase-admin/messaging", () => ({
  getMessaging: vi.fn(() => ({
    sendEachForMulticast: (payload: Parameters<typeof fcmMockState.sendEachForMulticast>[0]) =>
      fcmMockState.sendEachForMulticast(payload),
  })),
}));

beforeEach(() => {
  process.env.ADMIN_APP_KEY = TEST_ADMIN_APP_KEY;
  process.env.ADMIN_PASSWORD = TEST_ADMIN_PASSWORD;
  process.env.ADMIN_SESSION_SECRET = TEST_ADMIN_SESSION_SECRET;
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = TEST_FIREBASE_SERVICE_ACCOUNT;
  process.env.APK_STORAGE_DIR = TEST_APK_STORAGE_DIR;
  process.env.LOG_LEVEL = "silent";
  resetMockDb();
  resetMockFcm();
});

afterAll(() => {
  try {
    fs.rmSync(TEST_APK_STORAGE_DIR, { recursive: true, force: true });
  } catch {
    /* ignore cleanup race */
  }
});
