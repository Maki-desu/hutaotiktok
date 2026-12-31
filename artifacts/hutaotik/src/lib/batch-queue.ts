import {
  detectSupportedClipboardLink,
  type DetectedPlatform,
} from "@/lib/clipboard-link";

export type BatchPlatform = DetectedPlatform;
export type BatchItemStatus = "queued" | "downloading" | "done" | "error";
export type BatchOutputFormat = "mp4" | "mp3";

export interface BatchQueueItem {
  id: string;
  url: string;
  platform: BatchPlatform;
  platformLabel: string;
  status: BatchItemStatus;
  format?: BatchOutputFormat;
  title?: string;
  filename?: string;
  error?: string;
  progress?: number;
  statusText?: string;
}

export interface ExtractedBatchLink {
  url: string;
  platform: BatchPlatform;
  platformLabel: string;
}

export interface ExtractBatchLinksResult {
  items: ExtractedBatchLink[];
  duplicateCount: number;
  unsupportedCount: number;
}

export function isBatchFormatLocked(platform: BatchPlatform): boolean {
  return platform === "spotify" || platform === "terabox";
}

export function getDefaultBatchFormat(
  platform: BatchPlatform,
  preferred: BatchOutputFormat = "mp4",
): BatchOutputFormat {
  if (platform === "spotify") return "mp3";
  if (platform === "terabox") return "mp4";
  return preferred;
}

export function resolveBatchItemFormat(item: Pick<BatchQueueItem, "platform" | "format">): BatchOutputFormat {
  if (item.platform === "spotify") return "mp3";
  if (item.platform === "terabox") return "mp4";
  return item.format === "mp3" ? "mp3" : "mp4";
}

export function applyFormatToBatchItems(
  items: BatchQueueItem[],
  format: BatchOutputFormat,
): BatchQueueItem[] {
  return items.map((item) => {
    if (item.status === "downloading" || item.status === "done" || isBatchFormatLocked(item.platform)) {
      return item;
    }
    return { ...item, format };
  });
}

export function formatBatchPendingSummary(items: ReadonlyArray<BatchQueueItem>): string {
  const pending = items.filter((item) => item.status === "queued" || item.status === "error");
  if (pending.length === 0) return "All items saved";

  let mp4Count = 0;
  let mp3Count = 0;
  let fileCount = 0;

  for (const item of pending) {
    if (item.platform === "terabox") {
      fileCount += 1;
    } else if (resolveBatchItemFormat(item) === "mp3") {
      mp3Count += 1;
    } else {
      mp4Count += 1;
    }
  }

  const parts: string[] = [];
  if (mp4Count > 0) parts.push(`${mp4Count} MP4`);
  if (mp3Count > 0) parts.push(`${mp3Count} MP3`);
  if (fileCount > 0) parts.push(`${fileCount} ${fileCount === 1 ? "file" : "files"}`);

  if (parts.length === 1) {
    if (mp4Count === pending.length) return `Download ${pending.length} as MP4`;
    if (mp3Count === pending.length) return `Download ${pending.length} as MP3`;
    return `Download ${pending.length} ${pending.length === 1 ? "file" : "files"}`;
  }

  return `Download All (${parts.join(" · ")})`;
}

const HTTP_URL_GLOBAL_REGEX = /https?:\/\/[^\s<>"'`]+/gi;

function cleanExtractedUrl(raw: string): string {
  return raw.replace(/[),.;:!?\]}>'"]+$/g, "").trim();
}

export function detectBatchPlatform(
  url: string,
): { platform: BatchPlatform; label: string } | null {
  const detected = detectSupportedClipboardLink(url);
  if (!detected) return null;
  return { platform: detected.platform, label: detected.label };
}

export function extractBatchLinks(
  rawText: string,
  existingUrls?: ReadonlySet<string>,
): ExtractBatchLinksResult {
  const matches = rawText.match(HTTP_URL_GLOBAL_REGEX) ?? [];
  const seen = new Set<string>(existingUrls ? Array.from(existingUrls) : []);
  const items: ExtractedBatchLink[] = [];
  let duplicateCount = 0;
  let unsupportedCount = 0;

  for (const rawMatch of matches) {
    const cleaned = cleanExtractedUrl(rawMatch);
    if (!cleaned) continue;

    let normalized = cleaned;
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        unsupportedCount += 1;
        continue;
      }
      normalized = parsed.toString();
    } catch {
      unsupportedCount += 1;
      continue;
    }

    const detected = detectBatchPlatform(normalized);
    if (!detected) {
      unsupportedCount += 1;
      continue;
    }

    if (seen.has(normalized) || seen.has(cleaned)) {
      duplicateCount += 1;
      continue;
    }

    seen.add(normalized);
    seen.add(cleaned);
    items.push({
      url: normalized,
      platform: detected.platform,
      platformLabel: detected.label,
    });
  }

  return { items, duplicateCount, unsupportedCount };
}

export function formatShortUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    const path = parsed.pathname === "/" ? "" : parsed.pathname;
    const compact = `${host}${path}`;
    return compact.length > 46 ? `${compact.slice(0, 43)}…` : compact;
  } catch {
    return url.length > 46 ? `${url.slice(0, 43)}…` : url;
  }
}

export const BATCH_QUEUE_STORAGE_KEY = "hutaotik_batch_queue_v1";
export const BATCH_DEFAULT_FORMAT_STORAGE_KEY = "taotik_batch_default_format_v1";
const MAX_PERSISTED_BATCH_ITEMS = 60;

export function loadBatchDefaultFormat(): BatchOutputFormat {
  if (typeof window === "undefined" || typeof localStorage === "undefined") return "mp4";
  try {
    return localStorage.getItem(BATCH_DEFAULT_FORMAT_STORAGE_KEY) === "mp3" ? "mp3" : "mp4";
  } catch {
    return "mp4";
  }
}

export function saveBatchDefaultFormat(format: BatchOutputFormat): void {
  if (typeof window === "undefined" || typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(BATCH_DEFAULT_FORMAT_STORAGE_KEY, format);
  } catch {
    /* ignore */
  }
}

export function normalizePersistedBatchQueue(raw: unknown): BatchQueueItem[] {
  if (!Array.isArray(raw)) return [];
  const validStatuses = new Set<BatchItemStatus>(["queued", "downloading", "done", "error"]);
  const seenUrls = new Set<string>();
  const normalized: BatchQueueItem[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Partial<BatchQueueItem>;
    if (typeof item.id !== "string" || !item.id.trim()) continue;
    if (typeof item.url !== "string" || !item.url.trim()) continue;
    if (seenUrls.has(item.url)) continue;

    const detected = detectBatchPlatform(item.url);
    if (!detected) continue;

    const rawStatus: BatchItemStatus =
      typeof item.status === "string" && validStatuses.has(item.status as BatchItemStatus)
        ? (item.status as BatchItemStatus)
        : "queued";
    // Any download interrupted by reload/navigation resumes cleanly as queued.
    const status: BatchItemStatus = rawStatus === "downloading" ? "queued" : rawStatus;

    const format = getDefaultBatchFormat(
      detected.platform,
      item.format === "mp3" ? "mp3" : "mp4",
    );

    seenUrls.add(item.url);
    normalized.push({
      id: item.id,
      url: item.url,
      platform: detected.platform,
      platformLabel:
        typeof item.platformLabel === "string" && item.platformLabel.trim()
          ? item.platformLabel
          : detected.label,
      status,
      format,
      title: typeof item.title === "string" ? item.title : undefined,
      filename: typeof item.filename === "string" ? item.filename : undefined,
      error: status === "error" && typeof item.error === "string" ? item.error : undefined,
      progress: status === "done" ? 100 : undefined,
      statusText: status === "done" ? "Saved" : undefined,
    });

    if (normalized.length >= MAX_PERSISTED_BATCH_ITEMS) break;
  }

  return normalized;
}

export function loadPersistedBatchQueue(): BatchQueueItem[] {
  if (typeof window === "undefined" || typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(BATCH_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    return normalizePersistedBatchQueue(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function savePersistedBatchQueue(items: BatchQueueItem[]): void {
  if (typeof window === "undefined" || typeof localStorage === "undefined") return;
  try {
    if (items.length === 0) {
      localStorage.removeItem(BATCH_QUEUE_STORAGE_KEY);
      return;
    }
    const trimmed = items.slice(0, MAX_PERSISTED_BATCH_ITEMS).map((item) => ({
      ...item,
      status: item.status === "downloading" ? ("queued" as const) : item.status,
      progress: item.status === "done" ? 100 : undefined,
      statusText: item.status === "done" ? "Saved" : undefined,
    }));
    localStorage.setItem(BATCH_QUEUE_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    /* ignore storage quota errors */
  }
}

export function retryFailedBatchItems(items: BatchQueueItem[]): BatchQueueItem[] {
  return items.map((item) =>
    item.status === "error"
      ? {
          ...item,
          status: "queued" as const,
          error: undefined,
          progress: undefined,
          statusText: undefined,
        }
      : item,
  );
}

export function formatFriendlyBatchError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const cleaned = raw.trim();
  if (!cleaned) return "Download failed. Try again or preview the link.";
  if (/unexpected token ['"`]?<|is not valid json|<!doctype/i.test(cleaned)) {
    return "Download service unavailable right now. Check your connection and retry.";
  }
  if (/failed to fetch|networkerror|load failed/i.test(cleaned)) {
    return "Could not reach the download service. Check your connection and retry.";
  }
  return cleaned;
}
