import { describe, expect, it } from "vitest";
import {
  clearDatabaseAuthToken,
  formatDatabaseHttpError,
  hasDatabaseAuthToken,
  maskDatabaseLinkPreview,
  normalizeDatabaseLinkInput,
  setDatabaseAuthToken,
  validateDatabaseLinkInput,
} from "./database-connection";

describe("database-connection client helpers", () => {
  it("accepts valid external PostgreSQL URLs and masks credentials", () => {
    const url = "postgresql://hutaoadmin:superSecret99@db.example.com:5432/hutaotik?sslmode=require";
    expect(validateDatabaseLinkInput(url)).toBeNull();

    const masked = maskDatabaseLinkPreview(url);
    expect(masked).toBe("postgresql://hutaoadmin:****@db.example.com:5432/hutaotik");
    expect(masked).not.toContain("superSecret99");
  });

  it("normalizes pasted Render external PostgreSQL links wrapped in quotes or extra text", () => {
    const raw =
      '  "postgresql://demo_user:demo_pass@dpg-example123456-a.oregon-postgres.render.com/demo_db"  ';
    const normalized = normalizeDatabaseLinkInput(raw);
    expect(normalized).toBe(
      "postgresql://demo_user:demo_pass@dpg-example123456-a.oregon-postgres.render.com/demo_db",
    );
    expect(validateDatabaseLinkInput(raw)).toBeNull();
  });

  it("rejects non-postgres schemes, Render internal hosts, localhost, and whitespace", () => {
    expect(validateDatabaseLinkInput("")).toMatch(/paste/i);
    expect(validateDatabaseLinkInput("https://example.com/db")).toMatch(/postgresql/i);
    expect(validateDatabaseLinkInput("postgres://u:p@dpg-dbpa6um1egvs73bhkq0g-a/app")).toMatch(/External Database URL/i);
    expect(validateDatabaseLinkInput("postgres://u:p@localhost:5432/app")).toMatch(/Local or internal/i);
    expect(validateDatabaseLinkInput("postgres://u:p@db.example.com/app with spaces")).toMatch(/spaces/i);
  });

  it("formats actionable HTTP errors for 404, 503, 401, and explicit server JSON errors", () => {
    expect(formatDatabaseHttpError(404)).toMatch(/not available on this server yet \(404\)/i);
    expect(formatDatabaseHttpError(503)).toMatch(/waking up or temporarily unavailable \(503\)/i);
    expect(formatDatabaseHttpError(401)).toMatch(/admin passcode/i);
    expect(formatDatabaseHttpError(400, "Custom validation error")).toBe("Custom validation error");
  });

  it("holds admin session tokens only in JS memory without requiring localStorage", () => {
    clearDatabaseAuthToken();
    expect(hasDatabaseAuthToken()).toBe(false);

    setDatabaseAuthToken("mem-token-abc");
    expect(hasDatabaseAuthToken()).toBe(true);
    if (typeof globalThis.localStorage !== "undefined") {
      expect(Object.keys(globalThis.localStorage).join(",")).not.toContain("mem-token-abc");
    }

    clearDatabaseAuthToken();
    expect(hasDatabaseAuthToken()).toBe(false);
  });
});
