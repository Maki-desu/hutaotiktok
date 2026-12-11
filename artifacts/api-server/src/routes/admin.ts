import { Router, type IRouter } from "express";
import { eq, sql } from "drizzle-orm";
import { db, adminSettingsTable } from "@workspace/db";
import {
  AdminLoginBody,
  UpdateAdminSettingsBody,
} from "@workspace/api-zod";
import {
  requireAdmin,
  createAdminToken,
  hasConfiguredAdminCredentials,
  isValidAdminAppKey,
} from "../middlewares/admin";
import { logger } from "../lib/logger";

const router: IRouter = Router();

router.post("/admin/login", async (req, res): Promise<void> => {
  const parsed = AdminLoginBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request" });
    return;
  }

  if (!hasConfiguredAdminCredentials()) {
    res.status(503).json({
      error:
        "Admin login is not configured on the server. Set ADMIN_PASSWORD or ADMIN_APP_KEY in your Render environment variables.",
    });
    return;
  }

  if (!isValidAdminAppKey(parsed.data.password)) {
    res.status(401).json({ error: "Invalid password" });
    return;
  }

  res.json({ token: createAdminToken(), success: true });
});

export const ALLOWED_DOWNLOADER_PLATFORM_IDS = new Set([
  "tiktok",
  "facebook",
  "youtube",
  "spotify",
  "twitter",
  "pinterest",
  "instagram",
  "reddit",
  "threads",
  "terabox",
]);

export interface SanitizedWebSponsorAd {
  id: string;
  title: string;
  subtitle?: string;
  mediaType: "image" | "video";
  mediaUrl: string;
  ctaLabel?: string;
  clickUrl?: string;
  durationSeconds?: number;
  enabled: boolean;
}

export type SanitizedWebAdMode = "both" | "sponsors" | "network";

export const WEB_AD_MIN_ALLOWED_SECONDS = 10;
export const WEB_AD_MAX_ALLOWED_SECONDS = 30;
const ALLOWED_WEB_AD_MODES = new Set<SanitizedWebAdMode>(["both", "sponsors", "network"]);

export function sanitizeSafeWebUrl(
  raw: unknown,
  options?: { allowRelativeUploads?: boolean },
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u0020\u007f]/.test(trimmed) || trimmed.startsWith("//")) {
    return null;
  }
  if (options?.allowRelativeUploads && trimmed.startsWith("/api/uploads/")) {
    return trimmed.slice(0, 500);
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      parsed.username ||
      parsed.password ||
      !parsed.hostname
    ) {
      return null;
    }
    return parsed.toString().slice(0, 1000);
  } catch {
    return null;
  }
}

export function clampWebAdSeconds(value: unknown, fallback: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(
    WEB_AD_MIN_ALLOWED_SECONDS,
    Math.min(WEB_AD_MAX_ALLOWED_SECONDS, Math.round(num)),
  );
}

export function sanitizeWebAdMode(value: unknown): SanitizedWebAdMode {
  if (typeof value === "string" && ALLOWED_WEB_AD_MODES.has(value as SanitizedWebAdMode)) {
    return value as SanitizedWebAdMode;
  }
  return "both";
}

export function sanitizeWebSponsorAds(input: unknown): SanitizedWebSponsorAd[] {
  if (!Array.isArray(input)) return [];
  const result: SanitizedWebSponsorAd[] = [];
  const seenIds = new Set<string>();
  for (const item of input.slice(0, 20)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const raw = item as Record<string, unknown>;
    const rawId = typeof raw.id === "string" ? raw.id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48) : "";
    const id = rawId || `ad_${result.length + 1}`;
    if (seenIds.has(id)) continue;

    const title =
      typeof raw.title === "string"
        ? raw.title.replace(/[\r\n\t]+/g, " ").trim().slice(0, 80)
        : "";
    const mediaType = raw.mediaType === "video" ? "video" : "image";
    const mediaUrl = sanitizeSafeWebUrl(raw.mediaUrl, { allowRelativeUploads: true });
    if (!title || !mediaUrl) continue;

    const subtitle =
      typeof raw.subtitle === "string"
        ? raw.subtitle.replace(/[\r\n\t]+/g, " ").trim().slice(0, 160)
        : "";
    const ctaLabel =
      typeof raw.ctaLabel === "string"
        ? raw.ctaLabel.replace(/[\r\n\t]+/g, " ").trim().slice(0, 40)
        : "";
    const clickUrl = sanitizeSafeWebUrl(raw.clickUrl) ?? undefined;
    const durationSeconds =
      raw.durationSeconds !== undefined && raw.durationSeconds !== null
        ? clampWebAdSeconds(raw.durationSeconds, 15)
        : undefined;

    seenIds.add(id);
    result.push({
      id,
      title,
      ...(subtitle ? { subtitle } : {}),
      mediaType,
      mediaUrl,
      ...(ctaLabel ? { ctaLabel } : {}),
      ...(clickUrl ? { clickUrl } : {}),
      ...(durationSeconds !== undefined ? { durationSeconds } : {}),
      enabled: raw.enabled !== false,
    });
  }
  return result;
}

export function parseWebSponsorAds(raw: unknown): SanitizedWebSponsorAd[] {
  if (typeof raw === "string") {
    try {
      return sanitizeWebSponsorAds(JSON.parse(raw));
    } catch {
      return [];
    }
  }
  return sanitizeWebSponsorAds(raw);
}

export function sanitizeUnavailableDownloaders(input: unknown): Record<string, string> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }
  const clean: Record<string, string> = {};
  for (const [key, rawValue] of Object.entries(input as Record<string, unknown>)) {
    const normalizedKey = key.trim().toLowerCase();
    if (!ALLOWED_DOWNLOADER_PLATFORM_IDS.has(normalizedKey)) continue;
    if (typeof rawValue !== "string") continue;
    const trimmed = rawValue.replace(/[\r\n\t]+/g, " ").trim().slice(0, 60);
    if (!trimmed) continue;
    clean[normalizedKey] = trimmed;
  }
  return clean;
}

export function parseUnavailableDownloaders(raw: unknown): Record<string, string> {
  if (typeof raw === "string") {
    try {
      return sanitizeUnavailableDownloaders(JSON.parse(raw));
    } catch {
      return {};
    }
  }
  return sanitizeUnavailableDownloaders(raw);
}

export interface SanitizedDownloaderNote {
  enabled: boolean;
  text: string;
}

export const DOWNLOADER_NOTE_MAX_LENGTH = 400;

export function sanitizeDownloaderNotes(
  input: unknown,
): Record<string, SanitizedDownloaderNote> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }
  const clean: Record<string, SanitizedDownloaderNote> = {};
  for (const [key, rawValue] of Object.entries(input as Record<string, unknown>)) {
    const normalizedKey = key.trim().toLowerCase();
    if (!ALLOWED_DOWNLOADER_PLATFORM_IDS.has(normalizedKey)) continue;
    if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue)) continue;
    const rawObj = rawValue as Record<string, unknown>;
    if (typeof rawObj.text !== "string") continue;
    const normalizedText = rawObj.text
      .replace(/\r\n?/g, "\n")
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, DOWNLOADER_NOTE_MAX_LENGTH);
    if (!normalizedText) continue;
    clean[normalizedKey] = {
      enabled: rawObj.enabled === true,
      text: normalizedText,
    };
  }
  return clean;
}

export function parseDownloaderNotes(
  raw: unknown,
): Record<string, SanitizedDownloaderNote> {
  if (typeof raw === "string") {
    try {
      return sanitizeDownloaderNotes(JSON.parse(raw));
    } catch {
      return {};
    }
  }
  return sanitizeDownloaderNotes(raw);
}

let adminSettingsColumnsEnsured = false;
let adminSettingsColumnsPromise: Promise<void> | null = null;

export async function ensureAdminSettingsWebColumns(): Promise<void> {
  if (adminSettingsColumnsEnsured) return;
  if (adminSettingsColumnsPromise) return adminSettingsColumnsPromise;

  adminSettingsColumnsPromise = (async () => {
    try {
      if (typeof db?.execute !== "function") {
        adminSettingsColumnsEnsured = true;
        return;
      }
      await db.execute(sql`
        ALTER TABLE admin_settings
          ADD COLUMN IF NOT EXISTS unavailable_downloaders text NOT NULL DEFAULT '{}',
          ADD COLUMN IF NOT EXISTS downloader_notes text NOT NULL DEFAULT '{}',
          ADD COLUMN IF NOT EXISTS web_app_download_url text,
          ADD COLUMN IF NOT EXISTS web_ads_enabled boolean NOT NULL DEFAULT true,
          ADD COLUMN IF NOT EXISTS web_ad_min_seconds integer NOT NULL DEFAULT 10,
          ADD COLUMN IF NOT EXISTS web_ad_max_seconds integer NOT NULL DEFAULT 30,
          ADD COLUMN IF NOT EXISTS web_ad_network_url text,
          ADD COLUMN IF NOT EXISTS web_ad_mode text NOT NULL DEFAULT 'both',
          ADD COLUMN IF NOT EXISTS web_sponsor_ads text NOT NULL DEFAULT '[]'
      `);
      adminSettingsColumnsEnsured = true;
    } catch (err) {
      logger.warn({ err }, "Could not ensure admin_settings web edition columns");
    } finally {
      adminSettingsColumnsPromise = null;
    }
  })();

  return adminSettingsColumnsPromise;
}

async function getOrCreateSettings() {
  await ensureAdminSettingsWebColumns();
  const existing = await db.select().from(adminSettingsTable).limit(1);
  if (existing.length > 0) return existing[0];
  const [created] = await db.insert(adminSettingsTable).values({
    siteTitle: "HutaoTik",
    footerText: "Powered by Makisensei",
    downloadsEnabled: true,
    alertsEnabled: true,
    historyEnabled: true,
    showcaseEnabled: true,
    maxShowcasePins: 3,
    adminName: "Admin",
    youtubeEnabled: true,
    facebookEnabled: true,
    analyzeEnabled: true,
    unavailableDownloaders: "{}",
    downloaderNotes: "{}",
    webAppDownloadUrl: null,
    webAdsEnabled: true,
    webAdMinSeconds: 10,
    webAdMaxSeconds: 30,
    webAdNetworkUrl: null,
    webAdMode: "both",
    webSponsorAds: "[]",
  }).returning();
  return created;
}

function serializeAdminSettingsResponse(settings: typeof adminSettingsTable.$inferSelect) {
  const minSeconds = clampWebAdSeconds(settings.webAdMinSeconds, 10);
  const maxSeconds = Math.max(minSeconds, clampWebAdSeconds(settings.webAdMaxSeconds, 30));
  return {
    ...settings,
    unavailableDownloaders: parseUnavailableDownloaders(settings.unavailableDownloaders),
    downloaderNotes: parseDownloaderNotes(settings.downloaderNotes),
    webAppDownloadUrl: sanitizeSafeWebUrl(settings.webAppDownloadUrl) ?? null,
    webAdsEnabled: settings.webAdsEnabled !== false,
    webAdMinSeconds: minSeconds,
    webAdMaxSeconds: maxSeconds,
    webAdNetworkUrl: sanitizeSafeWebUrl(settings.webAdNetworkUrl) ?? null,
    webAdMode: sanitizeWebAdMode(settings.webAdMode),
    webSponsorAds: parseWebSponsorAds(settings.webSponsorAds),
  };
}

const PUBLIC_SETTINGS_TTL_MS = 15_000;
let cachedPublicSettings: { expiresAt: number; payload: Record<string, unknown> } | null = null;

export function invalidatePublicSettingsCache(): void {
  cachedPublicSettings = null;
}

router.get("/admin/settings", requireAdmin, async (_req, res): Promise<void> => {
  const settings = await getOrCreateSettings();
  res.json(serializeAdminSettingsResponse(settings));
});

router.put("/admin/settings", requireAdmin, async (req, res): Promise<void> => {
  const parsed = UpdateAdminSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const settings = await getOrCreateSettings();
  const {
    unavailableDownloaders,
    downloaderNotes,
    webAppDownloadUrl,
    webAdsEnabled,
    webAdMinSeconds,
    webAdMaxSeconds,
    webAdNetworkUrl,
    webAdMode,
    webSponsorAds,
    ...rest
  } = parsed.data;

  // Validate explicitly provided URLs so bad protocols return a clear 400 error
  let nextAppDownloadUrl: string | null | undefined = undefined;
  if (webAppDownloadUrl !== undefined) {
    if (webAppDownloadUrl === null || webAppDownloadUrl.trim() === "") {
      nextAppDownloadUrl = null;
    } else {
      const clean = sanitizeSafeWebUrl(webAppDownloadUrl);
      if (!clean) {
        res.status(400).json({ error: "Custom App Download URL must be a valid http(s) link." });
        return;
      }
      nextAppDownloadUrl = clean;
    }
  }

  let nextAdNetworkUrl: string | null | undefined = undefined;
  if (webAdNetworkUrl !== undefined) {
    if (webAdNetworkUrl === null || webAdNetworkUrl.trim() === "") {
      nextAdNetworkUrl = null;
    } else {
      const clean = sanitizeSafeWebUrl(webAdNetworkUrl);
      if (!clean) {
        res.status(400).json({ error: "Ad Network Embed URL must be a valid http(s) link." });
        return;
      }
      nextAdNetworkUrl = clean;
    }
  }

  const currentMin = clampWebAdSeconds(settings.webAdMinSeconds, 10);
  const currentMax = Math.max(currentMin, clampWebAdSeconds(settings.webAdMaxSeconds, 30));
  const resolvedMin =
    webAdMinSeconds !== undefined ? clampWebAdSeconds(webAdMinSeconds, currentMin) : currentMin;
  const resolvedMax = Math.max(
    resolvedMin,
    webAdMaxSeconds !== undefined ? clampWebAdSeconds(webAdMaxSeconds, currentMax) : currentMax,
  );

  const updateValues: Partial<typeof adminSettingsTable.$inferInsert> = {
    ...rest,
    ...(unavailableDownloaders !== undefined
      ? { unavailableDownloaders: JSON.stringify(sanitizeUnavailableDownloaders(unavailableDownloaders)) }
      : {}),
    ...(downloaderNotes !== undefined
      ? { downloaderNotes: JSON.stringify(sanitizeDownloaderNotes(downloaderNotes)) }
      : {}),
    ...(nextAppDownloadUrl !== undefined ? { webAppDownloadUrl: nextAppDownloadUrl } : {}),
    ...(typeof webAdsEnabled === "boolean" ? { webAdsEnabled } : {}),
    ...(webAdMinSeconds !== undefined || webAdMaxSeconds !== undefined
      ? { webAdMinSeconds: resolvedMin, webAdMaxSeconds: resolvedMax }
      : {}),
    ...(nextAdNetworkUrl !== undefined ? { webAdNetworkUrl: nextAdNetworkUrl } : {}),
    ...(webAdMode !== undefined ? { webAdMode: sanitizeWebAdMode(webAdMode) } : {}),
    ...(webSponsorAds !== undefined
      ? { webSponsorAds: JSON.stringify(sanitizeWebSponsorAds(webSponsorAds)) }
      : {}),
  };

  const [updated] = await db
    .update(adminSettingsTable)
    .set(updateValues)
    .where(eq(adminSettingsTable.id, settings.id))
    .returning();

  cachedPublicSettings = null;
  res.json(serializeAdminSettingsResponse(updated));
});

router.get("/admin/settings/public", async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "public, max-age=10, stale-while-revalidate=30");
  const now = Date.now();
  if (cachedPublicSettings && cachedPublicSettings.expiresAt > now) {
    res.json(cachedPublicSettings.payload);
    return;
  }

  const settings = await getOrCreateSettings();
  const serialized = serializeAdminSettingsResponse(settings);
  const payload = {
    logoUrl: serialized.logoUrl ?? null,
    bannerUrl: serialized.bannerUrl ?? null,
    tiktokProfileUrl: serialized.tiktokProfileUrl ?? null,
    tiktokAvatarUrl: serialized.tiktokAvatarUrl ?? null,
    siteTitle: serialized.siteTitle,
    footerText: serialized.footerText,
    downloadsEnabled: serialized.downloadsEnabled,
    alertsEnabled: serialized.alertsEnabled,
    historyEnabled: serialized.historyEnabled,
    showcaseEnabled: serialized.showcaseEnabled,
    adminName: serialized.adminName,
    youtubeEnabled: serialized.youtubeEnabled,
    facebookEnabled: serialized.facebookEnabled,
    analyzeEnabled: serialized.analyzeEnabled,
    unavailableDownloaders: serialized.unavailableDownloaders,
    downloaderNotes: serialized.downloaderNotes,
    webAppDownloadUrl: serialized.webAppDownloadUrl,
    webAdsEnabled: serialized.webAdsEnabled,
    webAdMinSeconds: serialized.webAdMinSeconds,
    webAdMaxSeconds: serialized.webAdMaxSeconds,
    webAdNetworkUrl: serialized.webAdNetworkUrl,
    webAdMode: serialized.webAdMode,
    webSponsorAds: serialized.webSponsorAds,
  };
  cachedPublicSettings = { expiresAt: now + PUBLIC_SETTINGS_TTL_MS, payload };
  res.json(payload);
});

export default router;
