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

export type SnowIntensity = "gentle" | "normal" | "heavy";

export interface SeasonalThemeConfigRecord {
  christmasEnabled: boolean;
  snowIntensity: SnowIntensity;
  updatedAt: string | null;
}

const ALLOWED_INTENSITIES = new Set<SnowIntensity>(["gentle", "normal", "heavy"]);

const DEFAULT_CONFIG: SeasonalThemeConfigRecord = {
  christmasEnabled: false,
  snowIntensity: "normal",
  updatedAt: null,
};

function getMirrorPath(): string {
  return path.resolve(
    process.env.SEASONAL_THEME_MIRROR_FILE ||
      path.join(process.cwd(), "uploads", "seasonal-theme.json"),
  );
}

let tableReady = false;

async function ensureTable(): Promise<boolean> {
  if (tableReady) return true;
  try {
    if (typeof db?.execute !== "function") return false;
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS seasonal_theme_config (
        id text PRIMARY KEY,
        payload text NOT NULL,
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
    tableReady = true;
    return true;
  } catch (err) {
    logger.warn({ err }, "Could not ensure seasonal_theme_config table; using mirror.");
    return false;
  }
}

export function normalizeSnowIntensity(raw: unknown): SnowIntensity {
  if (typeof raw === "string") {
    const lower = raw.trim().toLowerCase();
    if (ALLOWED_INTENSITIES.has(lower as SnowIntensity)) {
      return lower as SnowIntensity;
    }
  }
  return "normal";
}

function normalizeRecord(raw: unknown): SeasonalThemeConfigRecord {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const updatedAt =
    typeof obj.updatedAt === "string" && Number.isFinite(Date.parse(obj.updatedAt))
      ? new Date(Date.parse(obj.updatedAt)).toISOString()
      : null;
  return {
    christmasEnabled: obj.christmasEnabled === true,
    snowIntensity: normalizeSnowIntensity(obj.snowIntensity),
    updatedAt,
  };
}

function readMirror(): SeasonalThemeConfigRecord {
  const filePath = getMirrorPath();
  try {
    if (!fs.existsSync(filePath)) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
      config?: unknown;
    };
    return normalizeRecord(parsed?.config);
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

async function writeMirror(config: SeasonalThemeConfigRecord): Promise<void> {
  const filePath = getMirrorPath();
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await fs.promises.writeFile(
    tempPath,
    JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), config }, null, 2),
    "utf8",
  );
  await fs.promises.rename(tempPath, filePath);
}

async function loadConfig(): Promise<SeasonalThemeConfigRecord> {
  const mirror = readMirror();
  const dbReady = await ensureTable();
  if (!dbReady) return mirror;
  try {
    const res = await db.execute(
      sql`SELECT payload FROM seasonal_theme_config WHERE id = 'primary' LIMIT 1`,
    );
    const rows = Array.isArray(res)
      ? (res as Array<{ payload?: string }>)
      : ((res as unknown as { rows?: Array<{ payload?: string }> }).rows ?? []);
    if (rows[0]?.payload) {
      return normalizeRecord(JSON.parse(rows[0].payload));
    }
    return mirror;
  } catch (err) {
    logger.warn({ err }, "Falling back to mirror while loading seasonal theme config.");
    return mirror;
  }
}

async function saveConfig(config: SeasonalThemeConfigRecord): Promise<void> {
  const dbReady = await ensureTable();
  if (dbReady) {
    try {
      const payload = JSON.stringify(config);
      await db.execute(sql`
        INSERT INTO seasonal_theme_config (id, payload, updated_at)
        VALUES ('primary', ${payload}, NOW())
        ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()
      `);
    } catch (err) {
      logger.warn({ err }, "Could not persist seasonal theme config in DB; saved to mirror.");
    }
  }
  await writeMirror(config);
}

/* ── Public Endpoint ──────────────────────────────────────── */

router.get("/seasonal-theme/active", async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const config = await loadConfig();
  res.json({
    christmasEnabled: config.christmasEnabled,
    snowIntensity: config.snowIntensity,
    updatedAt: config.updatedAt,
    serverTime: new Date().toISOString(),
  });
});

/* ── Admin Endpoints ──────────────────────────────────────── */

router.get("/admin/seasonal-theme", requireAdmin, async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const config = await loadConfig();
  res.json({
    config,
    serverTime: new Date().toISOString(),
  });
});

router.put("/admin/seasonal-theme", requireAdmin, async (req, res): Promise<void> => {
  if (typeof req.body?.christmasEnabled !== "boolean") {
    res.status(400).json({ error: "christmasEnabled must be a boolean." });
    return;
  }
  const snowIntensity = normalizeSnowIntensity(req.body?.snowIntensity);
  const config: SeasonalThemeConfigRecord = {
    christmasEnabled: req.body.christmasEnabled,
    snowIntensity,
    updatedAt: new Date().toISOString(),
  };

  await saveConfig(config);
  emitFleetEvent(
    "cloud_broadcast",
    config.christmasEnabled
      ? `Christmas Theme · Enabled (${snowIntensity})`
      : "Christmas Theme · Disabled",
  );
  res.json({
    config,
    serverTime: new Date().toISOString(),
  });
});

export default router;
