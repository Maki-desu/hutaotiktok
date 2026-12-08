import { Router, type IRouter } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { desc, eq, sql } from "drizzle-orm";
import {
  checkDatabaseLiveHealth,
  db,
  cloudBroadcastsTable,
  type CloudBroadcast,
} from "@workspace/db";
import { requireAdmin } from "../middlewares/admin";
import { logger } from "../lib/logger";
import {
  getUserPushSubscriberCount,
  notifyCloudBroadcastDevices,
  type PushResult,
} from "../lib/push-notifications";
import { emitFleetEvent } from "../lib/fleet-events";

const router: IRouter = Router();

const MAX_BROADCASTS = 100;
const ALLOWED_KINDS = new Set(["update", "announcement"] as const);
const ALLOWED_ACCENTS = new Set(["info", "update", "warning"] as const);
const BROADCAST_ID_PATTERN = /^[A-Za-z0-9_-]{4,80}$/;

export type CloudBroadcastKind = "update" | "announcement";
export type CloudBroadcastAccent = "info" | "update" | "warning";

export interface SerializedCloudBroadcast {
  id: string;
  kind: CloudBroadcastKind;
  versionName: string | null;
  title: string;
  message: string;
  accentType: CloudBroadcastAccent;
  actionUrl: string | null;
  sendPush: boolean;
  fcmDeliveredCount: number;
  fcmDeviceCount: number;
  createdAt: string;
}

function getCloudMirrorFilePath(): string {
  return path.resolve(
    process.env.CLOUD_BROADCASTS_FILE ||
      path.join(process.cwd(), "uploads", "cloud-broadcasts.json"),
  );
}

let schemaEnsured = false;
let schemaEnsurePromise: Promise<boolean> | null = null;

async function ensureCloudBroadcastsSchema(): Promise<boolean> {
  if (schemaEnsured) return true;
  if (schemaEnsurePromise) return schemaEnsurePromise;

  schemaEnsurePromise = (async () => {
    try {
      if (typeof db?.execute !== "function") {
        return false;
      }
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS cloud_broadcasts (
          id text PRIMARY KEY,
          kind text NOT NULL,
          version_name text,
          title text NOT NULL,
          message text NOT NULL,
          accent_type text NOT NULL DEFAULT 'update',
          action_url text,
          send_push boolean NOT NULL DEFAULT true,
          fcm_delivered_count integer NOT NULL DEFAULT 0,
          fcm_device_count integer NOT NULL DEFAULT 0,
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);
      schemaEnsured = true;
      return true;
    } catch (err) {
      logger.warn(
        { err },
        "Could not ensure cloud_broadcasts table; continuing with resilient cloud mirror.",
      );
      return false;
    } finally {
      schemaEnsurePromise = null;
    }
  })();

  return schemaEnsurePromise;
}

function normalizeKind(raw: unknown): CloudBroadcastKind {
  return raw === "announcement" ? "announcement" : "update";
}

function normalizeAccent(raw: unknown, kind: CloudBroadcastKind): CloudBroadcastAccent {
  if (raw === "info" || raw === "update" || raw === "warning") return raw;
  return kind === "update" ? "update" : "info";
}

function serializeRow(row: CloudBroadcast): SerializedCloudBroadcast {
  const kind = normalizeKind(row.kind);
  return {
    id: row.id,
    kind,
    versionName: row.versionName ?? null,
    title: row.title,
    message: row.message,
    accentType: normalizeAccent(row.accentType, kind),
    actionUrl: row.actionUrl ?? null,
    sendPush: row.sendPush !== false,
    fcmDeliveredCount: Number(row.fcmDeliveredCount) || 0,
    fcmDeviceCount: Number(row.fcmDeviceCount) || 0,
    createdAt:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : new Date(row.createdAt).toISOString(),
  };
}

function sanitizeMirrorItem(raw: unknown): SerializedCloudBroadcast | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id.trim() : "";
  const title = typeof record.title === "string" ? record.title.trim() : "";
  const message = typeof record.message === "string" ? record.message.trim() : "";
  if (!BROADCAST_ID_PATTERN.test(id) || !title || !message) return null;

  const kind = normalizeKind(record.kind);
  const createdAtRaw = typeof record.createdAt === "string" ? record.createdAt : "";
  const parsedTime = Date.parse(createdAtRaw);
  const createdAt = Number.isFinite(parsedTime)
    ? new Date(parsedTime).toISOString()
    : new Date().toISOString();

  return {
    id,
    kind,
    versionName:
      typeof record.versionName === "string" && record.versionName.trim().length > 0
        ? record.versionName.trim().slice(0, 32)
        : null,
    title: title.slice(0, 120),
    message: message.slice(0, 3000),
    accentType: normalizeAccent(record.accentType, kind),
    actionUrl:
      typeof record.actionUrl === "string" && record.actionUrl.startsWith("https://")
        ? record.actionUrl.slice(0, 2048)
        : null,
    sendPush: record.sendPush !== false,
    fcmDeliveredCount:
      typeof record.fcmDeliveredCount === "number" && Number.isFinite(record.fcmDeliveredCount)
        ? Math.max(0, Math.floor(record.fcmDeliveredCount))
        : 0,
    fcmDeviceCount:
      typeof record.fcmDeviceCount === "number" && Number.isFinite(record.fcmDeviceCount)
        ? Math.max(0, Math.floor(record.fcmDeviceCount))
        : 0,
    createdAt,
  };
}

function readMirrorSync(): SerializedCloudBroadcast[] {
  const mirrorPath = getCloudMirrorFilePath();
  try {
    if (!fs.existsSync(mirrorPath)) return [];
    const raw = fs.readFileSync(mirrorPath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { items?: unknown[] }).items)
        ? (parsed as { items: unknown[] }).items
        : [];
    return list
      .map(sanitizeMirrorItem)
      .filter((item): item is SerializedCloudBroadcast => item !== null)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, MAX_BROADCASTS);
  } catch (err) {
    logger.warn({ err }, "Could not read cloud broadcasts mirror file.");
    return [];
  }
}

async function writeMirrorAtomic(items: SerializedCloudBroadcast[]): Promise<boolean> {
  const mirrorPath = getCloudMirrorFilePath();
  const dir = path.dirname(mirrorPath);
  const trimmed = items
    .slice()
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, MAX_BROADCASTS);

  try {
    await fs.promises.mkdir(dir, { recursive: true });
    const tempPath = `${mirrorPath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    await fs.promises.writeFile(
      tempPath,
      JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), items: trimmed }, null, 2),
      "utf8",
    );
    await fs.promises.rename(tempPath, mirrorPath);
    return true;
  } catch (err) {
    logger.warn({ err }, "Could not persist cloud broadcasts mirror file.");
    return false;
  }
}

function mergeBroadcastLists(
  primary: SerializedCloudBroadcast[],
  secondary: SerializedCloudBroadcast[],
): SerializedCloudBroadcast[] {
  const byId = new Map<string, SerializedCloudBroadcast>();
  for (const item of secondary) {
    byId.set(item.id, item);
  }
  for (const item of primary) {
    byId.set(item.id, item);
  }
  return Array.from(byId.values())
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, MAX_BROADCASTS);
}

async function loadResilientBroadcasts(): Promise<{
  items: SerializedCloudBroadcast[];
  storageSource: "database+mirror" | "mirror_fallback";
}> {
  const mirrorItems = readMirrorSync();
  const dbReady = await ensureCloudBroadcastsSchema();
  if (!dbReady) {
    return { items: mirrorItems, storageSource: "mirror_fallback" };
  }

  try {
    const rows = await db
      .select()
      .from(cloudBroadcastsTable)
      .orderBy(desc(cloudBroadcastsTable.createdAt))
      .limit(MAX_BROADCASTS);
    const dbItems = rows.map(serializeRow);
    const merged = mergeBroadcastLists(dbItems, mirrorItems);
    return { items: merged, storageSource: "database+mirror" };
  } catch (err) {
    logger.warn(
      { err },
      "Database unavailable while loading cloud broadcasts; serving resilient mirror.",
    );
    return { items: mirrorItems, storageSource: "mirror_fallback" };
  }
}

function validateOptionalActionUrl(raw: unknown): { url: string | null; error?: string } {
  if (raw === undefined || raw === null) return { url: null };
  if (typeof raw !== "string") return { url: null, error: "Action link must be a valid HTTPS URL." };
  const trimmed = raw.trim();
  if (!trimmed) return { url: null };
  if (trimmed.length > 2048) {
    return { url: null, error: "Action link is too long (max 2048 characters)." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { url: null, error: "Enter a valid public HTTPS link." };
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.username.length > 0 ||
    parsed.password.length > 0
  ) {
    return { url: null, error: "Action link must use HTTPS and cannot contain credentials." };
  }
  return { url: parsed.toString() };
}

export function getCloudBroadcastHealthSummary(): {
  mirrorCount: number;
  updatesCount: number;
  announcementsCount: number;
  mirrorReady: boolean;
} {
  const items = readMirrorSync();
  let updatesCount = 0;
  let announcementsCount = 0;
  for (const item of items) {
    if (item.kind === "update") updatesCount += 1;
    else announcementsCount += 1;
  }
  return {
    mirrorCount: items.length,
    updatesCount,
    announcementsCount,
    mirrorReady: true,
  };
}

/* ── Public Feed (Resilient even without Database) ────────── */

router.get("/cloud-broadcasts/feed", async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const [{ items, storageSource }, dbHealth] = await Promise.all([
    loadResilientBroadcasts(),
    checkDatabaseLiveHealth(),
  ]);
  const updates = items.filter((item) => item.kind === "update");
  const announcements = items.filter((item) => item.kind === "announcement");

  res.json({
    items,
    updates,
    announcements,
    storageSource,
    databaseActive: dbHealth.active,
    databaseReachable: dbHealth.reachable,
    databaseReason: dbHealth.reason,
    serverTime: new Date().toISOString(),
  });
});

/* ── Admin Cloud Broadcast Controls ───────────────────────── */

router.get("/admin/cloud-broadcasts", requireAdmin, async (_req, res): Promise<void> => {
  const { items, storageSource } = await loadResilientBroadcasts();
  const updatesCount = items.filter((item) => item.kind === "update").length;
  const announcementsCount = items.filter((item) => item.kind === "announcement").length;

  res.json({
    items,
    updatesCount,
    announcementsCount,
    storageSource,
    firebaseConfigured: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON),
    connectedUserStreams: getUserPushSubscriberCount(),
  });
});

router.post("/admin/cloud-broadcasts", requireAdmin, async (req, res): Promise<void> => {
  const rawKind = typeof req.body?.kind === "string" ? req.body.kind.trim().toLowerCase() : "";
  if (!ALLOWED_KINDS.has(rawKind as CloudBroadcastKind)) {
    res.status(400).json({ error: "Broadcast kind must be 'update' or 'announcement'." });
    return;
  }
  const kind = rawKind as CloudBroadcastKind;

  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";

  if (title.length === 0 || title.length > 120) {
    res.status(400).json({ error: "Enter a title between 1 and 120 characters." });
    return;
  }
  if (message.length === 0 || message.length > 3000) {
    res.status(400).json({ error: "Enter a message between 1 and 3000 characters." });
    return;
  }

  let versionName: string | null = null;
  if (
    req.body?.versionName !== undefined &&
    req.body?.versionName !== null &&
    req.body?.versionName !== ""
  ) {
    if (typeof req.body.versionName !== "string") {
      res.status(400).json({ error: "Version name must be text." });
      return;
    }
    const trimmedVer = req.body.versionName.trim();
    if (trimmedVer.length > 0) {
      if (!/^[0-9A-Za-z._\-\s]{1,32}$/.test(trimmedVer)) {
        res.status(400).json({
          error: "Version name can only contain letters, numbers, dots, underscores, spaces, and hyphens.",
        });
        return;
      }
      versionName = trimmedVer;
    }
  }

  const rawAccent =
    typeof req.body?.accentType === "string" ? req.body.accentType.trim().toLowerCase() : "";
  const accentType: CloudBroadcastAccent = ALLOWED_ACCENTS.has(rawAccent as CloudBroadcastAccent)
    ? (rawAccent as CloudBroadcastAccent)
    : kind === "update"
      ? "update"
      : "info";

  const urlCheck = validateOptionalActionUrl(req.body?.actionUrl);
  if (urlCheck.error) {
    res.status(400).json({ error: urlCheck.error });
    return;
  }

  const sendPush = req.body?.sendPush !== false && req.body?.sendPush !== "false";
  const id = `cb_${Date.now().toString(36)}_${crypto.randomBytes(6).toString("hex")}`;
  const createdAt = new Date();

  const push: PushResult = sendPush
    ? await notifyCloudBroadcastDevices({
        id,
        kind,
        versionName,
        title,
        message,
        accentType,
        actionUrl: urlCheck.url,
      })
    : { status: "skipped", deviceCount: 0, deliveredCount: 0 };

  const item: SerializedCloudBroadcast = {
    id,
    kind,
    versionName,
    title,
    message,
    accentType,
    actionUrl: urlCheck.url,
    sendPush,
    fcmDeliveredCount: push.deliveredCount,
    fcmDeviceCount: push.deviceCount,
    createdAt: createdAt.toISOString(),
  };

  let savedToDatabase = false;
  const dbReady = await ensureCloudBroadcastsSchema();
  if (dbReady) {
    try {
      await db.insert(cloudBroadcastsTable).values({
        id,
        kind,
        versionName,
        title,
        message,
        accentType,
        actionUrl: urlCheck.url,
        sendPush,
        fcmDeliveredCount: push.deliveredCount,
        fcmDeviceCount: push.deviceCount,
        createdAt,
      });
      savedToDatabase = true;
    } catch (err) {
      logger.warn(
        { err },
        "Could not insert cloud broadcast into PostgreSQL; saved to resilient cloud mirror.",
      );
    }
  }

  const existingMirror = readMirrorSync();
  await writeMirrorAtomic([item, ...existingMirror.filter((entry) => entry.id !== id)]);

  emitFleetEvent(
    "cloud_broadcast",
    `${kind === "update" ? "Cloud Update" : "Local Announcement"} · ${versionName ? `${versionName} ` : ""}${title}`,
  );

  res.status(201).json({
    item,
    push,
    storageSource: savedToDatabase ? "database+mirror" : "mirror_fallback",
    connectedUserStreams: getUserPushSubscriberCount(),
  });
});

router.delete("/admin/cloud-broadcasts/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = typeof req.params.id === "string" ? req.params.id.trim() : "";
  if (!BROADCAST_ID_PATTERN.test(id)) {
    res.status(400).json({ error: "Invalid cloud broadcast ID." });
    return;
  }

  let removedAny = false;
  const dbReady = await ensureCloudBroadcastsSchema();
  if (dbReady) {
    try {
      const deleted = await db
        .delete(cloudBroadcastsTable)
        .where(eq(cloudBroadcastsTable.id, id))
        .returning({ id: cloudBroadcastsTable.id });
      if (deleted.length > 0) removedAny = true;
    } catch (err) {
      logger.warn({ err, id }, "Could not delete cloud broadcast from PostgreSQL.");
    }
  }

  const existingMirror = readMirrorSync();
  const nextMirror = existingMirror.filter((entry) => entry.id !== id);
  if (nextMirror.length !== existingMirror.length) {
    removedAny = true;
    await writeMirrorAtomic(nextMirror);
  }

  if (!removedAny) {
    res.status(404).json({ error: "Cloud broadcast not found." });
    return;
  }

  emitFleetEvent("cloud_broadcast", `Removed cloud broadcast ${id}`);
  res.json({ success: true, id });
});

export default router;
