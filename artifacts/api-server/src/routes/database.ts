import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import crypto from "node:crypto";
import {
  checkDatabaseLiveHealth,
  connectDatabaseUrl,
  getActiveDatabaseUrl,
  getDatabaseConnectionStatus,
  migrateAndSwitchDatabaseUrl,
  redoDatabaseConnection,
  removeDatabaseConnection,
  restorePreviousDatabaseConnection,
  testDatabaseConnection,
  type DatabaseLiveHealth,
} from "@workspace/db";
import {
  isValidAdminAppKey,
  isValidAdminToken,
  timingSafeStringEqual,
} from "../middlewares/admin";
import { logger } from "../lib/logger";
import { emitFleetEvent } from "../lib/fleet-events";
import {
  emitUserPushEvent,
  getUserPushSubscriberCount,
} from "../lib/push-notifications";
import {
  isRenderPersistenceConfigured,
  syncDatabaseUrlToRender,
} from "../lib/render-env-sync";
import { ensureAppUpdatesSchema, resetAppUpdatesSchemaGuardForTests } from "./app-updates";
import { invalidateAnnouncementsCache } from "./announcements";
import { invalidatePublicSettingsCache } from "./admin";

const router: IRouter = Router();

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const FALLBACK_SESSION_SECRET = crypto.randomBytes(32).toString("hex");

interface ClaimedAdminPasscode {
  salt: string;
  hashHex: string;
}

let claimedAdminPasscode: ClaimedAdminPasscode | null = null;

export type DatabaseAuthMode = "env" | "claimed" | "unclaimed";

export function getDatabaseAuthMode(): DatabaseAuthMode {
  const envPassword = process.env.ADMIN_PASSWORD?.trim();
  const envAppKey = process.env.ADMIN_APP_KEY?.trim();
  if ((envPassword && envPassword.length > 0) || (envAppKey && envAppKey.length >= 16)) {
    return "env";
  }
  return claimedAdminPasscode ? "claimed" : "unclaimed";
}

function getSigningSecret(): string {
  const envSecret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 32) {
    return envSecret;
  }
  return FALLBACK_SESSION_SECRET;
}

function issueDatabaseAdminToken(): string {
  const payload = Buffer.from(
    JSON.stringify({ scope: "database-admin", expiresAt: Date.now() + TOKEN_TTL_MS }),
  ).toString("base64url");
  const signature = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

function verifyDatabaseAdminToken(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, signature] = parts;
  if (!payload || !signature) return false;

  const expected = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest();
  let provided: Buffer;
  try {
    provided = Buffer.from(signature, "base64url");
  } catch {
    return false;
  }
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    return false;
  }

  try {
    const decoded: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    return (
      typeof decoded === "object" &&
      decoded !== null &&
      "expiresAt" in decoded &&
      typeof decoded.expiresAt === "number" &&
      decoded.expiresAt > Date.now()
    );
  } catch {
    return false;
  }
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== "string") return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function isRequestAuthorized(req: Request): boolean {
  const bearer = extractBearerToken(req);
  if (bearer && (verifyDatabaseAdminToken(bearer) || isValidAdminToken(bearer))) {
    return true;
  }

  const adminToken = req.headers["x-admin-token"];
  if (
    typeof adminToken === "string" &&
    (verifyDatabaseAdminToken(adminToken) || isValidAdminToken(adminToken))
  ) {
    return true;
  }

  const adminKey = req.headers["x-admin-key"];
  if (typeof adminKey === "string" && isValidAdminAppKey(adminKey)) {
    return true;
  }

  return false;
}

function requireDatabaseAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!isRequestAuthorized(req)) {
    res.status(401).json({
      error: "Unlock Database Controls with your admin passcode first.",
      authMode: getDatabaseAuthMode(),
    });
    return;
  }
  next();
}

function parsePasscodeBody(body: unknown): { ok: true; passcode: string } | { ok: false; error: string } {
  const raw =
    body && typeof body === "object" && "passcode" in body && typeof (body as { passcode: unknown }).passcode === "string"
      ? (body as { passcode: string }).passcode.trim()
      : "";
  if (raw.length < 6) {
    return { ok: false, error: "Passcode must be at least 6 characters." };
  }
  if (raw.length > 128) {
    return { ok: false, error: "Passcode is too long." };
  }
  return { ok: true, passcode: raw };
}

function parseUrlField(body: unknown): { ok: true; url: string } | { ok: false; error: string } {
  const raw =
    body && typeof body === "object" && "url" in body && typeof (body as { url: unknown }).url === "string"
      ? (body as { url: string }).url.trim()
      : "";
  if (!raw) {
    return { ok: false, error: "Please paste a PostgreSQL link." };
  }
  if (raw.length > 2048) {
    return { ok: false, error: "Database link is too long." };
  }
  return { ok: true, url: raw };
}

function hasConfirmedDataLoss(body: unknown): boolean {
  return Boolean(
    body &&
      typeof body === "object" &&
      "confirmDataLoss" in body &&
      (body as { confirmDataLoss: unknown }).confirmDataLoss === true,
  );
}

function buildStatusPayload(req: Request, health?: DatabaseLiveHealth) {
  const base = getDatabaseConnectionStatus();
  const dbActive = health ? health.active : base.mode === "connected";
  const dbReachable = health ? health.reachable : base.mode === "connected";
  return {
    ...base,
    connected: base.mode === "connected" && dbReachable,
    dbActive,
    dbReachable,
    dbInactiveReason: health ? health.reason : base.mode === "connected" ? null : base.mode,
    dbCheckedAt: health ? health.checkedAt : new Date().toISOString(),
    dbErrorSummary: health ? health.errorSummary : null,
    authMode: getDatabaseAuthMode(),
    authorized: isRequestAuthorized(req),
    renderPersistenceConfigured: isRenderPersistenceConfigured(),
    connectedUsersCount: getUserPushSubscriberCount(),
  };
}

router.get("/database/status", async (req, res): Promise<void> => {
  const force = req.query.fresh === "1" || req.query.fresh === "true";
  const health = await checkDatabaseLiveHealth({ force });
  res.setHeader("Cache-Control", "no-store");
  res.json(buildStatusPayload(req, health));
});

router.post("/database/auth/setup", (req, res): void => {
  const mode = getDatabaseAuthMode();
  if (mode !== "unclaimed") {
    res.status(409).json({
      error:
        mode === "env"
          ? "An admin passcode is already configured in server environment variables."
          : "Admin passcode has already been set. Unlock with your existing passcode.",
      authMode: mode,
    });
    return;
  }

  const parsed = parsePasscodeBody(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const salt = crypto.randomBytes(16).toString("hex");
  const hashHex = crypto.scryptSync(parsed.passcode, salt, 64).toString("hex");
  claimedAdminPasscode = { salt, hashHex };

  const token = issueDatabaseAdminToken();
  res.json({
    ok: true,
    token,
    authMode: getDatabaseAuthMode(),
  });
});

router.post("/database/auth/unlock", (req, res): void => {
  const mode = getDatabaseAuthMode();
  if (mode === "unclaimed") {
    res.status(409).json({
      error: "Set an admin passcode first to protect database settings.",
      authMode: mode,
    });
    return;
  }

  const rawPasscode =
    req.body && typeof req.body === "object" && typeof req.body.passcode === "string"
      ? req.body.passcode.trim()
      : "";
  if (!rawPasscode || rawPasscode.length > 128) {
    res.status(400).json({ error: "Please enter your admin passcode." });
    return;
  }

  let valid = false;
  if (mode === "env") {
    const envPassword = process.env.ADMIN_PASSWORD?.trim();
    const envAppKey = process.env.ADMIN_APP_KEY?.trim();
    if (envPassword && timingSafeStringEqual(rawPasscode, envPassword)) {
      valid = true;
    } else if (envAppKey && envAppKey.length >= 16 && timingSafeStringEqual(rawPasscode, envAppKey)) {
      valid = true;
    }
  } else if (claimedAdminPasscode) {
    const derived = crypto.scryptSync(rawPasscode, claimedAdminPasscode.salt, 64);
    const expected = Buffer.from(claimedAdminPasscode.hashHex, "hex");
    valid =
      derived.length === expected.length &&
      crypto.timingSafeEqual(derived, expected);
  }

  if (!valid) {
    res.status(401).json({ error: "Incorrect admin passcode." });
    return;
  }

  res.json({
    ok: true,
    token: issueDatabaseAdminToken(),
    authMode: mode,
  });
});

router.post("/database/test", requireDatabaseAdmin, async (req, res): Promise<void> => {
  const parsed = parseUrlField(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const result = await testDatabaseConnection(parsed.url);
  if (!result.ok) {
    res.status(400).json({ ok: false, error: result.error });
    return;
  }

  res.json(result);
});

router.post("/database/connect", requireDatabaseAdmin, async (req, res): Promise<void> => {
  const parsed = parseUrlField(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  if (!hasConfirmedDataLoss(req.body)) {
    res.status(400).json({
      error: "Please confirm the data warning before changing the database.",
    });
    return;
  }

  const result = await connectDatabaseUrl(parsed.url);
  if (!result.ok) {
    res.status(400).json({ ok: false, error: result.error });
    return;
  }

  const syncToRender = req.body?.syncToRender !== false;
  const renderSync = syncToRender
    ? await syncDatabaseUrlToRender(parsed.url)
    : {
        status: "not_configured" as const,
        persisted: false,
        message: "Render sync skipped.",
      };

  logger.info(
    {
      host: result.status.host,
      databaseName: result.status.databaseName,
      renderSyncStatus: renderSync.status,
    },
    "Database connection switched via Settings",
  );
  invalidateAnnouncementsCache();
  invalidatePublicSettingsCache();
  resetAppUpdatesSchemaGuardForTests();
  await ensureAppUpdatesSchema().catch((err) => {
    logger.warn({ err }, "Could not ensure app_updates schema on newly connected database");
  });

  emitUserPushEvent({ type: "database_switched" });
  emitFleetEvent(
    "database_switched",
    `Switched all users to ${result.status.host ?? "PostgreSQL"}/${result.status.databaseName ?? ""}`,
  );

  res.json({
    ok: true,
    renderSync,
    status: {
      ...result.status,
      dbActive: true,
      dbReachable: true,
      dbInactiveReason: null,
      dbCheckedAt: new Date().toISOString(),
      dbErrorSummary: null,
      authMode: getDatabaseAuthMode(),
      authorized: true,
      renderPersistenceConfigured: isRenderPersistenceConfigured(),
      connectedUsersCount: getUserPushSubscriberCount(),
    },
  });
});

router.post(
  "/database/migrate-and-switch",
  requireDatabaseAdmin,
  async (req, res): Promise<void> => {
    const parsed = parseUrlField(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const migrateData = req.body?.migrateData !== false;
    if (!migrateData && !hasConfirmedDataLoss(req.body)) {
      res.status(400).json({
        error: "Please confirm before switching without copying existing data.",
      });
      return;
    }

    const result = await migrateAndSwitchDatabaseUrl(parsed.url, { migrateData });
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }

    const syncToRender = req.body?.syncToRender !== false;
    const renderSync = syncToRender
      ? await syncDatabaseUrlToRender(parsed.url)
      : {
          status: "not_configured" as const,
          persisted: false,
          message: "Render sync skipped.",
        };

    invalidateAnnouncementsCache();
    invalidatePublicSettingsCache();
    resetAppUpdatesSchemaGuardForTests();
    await ensureAppUpdatesSchema().catch((err) => {
      logger.warn(
        { err },
        "Could not ensure app_updates schema on newly migrated database",
      );
    });

    const connectedUsersCount = getUserPushSubscriberCount();
    emitUserPushEvent({ type: "database_switched" });
    emitFleetEvent(
      "database_switched",
      result.migration.status === "migrated"
        ? `Migrated ${result.migration.totalRowsCopied} rows across ${result.migration.tablesMigrated} tables & switched all users to ${result.status.host ?? "new DB"}`
        : `Switched all users to ${result.status.host ?? "new DB"}/${result.status.databaseName ?? ""}`,
    );

    logger.info(
      {
        host: result.status.host,
        databaseName: result.status.databaseName,
        migrationStatus: result.migration.status,
        totalRowsCopied: result.migration.totalRowsCopied,
        tablesMigrated: result.migration.tablesMigrated,
        renderSyncStatus: renderSync.status,
        connectedUsersCount,
      },
      "Database migrated and switched for all users",
    );

    res.json({
      ok: true,
      migration: result.migration,
      renderSync,
      connectedUsersCount,
      status: {
        ...result.status,
        dbActive: true,
        dbReachable: true,
        dbInactiveReason: null,
        dbCheckedAt: new Date().toISOString(),
        dbErrorSummary: null,
        authMode: getDatabaseAuthMode(),
        authorized: true,
        renderPersistenceConfigured: isRenderPersistenceConfigured(),
        connectedUsersCount,
      },
    });
  },
);

router.post("/database/remove", requireDatabaseAdmin, async (req, res): Promise<void> => {
  if (!hasConfirmedDataLoss(req.body)) {
    res.status(400).json({
      error: "Please confirm the data warning before removing the database.",
    });
    return;
  }

  const status = await removeDatabaseConnection();
  invalidateAnnouncementsCache();
  invalidatePublicSettingsCache();
  logger.warn("Active database connection removed via Settings (undo snapshot saved)");

  res.json({
    ok: true,
    status: {
      ...status,
      dbActive: false,
      dbReachable: false,
      dbInactiveReason: "removed",
      dbCheckedAt: new Date().toISOString(),
      dbErrorSummary: "The active database connection has been removed.",
      authMode: getDatabaseAuthMode(),
      authorized: true,
      renderPersistenceConfigured: isRenderPersistenceConfigured(),
      connectedUsersCount: getUserPushSubscriberCount(),
    },
  });
});

router.post("/database/restore", requireDatabaseAdmin, async (_req, res): Promise<void> => {
  const result = await restorePreviousDatabaseConnection();
  if (!result.ok) {
    res.status(400).json({ ok: false, error: result.error });
    return;
  }

  const restoredUrl = getActiveDatabaseUrl();
  if (restoredUrl) {
    await syncDatabaseUrlToRender(restoredUrl);
  }

  invalidateAnnouncementsCache();
  invalidatePublicSettingsCache();
  resetAppUpdatesSchemaGuardForTests();
  const health = await checkDatabaseLiveHealth({ force: true });
  emitUserPushEvent({ type: "database_switched" });
  emitFleetEvent(
    "database_switched",
    `Restored previous database ${result.status.host ?? ""}`.trim(),
  );
  logger.info(
    { mode: result.status.mode, host: result.status.host },
    "Previous database connection restored via Settings",
  );

  res.json({
    ok: true,
    status: {
      ...result.status,
      connected: result.status.mode === "connected" && health.reachable,
      dbActive: health.active,
      dbReachable: health.reachable,
      dbInactiveReason: health.reason,
      dbCheckedAt: health.checkedAt,
      dbErrorSummary: health.errorSummary,
      authMode: getDatabaseAuthMode(),
      authorized: true,
      renderPersistenceConfigured: isRenderPersistenceConfigured(),
      connectedUsersCount: getUserPushSubscriberCount(),
    },
  });
});

router.post("/database/redo", requireDatabaseAdmin, async (_req, res): Promise<void> => {
  const result = await redoDatabaseConnection();
  if (!result.ok) {
    res.status(400).json({ ok: false, error: result.error });
    return;
  }

  const redoneUrl = getActiveDatabaseUrl();
  if (redoneUrl) {
    await syncDatabaseUrlToRender(redoneUrl);
  }

  invalidateAnnouncementsCache();
  invalidatePublicSettingsCache();
  resetAppUpdatesSchemaGuardForTests();
  const health = await checkDatabaseLiveHealth({ force: true });
  emitUserPushEvent({ type: "database_switched" });
  emitFleetEvent(
    "database_switched",
    `Re-applied database ${result.status.host ?? ""}`.trim(),
  );
  logger.info(
    { mode: result.status.mode, host: result.status.host },
    "Database connection change re-applied via Settings",
  );

  res.json({
    ok: true,
    status: {
      ...result.status,
      connected: result.status.mode === "connected" && health.reachable,
      dbActive: health.active,
      dbReachable: health.reachable,
      dbInactiveReason: health.reason,
      dbCheckedAt: health.checkedAt,
      dbErrorSummary: health.errorSummary,
      authMode: getDatabaseAuthMode(),
      authorized: true,
      renderPersistenceConfigured: isRenderPersistenceConfigured(),
      connectedUsersCount: getUserPushSubscriberCount(),
    },
  });
});

export default router;
