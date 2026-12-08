import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type { Server } from "node:http";
import { copyAllTablesBetweenPools, MIGRATION_TABLES } from "../../../../lib/db/src/migrate-data";

type MigrationPoolArg = Parameters<typeof copyAllTablesBetweenPools>[0];
import {
  isRenderPersistenceConfigured,
  syncDatabaseUrlToRender,
} from "../lib/render-env-sync";
import { mockStore, setupTestEnv, TEST_ADMIN_KEY } from "./mock-env";

describe("Database migration engine (copyAllTablesBetweenPools)", () => {
  it("keeps parent table suggestions strictly before child tables suggestion_votes and suggestion_comments", () => {
    const names = MIGRATION_TABLES.map((t) => t.tableName);
    const parentIdx = names.indexOf("suggestions");
    const votesIdx = names.indexOf("suggestion_votes");
    const commentsIdx = names.indexOf("suggestion_comments");
    assert.ok(parentIdx >= 0);
    assert.ok(votesIdx > parentIdx);
    assert.ok(commentsIdx > parentIdx);
  });

  it("copies rows in a transaction with parameterized inserts and resets serial sequences when both databases are active", async () => {
    const sourceRowsByTable: Record<string, Record<string, unknown>[]> = {
      announcements: [
        {
          id: 7,
          content: "Migrated notice",
          color_type: "update",
          expires_at: null,
          is_permanent: true,
          is_active: true,
          created_at: new Date("2026-12-01T00:00:00Z"),
        },
      ],
      app_update_devices: [
        {
          token: "fcm_token_abc",
          created_at: new Date("2026-12-01T00:00:00Z"),
          last_seen_at: new Date("2026-12-08T00:00:00Z"),
        },
      ],
    };

    const targetQueries: Array<{ sql: string; values?: unknown[] }> = [];

    const fakeSourceClient = {
      async query(sqlText: string, values?: unknown[]) {
        if (sqlText === "SELECT 1") return { rows: [{ "?column?": 1 }] };
        if (sqlText.includes("information_schema.columns")) {
          const table = String(values?.[0] ?? "");
          const rows = sourceRowsByTable[table];
          if (!rows) return { rows: [] };
          return {
            rows: Object.keys(rows[0]).map((column_name) => ({ column_name })),
          };
        }
        const match = sqlText.match(/FROM "([a-z0-9_]+)"/);
        const table = match?.[1] ?? "";
        return { rows: sourceRowsByTable[table] ?? [] };
      },
      release() {},
    };

    const fakeTargetClient = {
      async query(sqlText: string, values?: unknown[]) {
        targetQueries.push({ sql: sqlText, values });
        if (sqlText.startsWith("INSERT INTO")) {
          return { rows: [], rowCount: 1 };
        }
        return { rows: [] };
      },
      release() {},
    };

    const fakeSourcePool = {
      connect: async () => fakeSourceClient,
    } as unknown as MigrationPoolArg;
    const fakeTargetPool = {
      connect: async () => fakeTargetClient,
    } as unknown as MigrationPoolArg;

    const report = await copyAllTablesBetweenPools(fakeSourcePool, fakeTargetPool);

    assert.equal(report.status, "migrated");
    assert.equal(report.sourceReachable, true);
    assert.equal(report.tablesMigrated, 2);
    assert.equal(report.totalSourceRows, 2);
    assert.equal(report.totalRowsCopied, 2);
    assert.equal(targetQueries[0]?.sql, "BEGIN");
    assert.equal(targetQueries[targetQueries.length - 1]?.sql, "COMMIT");

    const announcementInsert = targetQueries.find((q) =>
      q.sql.includes('INSERT INTO "announcements"'),
    );
    assert.ok(announcementInsert);
    assert.ok(announcementInsert.sql.includes("ON CONFLICT DO NOTHING"));
    assert.ok(announcementInsert.values?.includes("Migrated notice"));

    const sequenceSync = targetQueries.find(
      (q) => q.sql.includes("pg_get_serial_sequence") && q.values?.[0] === "announcements",
    );
    assert.ok(sequenceSync, "Expected serial sequence sync for announcements");
  });

  it("gracefully reports skipped_source_offline when the old database has already expired", async () => {
    const fakeSourcePool = {
      connect: async () => {
        throw new Error("ETIMEDOUT connecting to expired DB");
      },
    } as unknown as MigrationPoolArg;
    const fakeTargetPool = {
      connect: async () => {
        throw new Error("Should not touch target when source cannot connect");
      },
    } as unknown as MigrationPoolArg;

    const report = await copyAllTablesBetweenPools(fakeSourcePool, fakeTargetPool);
    assert.equal(report.status, "skipped_source_offline");
    assert.equal(report.sourceReachable, false);
    assert.equal(report.totalRowsCopied, 0);
    assert.ok(report.warning && report.warning.includes("previous database"));
  });
});

describe("Render environment variable persistence", () => {
  const originalKey = process.env.RENDER_API_KEY;
  const originalServiceId = process.env.RENDER_SERVICE_ID;
  const originalFetch = globalThis.fetch;

  after(() => {
    if (originalKey === undefined) delete process.env.RENDER_API_KEY;
    else process.env.RENDER_API_KEY = originalKey;
    if (originalServiceId === undefined) delete process.env.RENDER_SERVICE_ID;
    else process.env.RENDER_SERVICE_ID = originalServiceId;
    globalThis.fetch = originalFetch;
  });

  it("reports not_configured when RENDER_API_KEY or RENDER_SERVICE_ID is unset", async () => {
    delete process.env.RENDER_API_KEY;
    delete process.env.RENDER_SERVICE_ID;
    assert.equal(isRenderPersistenceConfigured(), false);

    const res = await syncDatabaseUrlToRender("postgresql://u:p@db.example.com:5432/app");
    assert.equal(res.status, "not_configured");
    assert.equal(res.persisted, false);
  });

  it("rejects malformed RENDER_SERVICE_ID values", () => {
    process.env.RENDER_API_KEY = "rnd_fake_key_12345";
    process.env.RENDER_SERVICE_ID = "../../evil";
    assert.equal(isRenderPersistenceConfigured(), false);
  });

  it("PUTs DATABASE_URL to the official Render API endpoint when configured", async () => {
    process.env.RENDER_API_KEY = "rnd_test_token_abcdef";
    process.env.RENDER_SERVICE_ID = "srv-hutaotik12345";
    assert.equal(isRenderPersistenceConfigured(), true);

    let capturedUrl = "";
    let capturedAuth = "";
    let capturedMethod = "";
    let capturedBody = "";

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedMethod = String(init?.method ?? "");
      capturedAuth = String((init?.headers as Record<string, string>)?.Authorization ?? "");
      capturedBody = String(init?.body ?? "");
      return new Response(JSON.stringify({ key: "DATABASE_URL" }), { status: 200 });
    }) as typeof fetch;

    const targetUrl = "postgresql://u:secret@db2.example.com:5432/hutaotik2";
    const res = await syncDatabaseUrlToRender(targetUrl);

    assert.equal(res.status, "synced");
    assert.equal(res.persisted, true);
    assert.equal(
      capturedUrl,
      "https://api.render.com/v1/services/srv-hutaotik12345/env-vars/DATABASE_URL",
    );
    assert.equal(capturedMethod, "PUT");
    assert.equal(capturedAuth, "Bearer rnd_test_token_abcdef");
    assert.deepEqual(JSON.parse(capturedBody), { value: targetUrl });
  });
});

describe("POST /api/database/migrate-and-switch route", () => {
  let server: Server;
  let baseUrl: string;

  before(async () => {
    const { app } = await setupTestEnv();
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    mockStore.reset();
    delete process.env.RENDER_API_KEY;
    delete process.env.RENDER_SERVICE_ID;
  });

  it("blocks unauthenticated requests with 401", async () => {
    const res = await fetch(`${baseUrl}/api/database/migrate-and-switch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "postgresql://u:p@db.example.com:5432/hutaotik",
        migrateData: true,
      }),
    });
    assert.equal(res.status, 401);
  });

  it("migrates and switches all users when authenticated via x-admin-key and exposes persistence metadata", async () => {
    const res = await fetch(`${baseUrl}/api/database/migrate-and-switch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-admin-key": TEST_ADMIN_KEY,
      },
      body: JSON.stringify({
        url: "postgresql://u:p@db-new.example.com:5432/hutaotik_new",
        migrateData: true,
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      ok: boolean;
      migration: { status: string; totalRowsCopied: number };
      renderSync: { status: string };
      status: { mode: string; renderPersistenceConfigured: boolean };
    };
    assert.equal(body.ok, true);
    assert.equal(body.migration.status, "migrated");
    assert.equal(body.migration.totalRowsCopied, 12);
    assert.equal(body.renderSync.status, "not_configured");
    assert.equal(body.status.mode, "connected");
    assert.equal(body.status.renderPersistenceConfigured, false);
  });
});
