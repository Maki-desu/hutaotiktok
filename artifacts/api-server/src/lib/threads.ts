import { promisify } from "util";
import { createWriteStream, unlink, stat } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { logger } from "./logger";
import { execYtDlp, getYtDlpFfmpegArgs, resolveFfmpegPath } from "./media-tools";
import { raceFirstTruthy, type DirectStreamResult } from "./stream-helpers";
import {
  extractFirstHttpUrl,
  inferMimeTypeFromExtension,
  isSafeDisplayThumbnailUrl,
  parseSafeHttpUrl,
  safeFetchWithRedirectAllowlist,
} from "./url-safety";

const unlinkAsync = promisify(unlink);
const statAsync = promisify(stat);

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const THREADS_HOSTS = new Set([
  "threads.net",
  "www.threads.net",
  "threads.com",
  "www.threads.com",
]);

const THREADS_MEDIA_SUFFIXES = [
  "cdninstagram.com",
  "fbcdn.net",
  "threads.net",
  "threads.com",
] as const;

export interface ThreadsInfo {
  id: string;
  title: string;
  thumbnail: string | null;
  channelName: string;
  duration: number;
  height: number | null;
  mediaType: "video" | "image";
  canonicalUrl?: string;
}

interface CachedThreadsEntry {
  expiresAt: number;
  info: ThreadsInfo;
  directMediaUrl: string | null;
  resolvedUrl: string;
}

const CACHE_TTL_MS = 300_000;
const MAX_CACHE_ENTRIES = 100;
const threadsCache = new Map<string, CachedThreadsEntry>();
const threadsInFlight = new Map<string, Promise<CachedThreadsEntry | null>>();

function setThreadsCacheEntry(key: string, entry: CachedThreadsEntry): void {
  const now = Date.now();
  for (const [k, existing] of threadsCache) {
    if (existing.expiresAt <= now) threadsCache.delete(k);
  }
  while (threadsCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = threadsCache.keys().next().value;
    if (oldestKey === undefined) break;
    threadsCache.delete(oldestKey);
  }
  threadsCache.set(key, entry);
}

export function isThreadsUrl(input: string): boolean {
  const parsed = parseSafeHttpUrl(input, THREADS_HOSTS);
  if (!parsed) return false;
  return /\/(?:@[^/]+\/post\/|t\/|post\/)[A-Za-z0-9_-]+/i.test(parsed.pathname);
}

function extractPostId(url: string): string {
  const match = url.match(/\/(?:post|t)\/([A-Za-z0-9_-]+)/i);
  return match?.[1] ?? `threads-${Date.now()}`;
}

function extractAuthorHandle(url: string): string {
  const match = url.match(/\/(@[A-Za-z0-9._]+)/);
  return match?.[1] ?? "Threads";
}

function decodeJsonEscapedUrl(raw: string): string {
  return raw
    .replace(/\\u0026/gi, "&")
    .replace(/\\u002F/gi, "/")
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&")
    .trim();
}

function decodeMetaText(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function extractMetaContent(html: string, propertyOrName: string): string | null {
  const escaped = propertyOrName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`, "i"),
  ];
  for (const regex of patterns) {
    const match = html.match(regex);
    if (match?.[1]) return decodeMetaText(match[1]);
  }
  return null;
}

function extractBestVideoUrlFromHtml(html: string): string | null {
  const ogVideo =
    extractMetaContent(html, "og:video:secure_url") ??
    extractMetaContent(html, "og:video");
  if (ogVideo) {
    const safeOg = parseSafeHttpUrl(ogVideo, undefined, THREADS_MEDIA_SUFFIXES);
    if (safeOg) return safeOg.toString();
  }

  // Look inside embedded Relay / JSON payloads for video_versions MP4 URLs
  const videoVersionsBlock = html.match(/"video_versions"\s*:\s*\[([^\]]+)\]/i);
  if (videoVersionsBlock?.[1]) {
    const urlMatches = [...videoVersionsBlock[1].matchAll(/"url"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/gi)];
    for (const m of urlMatches) {
      const candidate = decodeJsonEscapedUrl(m[1]);
      const safe = parseSafeHttpUrl(candidate, undefined, THREADS_MEDIA_SUFFIXES);
      if (safe) return safe.toString();
    }
  }

  const mp4Match = html.match(/https?:\\?\/\\?\/[^"'\s<>]+\.mp4[^"'\s<>]*/i);
  if (mp4Match?.[0]) {
    const candidate = decodeJsonEscapedUrl(mp4Match[0]);
    const safe = parseSafeHttpUrl(candidate, undefined, THREADS_MEDIA_SUFFIXES);
    if (safe) return safe.toString();
  }

  return null;
}

function extractBestImageUrlFromHtml(html: string): string | null {
  const imageVersionsBlock = html.match(/"image_versions2"\s*:\s*\{\s*"candidates"\s*:\s*\[([^\]]+)\]/i);
  if (imageVersionsBlock?.[1]) {
    const urlMatches = [...imageVersionsBlock[1].matchAll(/"url"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/gi)];
    for (const m of urlMatches) {
      const candidate = decodeJsonEscapedUrl(m[1]);
      const safe = parseSafeHttpUrl(candidate, undefined, THREADS_MEDIA_SUFFIXES);
      if (safe) return safe.toString();
    }
  }

  const ogImage = extractMetaContent(html, "og:image");
  if (ogImage) {
    const safeOg = parseSafeHttpUrl(ogImage, undefined, THREADS_MEDIA_SUFFIXES);
    if (safeOg) return safeOg.toString();
  }

  return null;
}

function inferImageExtension(url: string, contentType?: string | null): string {
  const ct = (contentType ?? "").toLowerCase();
  if (ct.includes("image/png")) return "png";
  if (ct.includes("image/webp")) return "webp";
  if (ct.includes("image/gif")) return "gif";
  if (ct.includes("image/jpeg")) return "jpg";
  const match = url.match(/\.(png|webp|gif|jpe?g)(?:[?#]|$)/i);
  if (match) {
    const ext = match[1].toLowerCase();
    return ext === "jpeg" ? "jpg" : ext;
  }
  return "jpg";
}

async function resolveThreadsDirect(rawUrl: string): Promise<CachedThreadsEntry | null> {
  const safe = parseSafeHttpUrl(rawUrl, THREADS_HOSTS);
  if (!safe) return null;

  const basePath = safe.pathname.replace(/\/+$/, "");
  const normalizedUrl = `https://www.threads.net${basePath}`;
  const embedUrl = `${normalizedUrl}/embed/`;
  const threadsComUrl = `https://www.threads.com${basePath}`;

  const fetchCandidate = async (
    pageUrl: string,
    signal: AbortSignal,
    timeoutMs: number,
  ): Promise<CachedThreadsEntry | null> => {
    try {
      const { response, finalUrl } = await safeFetchWithRedirectAllowlist(pageUrl, {
        allowedExactHosts: THREADS_HOSTS,
        headers: {
          "User-Agent": BROWSER_USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          "Sec-Fetch-Mode": "navigate",
        },
        timeoutMs,
        signal,
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        return null;
      }

      const html = await response.text();
      if (!html || html.length < 200) return null;

      const videoUrl = extractBestVideoUrlFromHtml(html);
      const imageUrl = extractBestImageUrlFromHtml(html);
      if (!videoUrl && !imageUrl) return null;

      const ogTitle =
        extractMetaContent(html, "og:description") ??
        extractMetaContent(html, "og:title") ??
        "Threads Post";
      const author = extractAuthorHandle(finalUrl) || extractAuthorHandle(normalizedUrl);
      const isVideo = Boolean(videoUrl);
      const thumbnail = isSafeDisplayThumbnailUrl(imageUrl, THREADS_MEDIA_SUFFIXES);

      return {
        expiresAt: Date.now() + CACHE_TTL_MS,
        info: {
          id: extractPostId(normalizedUrl),
          title: ogTitle.slice(0, 140),
          thumbnail,
          channelName: author,
          duration: 0,
          height: null,
          mediaType: isVideo ? "video" : "image",
          canonicalUrl: normalizedUrl,
        },
        directMediaUrl: videoUrl ?? imageUrl,
        resolvedUrl: normalizedUrl,
      };
    } catch (err) {
      logger.debug({ err, pageUrl }, "threads: direct page fetch failed");
      return null;
    }
  };

  // Race embed and canonical threads.net concurrently instead of sequential 14s timeouts
  const primary = await raceFirstTruthy<CachedThreadsEntry>(
    [
      (signal) => fetchCandidate(embedUrl, signal, 6_500),
      (signal) => fetchCandidate(normalizedUrl, signal, 6_500),
    ],
    7_000,
  );
  if (primary) return primary;

  return raceFirstTruthy<CachedThreadsEntry>(
    [(signal) => fetchCandidate(threadsComUrl, signal, 5_500)],
    6_000,
  );
}

async function resolveThreadsViaYtDlp(rawUrl: string): Promise<CachedThreadsEntry | null> {
  const safe = parseSafeHttpUrl(rawUrl, THREADS_HOSTS);
  if (!safe) return null;

  try {
    const { stdout } = await execYtDlp(
      [
        "--dump-single-json",
        "--no-playlist",
        "--no-warnings",
        "--socket-timeout",
        "8",
        "--user-agent",
        BROWSER_USER_AGENT,
        "--",
        safe.toString(),
      ],
      { timeout: 15_000, maxBuffer: 6 * 1024 * 1024 },
    );

    const data = JSON.parse(stdout) as {
      id?: string;
      title?: string;
      description?: string;
      thumbnail?: string;
      uploader?: string;
      channel?: string;
      duration?: number;
      height?: number;
      url?: string;
      ext?: string;
    };

    const isImage = typeof data.ext === "string" && /^(jpe?g|png|webp|gif)$/i.test(data.ext);
    const directMediaUrl =
      typeof data.url === "string" && parseSafeHttpUrl(data.url, undefined, THREADS_MEDIA_SUFFIXES)
        ? data.url
        : null;

    return {
      expiresAt: Date.now() + CACHE_TTL_MS,
      info: {
        id: data.id ?? extractPostId(safe.toString()),
        title: (data.title ?? data.description ?? "").trim().slice(0, 140) || "Threads Post",
        thumbnail: isSafeDisplayThumbnailUrl(data.thumbnail, THREADS_MEDIA_SUFFIXES),
        channelName: data.uploader ?? data.channel ?? extractAuthorHandle(safe.toString()),
        duration: Math.round(data.duration ?? 0),
        height: typeof data.height === "number" && Number.isFinite(data.height) ? data.height : null,
        mediaType: isImage ? "image" : "video",
        canonicalUrl: safe.toString(),
      },
      directMediaUrl,
      resolvedUrl: safe.toString(),
    };
  } catch (err) {
    logger.warn({ err, rawUrl }, "threads: yt-dlp info failed");
    return null;
  }
}

async function resolveThreadsEntry(rawUrl: string): Promise<CachedThreadsEntry | null> {
  const cleaned = extractFirstHttpUrl(rawUrl);
  if (!isThreadsUrl(cleaned)) return null;

  const cached = threadsCache.get(cleaned);
  if (cached && cached.expiresAt > Date.now()) return cached;

  const existing = threadsInFlight.get(cleaned);
  if (existing) return existing;

  const task = (async (): Promise<CachedThreadsEntry | null> => {
    const direct = await resolveThreadsDirect(cleaned);
    if (direct) {
      setThreadsCacheEntry(cleaned, direct);
      return direct;
    }

    const yt = await resolveThreadsViaYtDlp(cleaned);
    if (yt) {
      setThreadsCacheEntry(cleaned, yt);
      return yt;
    }

    return null;
  })();

  threadsInFlight.set(cleaned, task);
  try {
    return await task;
  } finally {
    threadsInFlight.delete(cleaned);
  }
}

export async function fetchThreadsInfo(url: string): Promise<ThreadsInfo | null> {
  const entry = await resolveThreadsEntry(url);
  return entry?.info ?? null;
}

async function downloadDirectMediaToTemp(
  mediaUrl: string,
  expectedType: "video" | "image",
): Promise<{ tmpPath: string; contentType: string; extension: string }> {
  const { response } = await safeFetchWithRedirectAllowlist(mediaUrl, {
    allowedSuffixes: THREADS_MEDIA_SUFFIXES,
    headers: {
      "User-Agent": BROWSER_USER_AGENT,
      Referer: "https://www.threads.net/",
    },
    timeoutMs: 120_000,
  });

  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Threads media server returned HTTP ${response.status}`);
  }

  const ct = (response.headers.get("content-type") ?? "").toLowerCase();
  if (ct.includes("text/html") || ct.includes("application/json")) {
    await response.body.cancel().catch(() => {});
    throw new Error("Threads returned a web page instead of media.");
  }

  const extension =
    expectedType === "image" ? inferImageExtension(mediaUrl, ct) : "mp4";
  const contentType = inferMimeTypeFromExtension(extension);
  const tmpPath = join(
    tmpdir(),
    `th_${Date.now()}_${Math.random().toString(36).slice(2)}.${extension}`,
  );

  try {
    const webStream = response.body as unknown as import("stream/web").ReadableStream;
    await pipeline(Readable.fromWeb(webStream), createWriteStream(tmpPath));
    const fileStats = await statAsync(tmpPath);
    if (fileStats.size === 0) {
      throw new Error("Downloaded Threads file is empty.");
    }
    return { tmpPath, contentType, extension };
  } catch (err) {
    await unlinkAsync(tmpPath).catch(() => {});
    throw err;
  }
}

async function downloadViaYtDlpToTemp(
  postUrl: string,
): Promise<{ tmpPath: string; contentType: string; extension: string }> {
  const safe = parseSafeHttpUrl(postUrl, THREADS_HOSTS);
  if (!safe) throw new Error("Invalid Threads URL.");

  const tmpPath = join(
    tmpdir(),
    `th_yt_${Date.now()}_${Math.random().toString(36).slice(2)}.mp4`,
  );

  try {
    const ffmpegPath = await resolveFfmpegPath();
    await execYtDlp(
      [
        "-f",
        ffmpegPath ? "best[ext=mp4]/bestvideo+bestaudio/best" : "best[ext=mp4]/best",
        ...(ffmpegPath ? [...getYtDlpFfmpegArgs(ffmpegPath), "--merge-output-format", "mp4"] : []),
        "--no-playlist",
        "--concurrent-fragments",
        "4",
        "--no-warnings",
        "--user-agent",
        BROWSER_USER_AGENT,
        "-o",
        tmpPath,
        "--",
        safe.toString(),
      ],
      { timeout: 180_000, maxBuffer: 6 * 1024 * 1024 },
    );

    const fileStats = await statAsync(tmpPath);
    if (fileStats.size === 0) {
      throw new Error("yt-dlp produced an empty file.");
    }
    return { tmpPath, contentType: "video/mp4", extension: "mp4" };
  } catch (err) {
    await unlinkAsync(tmpPath).catch(() => {});
    throw err;
  }
}

export async function openDirectThreadsMediaStream(
  url: string,
  abortController?: AbortController,
): Promise<DirectStreamResult | null> {
  const cleaned = extractFirstHttpUrl(url);
  if (!isThreadsUrl(cleaned)) return null;

  const entry = await resolveThreadsEntry(cleaned);
  if (!entry?.directMediaUrl) return null;

  try {
    const { response } = await safeFetchWithRedirectAllowlist(entry.directMediaUrl, {
      allowedSuffixes: THREADS_MEDIA_SUFFIXES,
      headers: {
        "User-Agent": BROWSER_USER_AGENT,
        Referer: "https://www.threads.net/",
      },
      timeoutMs: 25_000,
      signal: abortController?.signal,
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const ct = (response.headers.get("content-type") ?? "").toLowerCase();
    if (ct.includes("text/html") || ct.includes("application/json")) {
      await response.body.cancel().catch(() => {});
      return null;
    }
    const extension =
      entry.info.mediaType === "image"
        ? inferImageExtension(entry.directMediaUrl, ct)
        : "mp4";
    const contentType = inferMimeTypeFromExtension(extension);
    return { response, contentType, extension };
  } catch (err) {
    logger.debug({ err, url: cleaned }, "threads: direct stream open failed, will fall back");
    return null;
  }
}

export async function downloadThreadsMedia(
  url: string,
): Promise<{ tmpPath: string; contentType: string; extension: string }> {
  const cleaned = extractFirstHttpUrl(url);
  if (!isThreadsUrl(cleaned)) {
    throw new Error("A valid Threads post URL is required.");
  }

  const entry = await resolveThreadsEntry(cleaned);

  if (entry?.directMediaUrl) {
    try {
      return await downloadDirectMediaToTemp(entry.directMediaUrl, entry.info.mediaType);
    } catch (directErr) {
      logger.warn({ err: directErr, url: cleaned }, "threads: direct media download failed, falling back to yt-dlp");
    }
  }

  return downloadViaYtDlpToTemp(entry?.resolvedUrl ?? cleaned);
}
