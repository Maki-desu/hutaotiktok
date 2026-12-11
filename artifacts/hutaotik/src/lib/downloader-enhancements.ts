import { getLocalHistory, type LocalHistoryRecord } from "./local-history";

export const FILENAME_TEMPLATE_STORAGE_KEY = "hutaotik-filename-template-v1";
export const FILENAME_TEMPLATE_ENABLED_KEY = "hutaotik-filename-template-enabled-v1";
export const DEFAULT_FILENAME_TEMPLATE = "{creator} - {title}";

export const FILENAME_TEMPLATE_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  template: string;
  example: string;
}> = [
  {
    id: "creator-title",
    label: "Creator - Title",
    template: "{creator} - {title}",
    example: "cyrene - Starlight Edit.mp4",
  },
  {
    id: "platform-date-id",
    label: "Platform_Date_ID",
    template: "{platform}_{date}_{id}",
    example: "tiktok_2026-12-11_741928.mp4",
  },
  {
    id: "title-quality",
    label: "Title (Quality)",
    template: "{title} ({quality})",
    example: "Starlight Edit (HD).mp4",
  },
  {
    id: "clean-title",
    label: "Clean Title Only",
    template: "{title}",
    example: "Starlight Edit.mp4",
  },
];

export interface FilenameTemplateContext {
  title?: string | null;
  creator?: string | null;
  platform?: string | null;
  quality?: string | null;
  id?: string | null;
  date?: Date;
}

export function sanitizeFilenameSegment(raw: string, maxLen = 72): string {
  return raw
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function loadFilenameTemplatePreference(): { enabled: boolean; template: string } {
  try {
    const enabled = localStorage.getItem(FILENAME_TEMPLATE_ENABLED_KEY) === "true";
    const stored = localStorage.getItem(FILENAME_TEMPLATE_STORAGE_KEY)?.trim();
    return {
      enabled,
      template: stored && stored.length > 0 ? stored.slice(0, 120) : DEFAULT_FILENAME_TEMPLATE,
    };
  } catch {
    return { enabled: false, template: DEFAULT_FILENAME_TEMPLATE };
  }
}

export function saveFilenameTemplatePreference(enabled: boolean, template: string): {
  enabled: boolean;
  template: string;
} {
  const cleanTemplate = template.trim().slice(0, 120) || DEFAULT_FILENAME_TEMPLATE;
  try {
    localStorage.setItem(FILENAME_TEMPLATE_ENABLED_KEY, String(Boolean(enabled)));
    localStorage.setItem(FILENAME_TEMPLATE_STORAGE_KEY, cleanTemplate);
  } catch {
    /* ignore quota errors */
  }
  return { enabled: Boolean(enabled), template: cleanTemplate };
}

export function formatFilenameFromTemplate(
  template: string,
  ctx: FilenameTemplateContext,
  extension: string,
): string {
  const ext = extension.replace(/^\.+/, "").replace(/[^a-z0-9]/gi, "").toLowerCase() || "mp4";
  const now = ctx.date ?? new Date();
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  const tokens: Record<string, string> = {
    title: sanitizeFilenameSegment(ctx.title || "HutaoTik Media", 64) || "HutaoTik Media",
    creator: sanitizeFilenameSegment((ctx.creator || "creator").replace(/^@+/, ""), 36) || "creator",
    platform: sanitizeFilenameSegment(ctx.platform || "media", 20).toLowerCase() || "media",
    quality: sanitizeFilenameSegment(ctx.quality || "HD", 18) || "HD",
    id: sanitizeFilenameSegment(ctx.id || String(now.getTime()).slice(-6), 24) || "clip",
    date: dateStr,
  };

  const rendered = (template || DEFAULT_FILENAME_TEMPLATE).replace(
    /\{(title|creator|platform|quality|id|date)\}/gi,
    (_, key: string) => tokens[key.toLowerCase()] ?? "",
  );

  const safeBase =
    sanitizeFilenameSegment(rendered, 110).replace(/^[\s._-]+|[\s._-]+$/g, "") ||
    tokens.title;

  return `${safeBase}.${ext}`;
}

export function resolveDownloadFilename(
  defaultFilename: string,
  ctx: FilenameTemplateContext,
  extension: string,
): string {
  const pref = loadFilenameTemplatePreference();
  if (!pref.enabled) return defaultFilename;
  return formatFilenameFromTemplate(pref.template, ctx, extension);
}

/* ── Optional Clip Trim Timestamp Helpers ─────────────────────────────────── */

export interface ClipTrimSelection {
  enabled: boolean;
  startInput: string;
  endInput: string;
}

export function parseTimestampToSeconds(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : null;
  }

  const parts = trimmed.split(":");
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;

  if (nums.length === 2) {
    const [m, s] = nums;
    if (s >= 60) return null;
    return Math.round((m * 60 + s) * 100) / 100;
  }
  const [h, m, s] = nums;
  if (m >= 60 || s >= 60) return null;
  return Math.round((h * 3600 + m * 60 + s) * 100) / 100;
}

export function formatSecondsAsTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function validateClipTrimSelection(
  trim: ClipTrimSelection,
  maxDurationSec?: number,
): {
  valid: boolean;
  active: boolean;
  startSec: number | null;
  endSec: number | null;
  error: string | null;
} {
  if (!trim.enabled) {
    return { valid: true, active: false, startSec: null, endSec: null, error: null };
  }
  const hasStart = trim.startInput.trim().length > 0;
  const hasEnd = trim.endInput.trim().length > 0;
  if (!hasStart && !hasEnd) {
    return { valid: true, active: false, startSec: null, endSec: null, error: null };
  }

  const startSec = hasStart ? parseTimestampToSeconds(trim.startInput) : 0;
  const endSec = hasEnd ? parseTimestampToSeconds(trim.endInput) : null;

  if (hasStart && startSec === null) {
    return { valid: false, active: false, startSec: null, endSec: null, error: "Use mm:ss or seconds for Start." };
  }
  if (hasEnd && endSec === null) {
    return { valid: false, active: false, startSec: null, endSec: null, error: "Use mm:ss or seconds for End." };
  }
  if (endSec !== null && startSec !== null && endSec <= startSec) {
    return { valid: false, active: false, startSec, endSec, error: "End time must be after Start time." };
  }
  if (maxDurationSec && maxDurationSec > 0 && startSec !== null && startSec >= maxDurationSec) {
    return {
      valid: false,
      active: false,
      startSec,
      endSec,
      error: `Start time must be under ${formatSecondsAsTimestamp(maxDurationSec)}.`,
    };
  }

  return { valid: true, active: true, startSec: startSec ?? 0, endSec, error: null };
}

/* ── Duplicate Download Detection ─────────────────────────────────────────── */

export function normalizeMediaLinkForDuplicateCheck(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
    // Keep essential identity query params (like YouTube ?v=), strip tracking noise (utm_*, si, is_from_webapp, etc.)
    const keepParams = new URLSearchParams();
    for (const [k, v] of parsed.searchParams.entries()) {
      const lower = k.toLowerCase();
      if (lower === "v" || lower === "list" || lower === "id") {
        keepParams.set(lower, v);
      }
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    const qs = keepParams.toString();
    return `${host}${cleanPath}${qs ? `?${qs}` : ""}`.toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
}

export function findDuplicateDownloadInHistory(
  rawUrl: string,
  historyRecords?: readonly LocalHistoryRecord[],
): LocalHistoryRecord | null {
  const target = normalizeMediaLinkForDuplicateCheck(rawUrl);
  if (!target || target.length < 8) return null;
  const records = historyRecords ?? getLocalHistory();
  for (const record of records) {
    if (!record.sourceUrl) continue;
    if (normalizeMediaLinkForDuplicateCheck(record.sourceUrl) === target) {
      return record;
    }
  }
  return null;
}

/* ── Caption + Hashtag Extractor & Client-Side SRT Generator ─────────────── */

export function extractHashtagsFromText(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  return Array.from(new Set(matches));
}

export function buildCaptionAndHashtagsClipboardText(
  title: string,
  creator?: string | null,
): { fullText: string; hashtags: string[] } {
  const cleanTitle = (title || "").trim();
  const hashtags = extractHashtagsFromText(cleanTitle);
  const fullText = creator ? `${cleanTitle}\n— ${creator}` : cleanTitle;
  return { fullText: fullText.trim(), hashtags };
}

export function generateCaptionSubtitleFile(
  caption: string,
  durationSec = 15,
  format: "srt" | "vtt" = "srt",
): string {
  const clean = (caption || "No caption text").replace(/\r\n?/g, "\n").trim();
  const safeDur = Math.max(3, Math.min(3600, Math.round(durationSec || 15)));
  const fmtTime = (sec: number, sep: "," | ".") => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}${sep}000`;
  };
  if (format === "vtt") {
    return `WEBVTT\n\n00:00:00.000 --> ${fmtTime(safeDur, ".")}\n${clean}\n`;
  }
  return `1\n00:00:00,000 --> ${fmtTime(safeDur, ",")}\n${clean}\n`;
}
