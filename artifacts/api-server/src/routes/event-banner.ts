import { Router, type IRouter } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { requireAdmin } from "../middlewares/admin";
import { logger } from "../lib/logger";
import { emitFleetEvent } from "../lib/fleet-events";

const router: IRouter = Router();

export type ScheduledBannerTone = "maintenance" | "event" | "release";

export interface ScheduledEventBannerRecord {
  id: string;
  enabled: boolean;
  title: string;
  message: string;
  tone: ScheduledBannerTone;
  startsAt: string | null;
  endsAt: string;
  updatedAt: string;
}

const ALLOWED_TONES = new Set<ScheduledBannerTone>(["maintenance", "event", "release"]);

function getBannerMirrorPath(): string {
  return path.resolve(
    process.env.EVENT_BANNER_MIRROR_FILE ||
      path.join(process.cwd(), "uploads", "scheduled-event-banner.json"),
  );
}

let bannerTableReady = false;

async function ensureBannerTable(): Promise<boolean> {
  if (bannerTableReady) return true;
  try {
    if (typeof db?.execute !== "function") return false;
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS scheduled_event_banners (
        id text PRIMARY KEY,
        payload text NOT NULL,
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
    bannerTableReady = true;
    return true;
  } catch (err) {
    logger.warn({ err }, "Could not ensure scheduled_event_banners table; using mirror.");
    return false;
  }
}

function parseIso(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const ms = Date.parse(raw.trim());
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export function isScheduledBannerVisibleNow(
  banner: ScheduledEventBannerRecord | null,
  nowMs = Date.now(),
): boolean {
  if (!banner || !banner.enabled) return false;
  const endMs = Date.parse(banner.endsAt);
  if (!Number.isFinite(endMs) || nowMs >= endMs) return false;
  if (banner.startsAt) {
    const startMs = Date.parse(banner.startsAt);
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }
  return true;
}

function readMirrorBanner(): ScheduledEventBannerRecord | null {
  const filePath = getBannerMirrorPath();
  try {
    if (!fs.existsSync(filePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
      banner?: ScheduledEventBannerRecord | null;
    };
    if (!parsed?.banner || typeof parsed.banner.title !== "string") return null;
    return parsed.banner;
  } catch {
    return null;
  }
}

async function writeMirrorBanner(banner: ScheduledEventBannerRecord | null): Promise<void> {
  const filePath = getBannerMirrorPath();
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await fs.promises.writeFile(
    tempPath,
    JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), banner }, null, 2),
    "utf8",
  );
  await fs.promises.rename(tempPath, filePath);
}

async function loadBanner(): Promise<ScheduledEventBannerRecord | null> {
  const mirror = readMirrorBanner();
  const dbReady = await ensureBannerTable();
  if (!dbReady) return mirror;
  try {
    const res = await db.execute(
      sql`SELECT payload FROM scheduled_event_banners WHERE id = 'primary' LIMIT 1`,
    );
    const rows = Array.isArray(res)
      ? (res as Array<{ payload?: string }>)
      : ((res as unknown as { rows?: Array<{ payload?: string }> }).rows ?? []);
    if (rows[0]?.payload) {
      return JSON.parse(rows[0].payload) as ScheduledEventBannerRecord;
    }
    return mirror;
  } catch (err) {
    logger.warn({ err }, "Falling back to mirror while loading scheduled event banner.");
    return mirror;
  }
}

async function saveBanner(banner: ScheduledEventBannerRecord | null): Promise<void> {
  const dbReady = await ensureBannerTable();
  if (dbReady) {
    try {
      if (!banner) {
        await db.execute(sql`DELETE FROM scheduled_event_banners WHERE id = 'primary'`);
      } else {
        const payload = JSON.stringify(banner);
        await db.execute(sql`
          INSERT INTO scheduled_event_banners (id, payload, updated_at)
          VALUES ('primary', ${payload}, NOW())
          ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()
        `);
      }
    } catch (err) {
      logger.warn({ err }, "Could not persist scheduled event banner in DB; saved to mirror.");
    }
  }
  await writeMirrorBanner(banner);
}

/* ── Public Endpoint ──────────────────────────────────────── */

router.get("/event-banner/active", async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const banner = await loadBanner();
  const nowMs = Date.now();
  const visible = isScheduledBannerVisibleNow(banner, nowMs);
  res.json({
    banner: visible ? banner : null,
    serverTime: new Date(nowMs).toISOString(),
  });
});

/* ── Admin Endpoints ──────────────────────────────────────── */

router.get("/admin/event-banner", requireAdmin, async (_req, res): Promise<void> => {
  const banner = await loadBanner();
  res.json({
    banner,
    isLiveNow: isScheduledBannerVisibleNow(banner),
    serverTime: new Date().toISOString(),
  });
});

router.put("/admin/event-banner", requireAdmin, async (req, res): Promise<void> => {
  const title =
    typeof req.body?.title === "string"
      ? req.body.title.replace(/[\r\n\t]+/g, " ").trim().slice(0, 100)
      : "";
  const message =
    typeof req.body?.message === "string"
      ? req.body.message.replace(/[\r\n\t]+/g, " ").trim().slice(0, 280)
      : "";
  const rawTone = typeof req.body?.tone === "string" ? req.body.tone.trim().toLowerCase() : "";
  const tone: ScheduledBannerTone = ALLOWED_TONES.has(rawTone as ScheduledBannerTone)
    ? (rawTone as ScheduledBannerTone)
    : "maintenance";
  const enabled = req.body?.enabled !== false;
  const startsAt = parseIso(req.body?.startsAt);
  const endsAt = parseIso(req.body?.endsAt);

  if (!title) {
    res.status(400).json({ error: "Banner title is required." });
    return;
  }
  if (!endsAt) {
    res.status(400).json({ error: "A valid countdown end time is required." });
    return;
  }
  if (startsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    res.status(400).json({ error: "End time must be after start time." });
    return;
  }

  const banner: ScheduledEventBannerRecord = {
    id: `eb_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
    enabled,
    title,
    message,
    tone,
    startsAt,
    endsAt,
    updatedAt: new Date().toISOString(),
  };

  await saveBanner(banner);
  emitFleetEvent("cloud_broadcast", `Scheduled Banner · ${title}`);
  res.json({
    banner,
    isLiveNow: isScheduledBannerVisibleNow(banner),
  });
});

router.delete("/admin/event-banner", requireAdmin, async (_req, res): Promise<void> => {
  await saveBanner(null);
  res.json({ success: true });
});

export default router;
