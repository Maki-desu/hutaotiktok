import {
  detectSupportedClipboardLink,
  type DetectedPlatform,
} from "@/lib/clipboard-link";

export type BatchPlatform = DetectedPlatform;
export type BatchItemStatus = "queued" | "downloading" | "done" | "error";

export interface BatchQueueItem {
  id: string;
  url: string;
  platform: BatchPlatform;
  platformLabel: string;
  status: BatchItemStatus;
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
    return compact.length > 52 ? `${compact.slice(0, 49)}…` : compact;
  } catch {
    return url.length > 52 ? `${url.slice(0, 49)}…` : url;
  }
}
