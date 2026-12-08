import { execFile } from "child_process";
import { promisify } from "util";
import { createWriteStream, unlink, stat } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { logger } from "./logger";
import {
  extractFirstHttpUrl,
  inferMimeTypeFromExtension,
  isSafeDisplayThumbnailUrl,
  parseSafeHttpUrl,
  safeFetchWithRedirectAllowlist,
} from "./url-safety";

const execFileAsync = promisify(execFile);
const unlinkAsync = promisify(unlink);
const statAsync = promisify(stat);

const YT_DLP = process.env.YT_DLP_PATH ?? resolve(process.cwd(), "yt-dlp");
const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const REDDIT_API_USER_AGENT = "web:hutaotik.downloader:v1.2 (by /u/hutaotik_app)";

const REDDIT_HOSTS = new Set([
  "reddit.com",
  "www.reddit.com",
  "old.reddit.com",
  "new.reddit.com",
  "m.reddit.com",
  "np.reddit.com",
  "redd.it",
  "v.redd.it",
  "i.redd.it",
]);

const REDDIT_MEDIA_SUFFIXES = [
  "redd.it",
  "reddit.com",
  "redditmedia.com",
  "redditstatic.com",
] as const;

export interface RedditInfo {
  id: string;
  title: string;
  thumbnail: string | null;
  channelName: string;
  duration: number;
  height: number | null;
  mediaType: "video" | "image";
  canonicalUrl?: string;
}

interface CachedRedditEntry {
  expiresAt: number;
  info: RedditInfo;
  directMediaUrl: string | null;
  hasSeparateAudio: boolean;
  resolvedPostUrl: string;
}

const CACHE_TTL_MS = 300_000;
const MAX_CACHE_ENTRIES = 100;
const redditCache = new Map<string, CachedRedditEntry>();
const redditInFlight = new Map<string, Promise<CachedRedditEntry | null>>();

function setRedditCacheEntry(key: string, entry: CachedRedditEntry): void {
  const now = Date.now();
  for (const [k, existing] of redditCache) {
    if (existing.expiresAt <= now) redditCache.delete(k);
  }
  while (redditCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = redditCache.keys().next().value;
    if (oldestKey === undefined) break;
    redditCache.delete(oldestKey);
  }
  redditCache.set(key, entry);
}

export function isRedditUrl(input: string): boolean {
  return parseSafeHttpUrl(input, REDDIT_HOSTS) !== null;
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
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

function extractRedditPostId(url: string): string {
  const commentsMatch = url.match(/\/comments\/([a-z0-9]+)/i);
  if (commentsMatch) return commentsMatch[1];
  const shortMatch = url.match(/redd\.it\/([a-z0-9]+)/i);
  if (shortMatch) return shortMatch[1];
  return `reddit-${Date.now()}`;
}

interface RedditPostData {
  id?: string;
  title?: string;
  author?: string;
  subreddit_name_prefixed?: string;
  permalink?: string;
  url?: string;
  url_overridden_by_dest?: string;
  thumbnail?: string;
  is_video?: boolean;
  secure_media?: {
    reddit_video?: {
      fallback_url?: string;
      height?: number;
      duration?: number;
      has_audio?: boolean;
      is_gif?: boolean;
    };
  } | null;
  media?: {
    reddit_video?: {
      fallback_url?: string;
      height?: number;
      duration?: number;
      has_audio?: boolean;
      is_gif?: boolean;
    };
  } | null;
  preview?: {
    images?: Array<{
      source?: { url?: string; height?: number };
    }>;
    reddit_video_preview?: {
      fallback_url?: string;
      height?: number;
      duration?: number;
      has_audio?: boolean;
      is_gif?: boolean;
    };
  };
  media_metadata?: Record<
    string,
    {
      status?: string;
      e?: string;
      s?: { u?: string; gif?: string; mp4?: string; y?: number };
    }
  >;
  crosspost_parent_list?: RedditPostData[];
}

function extractMediaFromPostData(
  post: RedditPostData,
  fallbackUrl: string,
): CachedRedditEntry | null {
  const effective = post.crosspost_parent_list?.[0] ?? post;
  const redditVideo =
    effective.secure_media?.reddit_video ??
    effective.media?.reddit_video ??
    effective.preview?.reddit_video_preview ??
    post.secure_media?.reddit_video ??
    post.media?.reddit_video;

  const previewSource =
    effective.preview?.images?.[0]?.source?.url ??
    post.preview?.images?.[0]?.source?.url;
  const rawThumb = previewSource
    ? decodeHtmlEntities(previewSource)
    : typeof post.thumbnail === "string" && post.thumbnail.startsWith("https://")
      ? post.thumbnail
      : null;
  const thumbnail = isSafeDisplayThumbnailUrl(rawThumb, REDDIT_MEDIA_SUFFIXES);

  const channelParts = [
    post.subreddit_name_prefixed,
    post.author && post.author !== "[deleted]" ? `u/${post.author}` : null,
  ].filter(Boolean);
  const channelName = channelParts.join(" · ") || "Reddit";
  const title = (post.title ?? "").trim() || "Reddit Post";
  const canonicalUrl = post.permalink
    ? `https://www.reddit.com${post.permalink}`
    : fallbackUrl;

  if (redditVideo?.fallback_url) {
    const decoded = decodeHtmlEntities(redditVideo.fallback_url);
    const safeDirect = parseSafeHttpUrl(decoded, undefined, REDDIT_MEDIA_SUFFIXES);
    if (safeDirect) {
      return {
        expiresAt: Date.now() + CACHE_TTL_MS,
        info: {
          id: post.id ?? extractRedditPostId(canonicalUrl),
          title,
          thumbnail,
          channelName,
          duration: Math.round(redditVideo.duration ?? 0),
          height: typeof redditVideo.height === "number" ? redditVideo.height : null,
          mediaType: "video",
          canonicalUrl,
        },
        directMediaUrl: safeDirect.toString(),
        hasSeparateAudio: redditVideo.is_gif !== true && redditVideo.has_audio !== false,
        resolvedPostUrl: canonicalUrl,
      };
    }
  }

  // Check gallery items (media_metadata)
  const metaMap = effective.media_metadata ?? post.media_metadata;
  if (metaMap && typeof metaMap === "object") {
    for (const item of Object.values(metaMap)) {
      if (item?.status !== "valid" || !item.s) continue;
      const candidate = item.s.mp4 ?? item.s.gif ?? item.s.u;
      if (!candidate) continue;
      const decoded = decodeHtmlEntities(candidate);
      const safeMedia = parseSafeHttpUrl(decoded, undefined, REDDIT_MEDIA_SUFFIXES);
      if (safeMedia) {
        const isVideo = Boolean(item.s.mp4);
        return {
          expiresAt: Date.now() + CACHE_TTL_MS,
          info: {
            id: post.id ?? extractRedditPostId(canonicalUrl),
            title,
            thumbnail: thumbnail ?? (isVideo ? null : isSafeDisplayThumbnailUrl(safeMedia.toString(), REDDIT_MEDIA_SUFFIXES)),
            channelName,
            duration: 0,
            height: typeof item.s.y === "number" ? item.s.y : null,
            mediaType: isVideo ? "video" : "image",
            canonicalUrl,
          },
          directMediaUrl: safeMedia.toString(),
          hasSeparateAudio: false,
          resolvedPostUrl: canonicalUrl,
        };
      }
    }
  }

  // Check direct image / gif post
  const dest = effective.url_overridden_by_dest ?? effective.url ?? post.url_overridden_by_dest ?? post.url;
  if (dest) {
    const decodedDest = decodeHtmlEntities(dest);
    const safeDest = parseSafeHttpUrl(decodedDest, undefined, REDDIT_MEDIA_SUFFIXES);
    if (safeDest && /\.(jpe?g|png|gif|webp)(?:[?#]|$)/i.test(safeDest.pathname)) {
      return {
        expiresAt: Date.now() + CACHE_TTL_MS,
        info: {
          id: post.id ?? extractRedditPostId(canonicalUrl),
          title,
          thumbnail: thumbnail ?? isSafeDisplayThumbnailUrl(safeDest.toString(), REDDIT_MEDIA_SUFFIXES),
          channelName,
          duration: 0,
          height: effective.preview?.images?.[0]?.source?.height ?? null,
          mediaType: "image",
          canonicalUrl,
        },
        directMediaUrl: safeDest.toString(),
        hasSeparateAudio: false,
        resolvedPostUrl: canonicalUrl,
      };
    }
  }

  // Fallback to preview source image if present
  if (thumbnail) {
    return {
      expiresAt: Date.now() + CACHE_TTL_MS,
      info: {
        id: post.id ?? extractRedditPostId(canonicalUrl),
        title,
        thumbnail,
        channelName,
        duration: 0,
        height: effective.preview?.images?.[0]?.source?.height ?? null,
        mediaType: "image",
        canonicalUrl,
      },
      directMediaUrl: thumbnail,
      hasSeparateAudio: false,
      resolvedPostUrl: canonicalUrl,
    };
  }

  return null;
}

async function resolveRedditEntryDirect(rawUrl: string): Promise<CachedRedditEntry | null> {
  const initial = parseSafeHttpUrl(rawUrl, REDDIT_HOSTS);
  if (!initial) return null;

  // Direct i.redd.it image link
  if (initial.hostname.toLowerCase() === "i.redd.it") {
    return {
      expiresAt: Date.now() + CACHE_TTL_MS,
      info: {
        id: extractRedditPostId(initial.toString()),
        title: "Reddit Image",
        thumbnail: isSafeDisplayThumbnailUrl(initial.toString(), REDDIT_MEDIA_SUFFIXES),
        channelName: "Reddit",
        duration: 0,
        height: null,
        mediaType: "image",
        canonicalUrl: initial.toString(),
      },
      directMediaUrl: initial.toString(),
      hasSeparateAudio: false,
      resolvedPostUrl: initial.toString(),
    };
  }

  let canonicalUrl = initial.toString();

  // Resolve short links (redd.it, /s/ share links, v.redd.it)
  const needsResolve =
    initial.hostname.toLowerCase() === "redd.it" ||
    initial.hostname.toLowerCase() === "v.redd.it" ||
    /\/s\/[a-z0-9]+/i.test(initial.pathname);

  if (needsResolve) {
    try {
      const { response, finalUrl } = await safeFetchWithRedirectAllowlist(canonicalUrl, {
        allowedExactHosts: REDDIT_HOSTS,
        headers: { "User-Agent": BROWSER_USER_AGENT },
        timeoutMs: 12_000,
      });
      await response.body?.cancel().catch(() => {});
      canonicalUrl = finalUrl;
    } catch (err) {
      logger.warn({ err, rawUrl }, "reddit: redirect resolution failed");
    }
  }

  const parsedCanonical = parseSafeHttpUrl(canonicalUrl, REDDIT_HOSTS);
  if (!parsedCanonical) return null;

  const cleanPath = parsedCanonical.pathname.replace(/\/+$/, "");
  if (!cleanPath || cleanPath === "/") return null;

  const jsonUrl = `https://www.reddit.com${cleanPath.endsWith(".json") ? cleanPath : `${cleanPath}.json`}?raw_json=1`;

  for (const ua of [REDDIT_API_USER_AGENT, BROWSER_USER_AGENT]) {
    try {
      const { response } = await safeFetchWithRedirectAllowlist(jsonUrl, {
        allowedExactHosts: REDDIT_HOSTS,
        headers: {
          "User-Agent": ua,
          Accept: "application/json",
        },
        timeoutMs: 15_000,
      });
      if (!response.ok) continue;
      const json = (await response.json()) as unknown;
      const listing = Array.isArray(json) ? json[0] : json;
      const postData = (listing as { data?: { children?: Array<{ data?: RedditPostData }> } })
        ?.data?.children?.[0]?.data;
      if (postData) {
        const entry = extractMediaFromPostData(postData, parsedCanonical.toString());
        if (entry) return entry;
      }
    } catch (err) {
      logger.debug({ err, jsonUrl }, "reddit: json fetch attempt failed");
    }
  }

  return null;
}

async function resolveRedditViaYtDlp(rawUrl: string): Promise<CachedRedditEntry | null> {
  const safe = parseSafeHttpUrl(rawUrl, REDDIT_HOSTS);
  if (!safe) return null;

  try {
    const { stdout } = await execFileAsync(
      YT_DLP,
      [
        "--dump-single-json",
        "--no-playlist",
        "--no-warnings",
        "--socket-timeout",
        "12",
        "--user-agent",
        BROWSER_USER_AGENT,
        safe.toString(),
      ],
      { timeout: 22_000, maxBuffer: 6 * 1024 * 1024 },
    );

    const data = JSON.parse(stdout) as {
      id?: string;
      title?: string;
      thumbnail?: string;
      uploader?: string;
      channel?: string;
      duration?: number;
      height?: number;
      url?: string;
      ext?: string;
    };

    const height = typeof data.height === "number" && Number.isFinite(data.height) ? data.height : null;
    const isImage = typeof data.ext === "string" && /^(jpe?g|png|webp|gif)$/i.test(data.ext);
    const directMediaUrl =
      typeof data.url === "string" && parseSafeHttpUrl(data.url, undefined, REDDIT_MEDIA_SUFFIXES)
        ? data.url
        : null;

    return {
      expiresAt: Date.now() + CACHE_TTL_MS,
      info: {
        id: data.id ?? extractRedditPostId(safe.toString()),
        title: (data.title ?? "").trim() || "Reddit Video",
        thumbnail: isSafeDisplayThumbnailUrl(data.thumbnail, REDDIT_MEDIA_SUFFIXES),
        channelName: data.uploader ?? data.channel ?? "Reddit",
        duration: Math.round(data.duration ?? 0),
        height,
        mediaType: isImage ? "image" : "video",
        canonicalUrl: safe.toString(),
      },
      directMediaUrl,
      hasSeparateAudio: true,
      resolvedPostUrl: safe.toString(),
    };
  } catch (err) {
    logger.warn({ err, rawUrl }, "reddit: yt-dlp info failed");
    return null;
  }
}

async function resolveRedditEntry(rawUrl: string): Promise<CachedRedditEntry | null> {
  const cleaned = extractFirstHttpUrl(rawUrl);
  if (!isRedditUrl(cleaned)) return null;

  const cached = redditCache.get(cleaned);
  if (cached && cached.expiresAt > Date.now()) return cached;

  const existing = redditInFlight.get(cleaned);
  if (existing) return existing;

  const task = (async (): Promise<CachedRedditEntry | null> => {
    const direct = await resolveRedditEntryDirect(cleaned);
    if (direct) {
      setRedditCacheEntry(cleaned, direct);
      return direct;
    }

    const yt = await resolveRedditViaYtDlp(cleaned);
    if (yt) {
      setRedditCacheEntry(cleaned, yt);
      return yt;
    }

    return null;
  })();

  redditInFlight.set(cleaned, task);
  try {
    return await task;
  } finally {
    redditInFlight.delete(cleaned);
  }
}

export async function fetchRedditInfo(url: string): Promise<RedditInfo | null> {
  const entry = await resolveRedditEntry(url);
  return entry?.info ?? null;
}

async function downloadDirectMediaToTemp(
  mediaUrl: string,
  expectedType: "video" | "image",
): Promise<{ tmpPath: string; contentType: string; extension: string }> {
  const { response } = await safeFetchWithRedirectAllowlist(mediaUrl, {
    allowedSuffixes: REDDIT_MEDIA_SUFFIXES,
    headers: {
      "User-Agent": BROWSER_USER_AGENT,
      Referer: "https://www.reddit.com/",
    },
    timeoutMs: 120_000,
  });

  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Reddit media server returned HTTP ${response.status}`);
  }

  const ct = (response.headers.get("content-type") ?? "").toLowerCase();
  if (ct.includes("text/html") || ct.includes("application/json")) {
    await response.body.cancel().catch(() => {});
    throw new Error("Reddit returned a web page instead of media.");
  }

  const extension =
    expectedType === "image" ? inferImageExtension(mediaUrl, ct) : "mp4";
  const contentType = inferMimeTypeFromExtension(extension);
  const tmpPath = join(
    tmpdir(),
    `rd_${Date.now()}_${Math.random().toString(36).slice(2)}.${extension}`,
  );

  try {
    const webStream = response.body as unknown as import("stream/web").ReadableStream;
    await pipeline(Readable.fromWeb(webStream), createWriteStream(tmpPath));
    const fileStats = await statAsync(tmpPath);
    if (fileStats.size === 0) {
      throw new Error("Downloaded Reddit file is empty.");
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
  const safe = parseSafeHttpUrl(postUrl, REDDIT_HOSTS);
  if (!safe) throw new Error("Invalid Reddit URL.");

  const tmpPath = join(
    tmpdir(),
    `rd_yt_${Date.now()}_${Math.random().toString(36).slice(2)}.mp4`,
  );

  try {
    await execFileAsync(
      YT_DLP,
      [
        "-f",
        "bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[ext=mp4]/best",
        "--merge-output-format",
        "mp4",
        "--no-playlist",
        "--no-warnings",
        "--user-agent",
        BROWSER_USER_AGENT,
        "-o",
        tmpPath,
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

export async function downloadRedditMedia(
  url: string,
): Promise<{ tmpPath: string; contentType: string; extension: string }> {
  const cleaned = extractFirstHttpUrl(url);
  if (!isRedditUrl(cleaned)) {
    throw new Error("A valid Reddit post URL is required.");
  }

  const entry = await resolveRedditEntry(cleaned);

  if (entry?.info.mediaType === "image" && entry.directMediaUrl) {
    return downloadDirectMediaToTemp(entry.directMediaUrl, "image");
  }

  // For Reddit videos, prefer yt-dlp first so v.redd.it video + audio streams are muxed cleanly
  const targetPostUrl = entry?.resolvedPostUrl ?? cleaned;
  try {
    return await downloadViaYtDlpToTemp(targetPostUrl);
  } catch (ytErr) {
    logger.warn({ err: ytErr, url: targetPostUrl }, "reddit: yt-dlp download failed, trying direct stream");
  }

  if (entry?.directMediaUrl) {
    return downloadDirectMediaToTemp(entry.directMediaUrl, entry.info.mediaType);
  }

  throw new Error("Could not download media from this Reddit post.");
}
