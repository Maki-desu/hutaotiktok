import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  createAdminToken,
  hasConfiguredAdminCredentials,
  isValidAdminAppKey,
  isValidAdminToken,
} from "../middlewares/admin";

describe("admin auth middleware", () => {
  const originalEnv = {
    ADMIN_APP_KEY: process.env.ADMIN_APP_KEY,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET,
  };

  afterEach(() => {
    if (originalEnv.ADMIN_APP_KEY === undefined) delete process.env.ADMIN_APP_KEY;
    else process.env.ADMIN_APP_KEY = originalEnv.ADMIN_APP_KEY;

    if (originalEnv.ADMIN_PASSWORD === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = originalEnv.ADMIN_PASSWORD;

    if (originalEnv.ADMIN_SESSION_SECRET === undefined) delete process.env.ADMIN_SESSION_SECRET;
    else process.env.ADMIN_SESSION_SECRET = originalEnv.ADMIN_SESSION_SECRET;
  });

  it("accepts either ADMIN_APP_KEY or ADMIN_PASSWORD when both are configured", () => {
    process.env.ADMIN_APP_KEY = "render-admin-app-key-0123456789abcdef";
    process.env.ADMIN_PASSWORD = "render-admin-password-secret";

    assert.equal(isValidAdminAppKey("render-admin-app-key-0123456789abcdef"), true);
    assert.equal(isValidAdminAppKey("render-admin-password-secret"), true);
    assert.equal(isValidAdminAppKey("wrong-key-value"), false);
    assert.equal(isValidAdminAppKey("   "), false);
  });

  it("issues and validates tokens when ADMIN_SESSION_SECRET is omitted if ADMIN_PASSWORD is set", () => {
    delete process.env.ADMIN_APP_KEY;
    delete process.env.ADMIN_SESSION_SECRET;
    process.env.ADMIN_PASSWORD = "my-render-admin-password";

    assert.equal(hasConfiguredAdminCredentials(), true);
    const token = createAdminToken();
    assert.equal(isValidAdminToken(token), true);
    assert.equal(isValidAdminToken(`${token}tampered`), false);
  });

  it("fails closed when neither ADMIN_APP_KEY nor ADMIN_PASSWORD is configured", () => {
    delete process.env.ADMIN_APP_KEY;
    delete process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_SESSION_SECRET;

    assert.equal(hasConfiguredAdminCredentials(), false);
    assert.equal(isValidAdminAppKey("anything-at-all-12345678"), false);
    assert.throws(() => createAdminToken());
  });
});
