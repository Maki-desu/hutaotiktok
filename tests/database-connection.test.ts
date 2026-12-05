import assert from "node:assert/strict";
import test from "node:test";
import {
  announcementsTable,
  db,
  getDatabaseConnectionStatus,
  maskDatabaseUrl,
  redoDatabaseConnection,
  removeDatabaseConnection,
  restorePreviousDatabaseConnection,
  sanitizeDatabaseError,
  validateDatabaseUrl,
} from "../lib/db/src/index";

test("validateDatabaseUrl accepts external PostgreSQL links and extracts metadata", () => {
  const res = validateDatabaseUrl(
    "postgresql://admin_user:TopSecretPass!@ep-cool-pine.us-east-2.aws.neon.tech:5432/hutaotik?sslmode=require",
    { isRenderEnv: false },
  );
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.parsed.host, "ep-cool-pine.us-east-2.aws.neon.tech");
    assert.equal(res.parsed.port, 5432);
    assert.equal(res.parsed.databaseName, "hutaotik");
    assert.equal(res.parsed.useSsl, true);
    assert.ok(!res.parsed.maskedUrl.includes("TopSecretPass!"));
    assert.ok(res.parsed.maskedUrl.includes("****"));
  }
});

test("validateDatabaseUrl blocks SSRF targets, private IPs, non-postgres schemes, and Render internal hosts", () => {
  const blocked = [
    "http://db.example.com:5432/app",
    "postgresql://u:p@127.0.0.1:5432/app",
    "postgresql://u:p@localhost:5432/app",
    "postgresql://u:p@169.254.169.254:5432/latest",
    "postgresql://u:p@10.0.0.5:5432/app",
    "postgresql://u:p@192.168.1.10:5432/app",
    "postgresql://u:p@172.16.0.2:5432/app",
    "postgresql://u:p@dpg-dbpa6um1egvs73bhkq0g-a/hutaotik",
    "postgresql://u:p@db.example.com/app\nDROP TABLE users",
  ];

  for (const candidate of blocked) {
    const res = validateDatabaseUrl(candidate, { isRenderEnv: false });
    assert.equal(res.ok, false, `Expected ${candidate} to be rejected`);
  }
});

test("maskDatabaseUrl and sanitizeDatabaseError never expose raw credentials", () => {
  const secret = "MyVeryPrivateDbPassword_98765";
  const raw = `postgresql://user1:${secret}@db.example.com:5432/prod`;
  assert.ok(!maskDatabaseUrl(raw).includes(secret));
  const sanitized = sanitizeDatabaseError(new Error(`failed connecting to ${raw}`));
  assert.ok(!sanitized.includes(secret));
});

test("remove, restore (undo), and redo preserve previous database data via live db Proxy", async () => {
  // Seed a record into the currently active database
  await db.insert(announcementsTable).values({
    title: "Recovery Test Notice",
    body: "Data must survive accidental removal + restore.",
    type: "info",
    isActive: true,
  });

  const before = await db.select().from(announcementsTable);
  assert.ok(
    before.some((row) => row.title === "Recovery Test Notice"),
    "Expected seeded announcement before removal",
  );

  // Accidentally remove the database
  const afterRemove = await removeDatabaseConnection();
  assert.equal(afterRemove.mode, "removed");
  assert.equal(afterRemove.canUndo, true);
  assert.equal(afterRemove.canRedo, false);

  const duringRemoved = await db.select().from(announcementsTable);
  assert.equal(duringRemoved.length, 0, "Expected removed fallback DB to start empty");

  // Restore (undo) the accidental removal
  const restored = await restorePreviousDatabaseConnection();
  assert.equal(restored.ok, true);
  if (restored.ok) {
    assert.equal(restored.status.canRedo, true);
    assert.equal(restored.status.lastAction, "restored");
  }

  const afterRestore = await db.select().from(announcementsTable);
  assert.ok(
    afterRestore.some((row) => row.title === "Recovery Test Notice"),
    "Expected original data to be restored intact after undo",
  );

  // Redo re-applies the undone removal
  const redone = await redoDatabaseConnection();
  assert.equal(redone.ok, true);
  assert.equal(getDatabaseConnectionStatus().mode, "removed");

  // Restore once more so module state finishes clean
  const restoredAgain = await restorePreviousDatabaseConnection();
  assert.equal(restoredAgain.ok, true);
});
