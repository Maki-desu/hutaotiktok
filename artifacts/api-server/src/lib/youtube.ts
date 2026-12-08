import { execFile } from "child_process";
import { promisify } from "util";
import { createReadStream, unlink, stat } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { resolve } from "path";
import { logger } from "./logger";
import { isSafeDisplayThumbnailUrl } from "./url-safety";

const execFileAsync = promisify(execFile);
const unlinkAsync = promisify(unlink);
const statAsync = promisify(stat);

// Use the bundled up-to-date yt-dlp binary
const YT_DLP = process.env.YT_DLP_PATH ?? resolve(process.cwd(), "yt-dlp");
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
]);

export function isYouTubeUrl(input: string): boolean {
  try {
    const url = new URL(input);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      YOUTUBE_HOSTS.has(url.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export interface YouTubeFormat {
  formatStr: string;    // yt-dlp format selector e.g. "18" or "137+140"
  qualityLabel: string;
  needsMux: boolean;    // true = needs temp file muxing
}

export interface YouTubeInfo {
  id: string;
  title: string;
  thumbnail: string | null;
  channelName: string;
  duration: number;
  formats: YouTubeFormat[];
}

interface YtDlpFormat {
  format_id?: string;
  height?: number;
  vcodec?: string;
  acodec?: string;
  ext?: string;
  tbr?: number;
}

interface YtDlpOutput {
  id?: string;
  title?: string;
  thumbnail?: string;
  uploader?: string;
  channel?: string;
  duration?: number;
  formats?: YtDlpFormat[];
}

const YOUTUBE_INFO_CACHE_TTL_MS = 300_000;
const youtubeInfoCache = new Map<string, { expiresAt: number; info: YouTubeInfo }>();
const youtubeInfoInFlight = new Map<string, Promise<YouTubeInfo | null>>();

export async function fetchYouTubeInfo(url: string): Promise<YouTubeInfo | null> {
  if (!isYouTubeUrl(url)) return null;

  const cacheKey = url.trim();
  const cached = youtubeInfoCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.info;

  const existing = youtubeInfoInFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<YouTubeInfo | null> => {
    try {
      const { stdout } = await execFileAsync(
        YT_DLP,
        [
          "--dump-json",
          "--no-playlist",
          "--no-warnings",
          "--no-check-certificates",
          "--extractor-args", "youtube:skip=translated_subs",
          "--socket-timeout", "12",
          url,
        ],
        { timeout: 25_000, maxBuffer: 8 * 1024 * 1024 }
      );

      const data = JSON.parse(stdout) as YtDlpOutput;
      const allFormats = data.formats ?? [];

      // Prefer AAC audio so high-resolution video-only streams can be muxed into MP4.
      const bestAudio = allFormats
        .filter((f) => f.vcodec === "none" && f.acodec?.startsWith("mp4a") && f.ext === "m4a")
        .sort((a, b) => (b.tbr ?? 0) - (a.tbr ?? 0))[0];
      const audioId = bestAudio?.format_id;
      const candidates = allFormats
        .filter((f) =>
          typeof f.format_id === "string" &&
          typeof f.vcodec === "string" &&
          f.vcodec !== "none" &&
          typeof f.acodec === "string" &&
          (f.ext === "mp4" || f.ext === "webm") &&
          (f.acodec !== "none" || audioId !== undefined)
        )
        .sort((a, b) =>
          (b.height ?? 0) - (a.height ?? 0) ||
          (b.tbr ?? 0) - (a.tbr ?? 0) ||
          Number(b.acodec !== "none") - Number(a.acodec !== "none")
        );

      const seenHeights = new Set<number>();
      const formats: YouTubeFormat[] = [];

      for (const f of candidates) {
        const h = f.height ?? 0;
        if (h <= 0 || seenHeights.has(h) || !f.format_id) continue;
        const needsMux = f.acodec === "none";
        seenHeights.add(h);
        formats.push({
          formatStr: needsMux ? `${f.format_id}+${audioId}` : f.format_id,
          qualityLabel: `${h}p`,
          needsMux,
        });
      }

      const result: YouTubeInfo = {
        id: data.id ?? "",
        title: data.title ?? "YouTube Video",
        thumbnail: data.thumbnail ?? null,
        channelName: data.channel ?? data.uploader ?? "Unknown",
        duration: data.duration ?? 0,
        formats,
      };
      if (youtubeInfoCache.size >= 200) {
        const oldest = youtubeInfoCache.keys().next().value;
        if (oldest) youtubeInfoCache.delete(oldest);
      }
      youtubeInfoCache.set(cacheKey, { expiresAt: Date.now() + YOUTUBE_INFO_CACHE_TTL_MS, info: result });
      return result;
    } catch (err) {
      logger.error({ err, url }, "youtube: fetchInfo error");
      return null;
    }
  })();

  youtubeInfoInFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    youtubeInfoInFlight.delete(cacheKey);
  }
}

const YOUTUBE_FORMAT_SELECTOR_RE = /^(?:\d+|bestaudio)(?:\+(?:\d+|bestaudio))?$/;

const PRESET_VIDEO_FORMATS: Record<string, string> = {
  best: "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best",
  "1080p": "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best[height<=1080]/best",
  "720p": "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best[height<=720]/best",
  "480p": "bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/best[height<=480][ext=mp4]/best[height<=480]/best",
  "360p": "bestvideo[height<=360][ext=mp4]+bestaudio[ext=m4a]/best[height<=360][ext=mp4]/best[height<=360]/best",
};

export function isAllowedYouTubeFormatStr(formatStr: string): boolean {
  return YOUTUBE_FORMAT_SELECTOR_RE.test(formatStr) || formatStr in PRESET_VIDEO_FORMATS;
}

export interface YouTubePlaylistTrack {
  id: string;
  title: string;
  artist: string;
  duration: number;
  thumbnail: string | null;
  url: string;
}

export interface YouTubePlaylistInfo {
  id: string;
  title: string;
  channelName: string;
  thumbnail: string | null;
  sourceUrl: string;
  trackCount: number;
  truncated: boolean;
  tracks: YouTubePlaylistTrack[];
}

export function extractYouTubePlaylistId(input: string): string | null {
  try {
    const parsed = new URL(input);
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      !YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())
    ) {
      return null;
    }
    const listParam = parsed.searchParams.get("list")?.trim() ?? "";
    if (!listParam || !/^[a-zA-Z0-9_-]{8,128}$/.test(listParam)) {
      return null;
    }
    return listParam;
  } catch {
    return null;
  }
}

export function isYouTubePlaylistUrl(input: string): boolean {
  return extractYouTubePlaylistId(input) !== null;
}

interface YtDlpPlaylistEntry {
  id?: string;
  url?: string;
  title?: string;
  uploader?: string;
  channel?: string;
  duration?: number;
  thumbnails?: Array<{ url?: string; width?: number; height?: number }>;
  thumbnail?: string;
}

interface YtDlpPlaylistOutput {
  id?: string;
  title?: string;
  uploader?: string;
  channel?: string;
  playlist_count?: number;
  thumbnails?: Array<{ url?: string }>;
  entries?: Array<YtDlpPlaylistEntry | null>;
}

const YOUTUBE_PLAYLIST_CACHE_TTL_MS = 300_000;
const youtubePlaylistCache = new Map<string, { expiresAt: number; info: YouTubePlaylistInfo }>();
const youtubePlaylistInFlight = new Map<string, Promise<YouTubePlaylistInfo | null>>();

const YOUTUBE_THUMBNAIL_SUFFIXES = ["ytimg.com", "ggpht.com", "googleusercontent.com"];

function pickBestThumbnail(
  direct?: string | null,
  list?: Array<{ url?: string; width?: number }>,
  videoId?: string,
): string | null {
  const safeDirect = isSafeDisplayThumbnailUrl(direct, YOUTUBE_THUMBNAIL_SUFFIXES);
  if (safeDirect) {
    return safeDirect;
  }
  if (Array.isArray(list) && list.length > 0) {
    const valid = list
      .map((t) => ({
        url: isSafeDisplayThumbnailUrl(t?.url, YOUTUBE_THUMBNAIL_SUFFIXES),
        width: t?.width ?? 0,
      }))
      .filter((t): t is { url: string; width: number } => Boolean(t.url))
      .sort((a, b) => b.width - a.width);
    if (valid[0]?.url) return valid[0].url;
  }
  if (videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  }
  return null;
}

function parseDurationText(raw: string | undefined): number {
  if (!raw) return 0;
  const parts = raw
    .trim()
    .split(":")
    .map((p) => Number.parseInt(p, 10))
    .filter((n) => Number.isFinite(n) && n >= 0);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return 0;
}

async function fetchYouTubePlaylistFromHtml(
  playlistId: string,
  canonicalUrl: string,
): Promise<YouTubePlaylistInfo | null> {
  try {
    const resp = await fetch(canonicalUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    const marker = "var ytInitialData = ";
    const startIdx = html.indexOf(marker);
    if (startIdx < 0) return null;
    const afterStart = html.slice(startIdx + marker.length);
    const endIdx = afterStart.indexOf(";</script>");
    if (endIdx < 0) return null;

    const data = JSON.parse(afterStart.slice(0, endIdx)) as Record<string, unknown>;
    const metadata = (data.metadata as { playlistMetadataRenderer?: { title?: string } } | undefined)
      ?.playlistMetadataRenderer;
    const header = (
      data.header as {
        playlistHeaderRenderer?: {
          title?: { simpleText?: string };
          ownerText?: { runs?: Array<{ text?: string }> };
        };
      } | undefined
    )?.playlistHeaderRenderer;

    const playlistTitle =
      metadata?.title || header?.title?.simpleText || "YouTube Playlist";
    const channelName =
      header?.ownerText?.runs?.map((r) => r.text).join("").trim() || "YouTube";

    const tracks: YouTubePlaylistTrack[] = [];
    const seen = new Set<string>();

    // Walk JSON safely to collect playlistVideoRenderer nodes
    const stack: unknown[] = [data];
    while (stack.length > 0 && tracks.length < 150) {
      const node = stack.pop();
      if (!node || typeof node !== "object") continue;
      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i -= 1) {
          stack.push(node[i]);
        }
        continue;
      }
      const record = node as Record<string, unknown>;
      const renderer = record.playlistVideoRenderer as
        | {
            videoId?: string;
            title?: { runs?: Array<{ text?: string }>; simpleText?: string };
            shortBylineText?: { runs?: Array<{ text?: string }> };
            lengthSeconds?: string;
            lengthText?: { simpleText?: string };
            thumbnail?: { thumbnails?: Array<{ url?: string; width?: number }> };
          }
        | undefined;
      if (
        renderer?.videoId &&
        /^[a-zA-Z0-9_-]{6,32}$/.test(renderer.videoId) &&
        !seen.has(renderer.videoId)
      ) {
        const videoId = renderer.videoId;
        seen.add(videoId);
        const title =
          renderer.title?.runs?.map((r) => r.text).join("").trim() ||
          renderer.title?.simpleText?.trim() ||
          `Video ${tracks.length + 1}`;
        const artist =
          renderer.shortBylineText?.runs?.map((r) => r.text).join("").trim() ||
          channelName;
        const duration =
          Number.parseInt(renderer.lengthSeconds ?? "", 10) ||
          parseDurationText(renderer.lengthText?.simpleText);
        tracks.push({
          id: videoId,
          title,
          artist,
          duration: Number.isFinite(duration) ? duration : 0,
          thumbnail: pickBestThumbnail(null, renderer.thumbnail?.thumbnails, videoId),
          url: `https://www.youtube.com/watch?v=${videoId}`,
        });
        continue;
      }
      for (const value of Object.values(record)) {
        if (value && typeof value === "object") {
          stack.push(value);
        }
      }
    }

    if (tracks.length === 0) return null;

    return {
      id: playlistId,
      title: playlistTitle,
      channelName,
      thumbnail: tracks[0]?.thumbnail ?? null,
      sourceUrl: canonicalUrl,
      trackCount: tracks.length,
      truncated: tracks.length >= 100,
      tracks,
    };
  } catch (err) {
    logger.warn({ err, playlistId }, "youtube: html playlist fallback failed");
    return null;
  }
}

export async function fetchYouTubePlaylist(url: string): Promise<YouTubePlaylistInfo | null> {
  const playlistId = extractYouTubePlaylistId(url);
  if (!playlistId) return null;

  const canonicalUrl = `https://www.youtube.com/playlist?list=${playlistId}`;
  const cached = youtubePlaylistCache.get(playlistId);
  if (cached && cached.expiresAt > Date.now()) return cached.info;

  const existing = youtubePlaylistInFlight.get(playlistId);
  if (existing) return existing;

  const task = (async (): Promise<YouTubePlaylistInfo | null> => {
    let result: YouTubePlaylistInfo | null = null;
    try {
      const { stdout } = await execFileAsync(
        YT_DLP,
        [
          "--flat-playlist",
          "--dump-single-json",
          "--no-warnings",
          "--playlist-end", "150",
          "--socket-timeout", "15",
          "--",
          canonicalUrl,
        ],
        { timeout: 35_000, maxBuffer: 12 * 1024 * 1024 },
      );

      const data = JSON.parse(stdout) as YtDlpPlaylistOutput;
      const entries = Array.isArray(data.entries) ? data.entries : [];
      const tracks: YouTubePlaylistTrack[] = [];

      for (const entry of entries) {
        if (!entry) continue;
        const vidId = entry.id?.trim();
        if (!vidId || !/^[a-zA-Z0-9_-]{6,32}$/.test(vidId)) continue;
        const rawTitle = entry.title?.trim() ?? "";
        if (rawTitle === "[Private video]" || rawTitle === "[Deleted video]") continue;
        tracks.push({
          id: vidId,
          title: rawTitle || `Video ${tracks.length + 1}`,
          artist: entry.channel?.trim() || entry.uploader?.trim() || data.channel || data.uploader || "YouTube",
          duration: typeof entry.duration === "number" && Number.isFinite(entry.duration) ? Math.round(entry.duration) : 0,
          thumbnail: pickBestThumbnail(entry.thumbnail, entry.thumbnails, vidId),
          url: `https://www.youtube.com/watch?v=${vidId}`,
        });
      }

      if (tracks.length > 0) {
        const total =
          typeof data.playlist_count === "number" && data.playlist_count > tracks.length
            ? data.playlist_count
            : tracks.length;
        result = {
          id: playlistId,
          title: data.title?.trim() || "YouTube Playlist",
          channelName: data.channel?.trim() || data.uploader?.trim() || "YouTube",
          thumbnail: pickBestThumbnail(null, data.thumbnails, tracks[0]?.id) ?? tracks[0]?.thumbnail ?? null,
          sourceUrl: canonicalUrl,
          trackCount: total,
          truncated: total > tracks.length,
          tracks,
        };
      }
    } catch (err) {
      logger.warn({ err, playlistId }, "youtube: yt-dlp flat-playlist failed, trying html fallback");
    }

    if (!result) {
      result = await fetchYouTubePlaylistFromHtml(playlistId, canonicalUrl);
    }

    if (result) {
      if (youtubePlaylistCache.size >= 100) {
        const oldest = youtubePlaylistCache.keys().next().value;
        if (oldest) youtubePlaylistCache.delete(oldest);
      }
      youtubePlaylistCache.set(playlistId, {
        expiresAt: Date.now() + YOUTUBE_PLAYLIST_CACHE_TTL_MS,
        info: result,
      });
    }

    return result;
  })();

  youtubePlaylistInFlight.set(playlistId, task);
  try {
    return await task;
  } finally {
    youtubePlaylistInFlight.delete(playlistId);
  }
}

/**
 * Download and optionally mux the selected format to a temp file.
 * Returns the temp file path; caller must delete it after streaming.
 */
export async function downloadYouTubeMuxed(url: string, formatStr: string): Promise<string> {
  if (!isYouTubeUrl(url)) {
    throw new Error("Only YouTube video URLs are supported.");
  }
  if (!isAllowedYouTubeFormatStr(formatStr)) {
    throw new Error("The requested YouTube format is invalid.");
  }

  const resolvedFormat = PRESET_VIDEO_FORMATS[formatStr] ?? formatStr;

  const tmpPath = join(
    tmpdir(),
    `yt_${Date.now()}_${Math.random().toString(36).slice(2)}.mp4`
  );
  await execFileAsync(
    YT_DLP,
    [
      "-f", resolvedFormat,
      "--merge-output-format", "mp4",
      "--remux-video", "mp4",
      "--no-playlist",
      "--no-warnings",
      "-o", tmpPath,
      "--",
      url,
    ],
    { timeout: 600_000 }
  ).catch(async (err: unknown) => {
    await unlinkAsync(tmpPath).catch(() => {});
    throw err;
  });
  return tmpPath;
}

export async function streamTempFile(tmpPath: string, res: import("express").Response): Promise<void> {
  try {
    const { size } = await statAsync(tmpPath);
    if (size <= 0) throw new Error("The downloaded media file is empty.");
    res.setHeader("Content-Length", size);
    await new Promise<void>((resolve, reject) => {
      const rs = createReadStream(tmpPath);
      rs.pipe(res);
      rs.on("end", resolve);
      rs.on("error", reject);
    });
  } finally {
    await unlinkAsync(tmpPath).catch(() => {});
  }
}

/**
 * Extracts best audio stream to an MP3 temp file.
 */
export async function downloadYouTubeAudio(url: string): Promise<string> {
  if (!isYouTubeUrl(url)) {
    throw new Error("Only YouTube video URLs are supported.");
  }

  const tmpPath = join(
    tmpdir(),
    `yt_audio_${Date.now()}_${Math.random().toString(36).slice(2)}.mp3`
  );

  try {
    await execFileAsync(
      YT_DLP,
      [
        "-f", "bestaudio/best",
        "--extract-audio",
        "--audio-format", "mp3",
        "--audio-quality", "192K",
        "--no-playlist",
        "--no-warnings",
        "-o", tmpPath,
        "--",
        url,
      ],
      { timeout: 600_000 }
    );
    return tmpPath;
  } catch (err) {
    await unlinkAsync(tmpPath).catch(() => {});
    logger.error({ err, url }, "youtube: audio download error");
    throw err;
  }
}
