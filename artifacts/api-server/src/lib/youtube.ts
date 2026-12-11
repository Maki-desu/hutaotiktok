import { createReadStream, createWriteStream, existsSync, readdirSync, stat, statSync, unlink, writeFileSync } from "fs";
import { tmpdir } from "os";
import { extname, join } from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { promisify } from "util";
import { cobaltFetch, isConfiguredCobaltAvailable } from "./cobalt";
import { logger } from "./logger";
import { execYtDlp, getYtDlpFfmpegArgs, resolveFfmpegPath } from "./media-tools";
import { downloadSoundCloudBestAudio } from "./spotify";
import {
  inferMimeTypeFromExtension,
  isPrivateOrReservedHost,
  isSafeDisplayThumbnailUrl,
} from "./url-safety";

const unlinkAsync = promisify(unlink);
const statAsync = promisify(stat);

const YOUTUBE_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const YOUTUBE_INNERTUBE_CLIENT = {
  clientName: "WEB",
  clientVersion: "2.20250101.00.00",
  hl: "en",
  gl: "US",
};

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
  videoLimited?: boolean;
}

export class YouTubeBotCheckError extends Error {
  readonly openYouTubeUrl: string;
  constructor(message: string, openYouTubeUrl: string) {
    super(message);
    this.name = "YouTubeBotCheckError";
    this.openYouTubeUrl = openYouTubeUrl;
  }
}

export function isYouTubeBotCheckError(err: unknown): boolean {
  const parts: string[] = [];
  if (err instanceof Error) parts.push(err.message);
  if (err && typeof err === "object") {
    const rec = err as { stderr?: unknown; stdout?: unknown };
    if (typeof rec.stderr === "string") parts.push(rec.stderr);
    if (typeof rec.stdout === "string") parts.push(rec.stdout);
  }
  const combined = parts.join("\n").toLowerCase();
  return (
    combined.includes("sign in to confirm you") ||
    combined.includes("not a bot") ||
    combined.includes("login_required") ||
    combined.includes("use --cookies")
  );
}

let cachedCookieFile: { sourceHash: string; path: string } | null = null;

function resolveYouTubeCookiesFilePath(): string | null {
  const configuredFile = process.env.YOUTUBE_COOKIES_FILE?.trim();
  if (configuredFile && existsSync(configuredFile)) {
    return configuredFile;
  }

  const rawCookies = process.env.YOUTUBE_COOKIES?.trim();
  if (!rawCookies) return null;

  let decoded = rawCookies;
  if (rawCookies.startsWith("base64:")) {
    try {
      decoded = Buffer.from(rawCookies.slice(7).trim(), "base64").toString("utf8");
    } catch {
      return null;
    }
  } else if (!rawCookies.includes("\t") && /^[A-Za-z0-9+/=\r\n]+$/.test(rawCookies) && rawCookies.length > 64) {
    try {
      const candidate = Buffer.from(rawCookies, "base64").toString("utf8");
      if (candidate.includes("\t")) decoded = candidate;
    } catch {
      /* keep raw */
    }
  }

  const normalized = decoded.replace(/\\n/g, "\n").trim();
  if (!normalized) return null;

  const sourceHash = `${normalized.length}:${normalized.slice(0, 32)}:${normalized.slice(-32)}`;
  if (cachedCookieFile && cachedCookieFile.sourceHash === sourceHash && existsSync(cachedCookieFile.path)) {
    return cachedCookieFile.path;
  }

  try {
    const cookiePath = join(tmpdir(), `hutaotik_yt_cookies_${process.pid}.txt`);
    writeFileSync(cookiePath, `${normalized}\n`, { mode: 0o600 });
    cachedCookieFile = { sourceHash, path: cookiePath };
    return cookiePath;
  } catch (err) {
    logger.warn({ err }, "youtube: failed to write temporary cookies file");
    return null;
  }
}

function resolveYouTubeProxyUrl(): string | null {
  const raw = (process.env.YOUTUBE_PROXY || process.env.YT_DLP_PROXY || "").trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "socks5:" ||
      parsed.protocol === "socks5h:"
    ) {
      return parsed.toString();
    }
  } catch {
    /* ignore invalid proxy */
  }
  return null;
}

export const YOUTUBE_YTDLP_CLIENT_PROFILES: ReadonlyArray<{
  extractorArgs: string;
  forceIpv4: boolean;
}> = [
  { extractorArgs: "youtube:skip=translated_subs", forceIpv4: false },
  { extractorArgs: "youtube:player_client=tv,web_safari;skip=translated_subs", forceIpv4: true },
  { extractorArgs: "youtube:player_client=android_vr,mweb,web_embedded;skip=translated_subs", forceIpv4: false },
  { extractorArgs: "youtube:player_client=ios,android;skip=translated_subs", forceIpv4: true },
];

export function getYtDlpYouTubeProfileArgs(profileIndex = 0): string[] {
  const safeIndex = Math.max(0, Math.min(profileIndex, YOUTUBE_YTDLP_CLIENT_PROFILES.length - 1));
  const profile = YOUTUBE_YTDLP_CLIENT_PROFILES[safeIndex];
  const args: string[] = [
    "--js-runtimes",
    "node",
    "--no-cache-dir",
    "--retries",
    "3",
    "--fragment-retries",
    "3",
  ];
  const cookiePath = resolveYouTubeCookiesFilePath();
  if (cookiePath) {
    args.push("--cookies", cookiePath);
  }
  const proxyUrl = resolveYouTubeProxyUrl();
  if (proxyUrl) {
    args.push("--proxy", proxyUrl);
  }
  if (profile.forceIpv4) {
    args.push("--force-ipv4");
  }
  args.push(
    "--extractor-args",
    cookiePath && safeIndex === 0 ? "youtube:skip=translated_subs" : profile.extractorArgs,
  );
  return args;
}

export function getYtDlpYouTubeExtraArgs(useFallbackClients = false): string[] {
  return getYtDlpYouTubeProfileArgs(useFallbackClients ? 1 : 0);
}

export function hasYouTubeServerAuth(): boolean {
  return Boolean(
    isConfiguredCobaltAvailable() ||
      resolveYouTubeCookiesFilePath() ||
      resolveYouTubeProxyUrl(),
  );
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

const FALLBACK_YOUTUBE_FORMATS: YouTubeFormat[] = [
  { formatStr: "1080p", qualityLabel: "1080p", needsMux: true },
  { formatStr: "720p", qualityLabel: "720p", needsMux: true },
  { formatStr: "480p", qualityLabel: "480p", needsMux: true },
  { formatStr: "360p", qualityLabel: "360p", needsMux: false },
];

async function fetchYouTubeInfoFallback(url: string, botChecked: boolean): Promise<YouTubeInfo | null> {
  const videoId = extractYouTubeVideoIdFromUrl(url);
  if (!videoId) return null;

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;

  // Run Innertube /next, oEmbed, and watch-page duration scrape in parallel (cuts fallback latency 3x)
  const [innertubeRes, oembedRes, durationRes] = await Promise.allSettled([
    (async (): Promise<{ title: string; channelName: string }> => {
      const resp = await fetch("https://www.youtube.com/youtubei/v1/next?prettyPrint=false", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": YOUTUBE_USER_AGENT,
          "Accept-Language": "en-US,en;q=0.9",
        },
        body: JSON.stringify({
          videoId,
          context: { client: YOUTUBE_INNERTUBE_CLIENT },
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!resp.ok) return { title: "", channelName: "" };
      const data = (await resp.json()) as {
        contents?: {
          twoColumnWatchNextResults?: {
            results?: {
              results?: {
                contents?: Array<{
                  videoPrimaryInfoRenderer?: { title?: unknown };
                  videoSecondaryInfoRenderer?: {
                    owner?: { videoOwnerRenderer?: { title?: unknown } };
                  };
                }>;
              };
            };
          };
        };
      };
      let nextTitle = "";
      let nextChannel = "";
      const items = data?.contents?.twoColumnWatchNextResults?.results?.results?.contents ?? [];
      for (const item of items) {
        if (!nextTitle && item.videoPrimaryInfoRenderer?.title) {
          nextTitle = readRunsText(item.videoPrimaryInfoRenderer.title);
        }
        if (!nextChannel && item.videoSecondaryInfoRenderer?.owner?.videoOwnerRenderer?.title) {
          nextChannel = readRunsText(item.videoSecondaryInfoRenderer.owner.videoOwnerRenderer.title);
        }
      }
      return { title: nextTitle, channelName: nextChannel };
    })(),
    (async (): Promise<{ title: string; channelName: string; thumbnail: string | null }> => {
      const resp = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
        {
          headers: { "User-Agent": YOUTUBE_USER_AGENT },
          signal: AbortSignal.timeout(5_000),
        },
      );
      if (!resp.ok) return { title: "", channelName: "", thumbnail: null };
      const data = (await resp.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      return {
        title: typeof data.title === "string" ? data.title.trim() : "",
        channelName: typeof data.author_name === "string" ? data.author_name.trim() : "",
        thumbnail:
          typeof data.thumbnail_url === "string"
            ? pickBestThumbnail(data.thumbnail_url, undefined, videoId)
            : null,
      };
    })(),
    (async (): Promise<number> => {
      const htmlResp = await fetch(canonicalUrl, {
        headers: {
          "User-Agent": YOUTUBE_USER_AGENT,
          "Accept-Language": "en-US,en;q=0.9",
          Cookie: "CONSENT=YES+cb.20210328-17-p0.en+FX+667; SOCS=CAI",
        },
        signal: AbortSignal.timeout(4_500),
      });
      if (!htmlResp.ok) return 0;
      const html = await htmlResp.text();
      const lenMatch = html.match(/"lengthSeconds":"(\d{1,6})"/);
      if (lenMatch?.[1]) {
        const parsedSec = Number.parseInt(lenMatch[1], 10);
        if (Number.isFinite(parsedSec) && parsedSec > 0 && parsedSec <= 86_400) {
          return parsedSec;
        }
      }
      return 0;
    })(),
  ]);

  const innertube = innertubeRes.status === "fulfilled" ? innertubeRes.value : { title: "", channelName: "" };
  const oembed =
    oembedRes.status === "fulfilled"
      ? oembedRes.value
      : { title: "", channelName: "", thumbnail: null };
  const duration = durationRes.status === "fulfilled" ? durationRes.value : 0;

  const title = innertube.title || oembed.title;
  const channelName = innertube.channelName || oembed.channelName;
  const thumbnail = oembed.thumbnail;

  if (!title) return null;

  return {
    id: videoId,
    title,
    thumbnail: thumbnail ?? pickBestThumbnail(null, undefined, videoId),
    channelName: channelName || "YouTube",
    duration,
    formats: FALLBACK_YOUTUBE_FORMATS,
    videoLimited: botChecked && !hasYouTubeServerAuth(),
  };
}

export async function fetchYouTubeInfo(url: string): Promise<YouTubeInfo | null> {
  if (!isYouTubeUrl(url)) return null;

  const cacheKey = url.trim();
  const cached = youtubeInfoCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.info;

  const existing = youtubeInfoInFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<YouTubeInfo | null> => {
    let botChecked = false;
    let botCheckHits = 0;

    // Start fast parallel metadata fallback concurrently so if yt-dlp hits a bot check we return instantly
    const fallbackPromise = fetchYouTubeInfoFallback(url, false).catch(() => null);

    for (let profileIndex = 0; profileIndex < 2; profileIndex++) {
      try {
        const { stdout } = await execYtDlp(
          [
            "--dump-json",
            "--no-playlist",
            "--no-warnings",
            "--no-check-certificates",
            ...getYtDlpYouTubeProfileArgs(profileIndex),
            "--socket-timeout", "8",
            "--",
            url,
          ],
          { timeout: profileIndex === 0 ? 12_000 : 10_000, maxBuffer: 8 * 1024 * 1024 },
        );

        const data = JSON.parse(stdout) as YtDlpOutput;
        const allFormats = data.formats ?? [];

        // Prefer AAC audio so high-resolution video-only streams can be muxed into MP4,
        // falling back to any audio-only stream if m4a isn't listed.
        const bestAacAudio = allFormats
          .filter((f) => f.vcodec === "none" && f.acodec?.startsWith("mp4a") && f.ext === "m4a")
          .sort((a, b) => (b.tbr ?? 0) - (a.tbr ?? 0))[0];
        const bestAnyAudio =
          bestAacAudio ??
          allFormats
            .filter((f) => f.vcodec === "none" && typeof f.acodec === "string" && f.acodec !== "none" && f.format_id)
            .sort((a, b) => (b.tbr ?? 0) - (a.tbr ?? 0))[0];
        const audioId = bestAnyAudio?.format_id;
        const candidates = allFormats
          .filter((f) =>
            typeof f.format_id === "string" &&
            isAllowedYouTubeFormatStr(f.format_id) &&
            typeof f.vcodec === "string" &&
            f.vcodec !== "none" &&
            typeof f.acodec === "string" &&
            (f.ext === "mp4" || f.ext === "webm") &&
            (f.acodec !== "none" || audioId !== undefined)
          )
          .sort((a, b) =>
            (b.height ?? 0) - (a.height ?? 0) ||
            Number(b.vcodec?.startsWith("avc1")) - Number(a.vcodec?.startsWith("avc1")) ||
            (b.tbr ?? 0) - (a.tbr ?? 0) ||
            Number(b.acodec !== "none") - Number(a.acodec !== "none")
          );

        const seenHeights = new Set<number>();
        const formats: YouTubeFormat[] = [];

        for (const f of candidates) {
          const h = f.height ?? 0;
          if (h < 144 || h > 4320 || seenHeights.has(h) || !f.format_id) continue;
          const needsMux = f.acodec === "none";
          const preset = `${h}p`;
          seenHeights.add(h);
          formats.push({
            formatStr: preset,
            qualityLabel: preset,
            needsMux,
          });
        }

        const result: YouTubeInfo = {
          id: data.id ?? extractYouTubeVideoIdFromUrl(url) ?? "",
          title: data.title ?? "YouTube Video",
          thumbnail: pickBestThumbnail(data.thumbnail, undefined, data.id),
          channelName: data.channel ?? data.uploader ?? "Unknown",
          duration: data.duration ?? 0,
          formats: formats.length > 0 ? formats : FALLBACK_YOUTUBE_FORMATS,
          videoLimited: false,
        };
        if (youtubeInfoCache.size >= 200) {
          const oldest = youtubeInfoCache.keys().next().value;
          if (oldest) youtubeInfoCache.delete(oldest);
        }
        youtubeInfoCache.set(cacheKey, { expiresAt: Date.now() + YOUTUBE_INFO_CACHE_TTL_MS, info: result });
        return result;
      } catch (err) {
        const hitBot = isYouTubeBotCheckError(err);
        if (hitBot) {
          botChecked = true;
          botCheckHits++;
        }
        logger.warn({ err, url, profileIndex, botChecked: hitBot }, "youtube: yt-dlp fetchInfo attempt failed");
        // Without configured cookies/proxy, retrying a second yt-dlp profile after a bot-check just wastes 10-15s
        if (hitBot && !hasYouTubeServerAuth()) break;
        if (botCheckHits >= 2) break;
      }
    }

    const preloadedFallback = await fallbackPromise;
    const fallback = preloadedFallback
      ? { ...preloadedFallback, videoLimited: botChecked && !hasYouTubeServerAuth() }
      : null;
    if (fallback) {
      if (youtubeInfoCache.size >= 200) {
        const oldest = youtubeInfoCache.keys().next().value;
        if (oldest) youtubeInfoCache.delete(oldest);
      }
      youtubeInfoCache.set(cacheKey, { expiresAt: Date.now() + YOUTUBE_INFO_CACHE_TTL_MS, info: fallback });
      return fallback;
    }
    return null;
  })();

  youtubeInfoInFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    youtubeInfoInFlight.delete(cacheKey);
  }
}

const YOUTUBE_FORMAT_SELECTOR_RE = /^(?:[a-zA-Z0-9][a-zA-Z0-9_-]{0,23})(?:\+(?:[a-zA-Z0-9][a-zA-Z0-9_-]{0,23}))?$/;
const YOUTUBE_HEIGHT_PRESET_RE = /^(\d{3,4})p$/;

function buildHeightPresetSelector(height: string): string {
  return (
    `bestvideo[height<=${height}][vcodec^=avc1]+bestaudio[ext=m4a]/` +
    `bestvideo[height<=${height}][ext=mp4]+bestaudio[ext=m4a]/` +
    `bestvideo[height<=${height}]+bestaudio/` +
    `best[height<=${height}][ext=mp4]/` +
    `best[height<=${height}]/best`
  );
}

const PRESET_VIDEO_FORMATS: Record<string, string> = {
  best: "bestvideo[vcodec^=avc1]+bestaudio[ext=m4a]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[ext=mp4]/best",
  "2160p": buildHeightPresetSelector("2160"),
  "1440p": buildHeightPresetSelector("1440"),
  "1080p": buildHeightPresetSelector("1080"),
  "720p": buildHeightPresetSelector("720"),
  "480p": buildHeightPresetSelector("480"),
  "360p": buildHeightPresetSelector("360"),
  "240p": buildHeightPresetSelector("240"),
  "144p": buildHeightPresetSelector("144"),
};

export function resolveYouTubeVideoFormatSelector(
  formatStr: string,
  hasFfmpeg: boolean,
  relaxRawFormatId = false,
): string {
  const presetHeight = formatStr.match(YOUTUBE_HEIGHT_PRESET_RE)?.[1];
  if (presetHeight) {
    return hasFfmpeg
      ? buildHeightPresetSelector(presetHeight)
      : `best[height<=${presetHeight}][ext=mp4]/best[height<=${presetHeight}]/best`;
  }
  if (formatStr === "best" || relaxRawFormatId) {
    return hasFfmpeg
      ? PRESET_VIDEO_FORMATS.best
      : "best[ext=mp4]/best";
  }
  if (!hasFfmpeg && formatStr.includes("+")) {
    return "best[ext=mp4]/best";
  }
  return PRESET_VIDEO_FORMATS[formatStr] ?? formatStr;
}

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

function extractYouTubeVideoIdFromUrl(input: string): string | null {
  try {
    const parsed = new URL(input);
    const host = parsed.hostname.toLowerCase();
    if (!YOUTUBE_HOSTS.has(host)) return null;
    if (host === "youtu.be") {
      const seg = parsed.pathname.replace(/^\/+/, "").split("/")[0]?.trim() ?? "";
      return /^[a-zA-Z0-9_-]{6,32}$/.test(seg) ? seg : null;
    }
    const v = parsed.searchParams.get("v")?.trim() ?? "";
    if (/^[a-zA-Z0-9_-]{6,32}$/.test(v)) return v;
    const match = parsed.pathname.match(/^\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{6,32})/i);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function readRunsText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const rec = node as { simpleText?: string; runs?: Array<{ text?: string }> };
  if (typeof rec.simpleText === "string" && rec.simpleText.trim()) {
    return rec.simpleText.trim();
  }
  if (Array.isArray(rec.runs)) {
    return rec.runs
      .map((r) => (typeof r?.text === "string" ? r.text : ""))
      .join("")
      .trim();
  }
  return "";
}

/**
 * Extracts ytInitialData JSON from a YouTube HTML page across multiple script assignment formats.
 */
export function extractYtInitialDataJson(html: string): Record<string, unknown> | null {
  const patterns = [
    /(?:var|let|const)\s+ytInitialData\s*=\s*/i,
    /window\s*\[\s*["']ytInitialData["']\s*\]\s*=\s*/i,
    /\bytInitialData\s*=\s*/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (!match) continue;
    const startSearch = match.index + match[0].length;
    const braceStart = html.indexOf("{", startSearch);
    if (braceStart < 0 || braceStart - startSearch > 32) continue;

    // Extract balanced JSON object respecting strings and escapes
    let depth = 0;
    let inString = false;
    let escaped = false;
    let endIdx = -1;
    for (let i = braceStart; i < html.length; i += 1) {
      const ch = html[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          endIdx = i + 1;
          break;
        }
      }
    }

    if (endIdx > braceStart) {
      try {
        return JSON.parse(html.slice(braceStart, endIdx)) as Record<string, unknown>;
      } catch {
        continue;
      }
    }
  }
  return null;
}

interface ParsedPlaylistNodesResult {
  title: string;
  channelName: string;
  tracks: YouTubePlaylistTrack[];
  continuationToken: string | null;
}

/**
 * Walks YouTube Innertube or ytInitialData JSON and collects tracks from
 * playlistVideoRenderer, playlistPanelVideoRenderer, and musicResponsiveListItemRenderer.
 */
export function extractPlaylistNodesFromYouTubeJson(
  data: Record<string, unknown>,
  fallbackChannel = "YouTube",
  seen = new Set<string>(),
  maxTracks = 150,
): ParsedPlaylistNodesResult {
  const metadata = (data.metadata as { playlistMetadataRenderer?: { title?: string } } | undefined)
    ?.playlistMetadataRenderer;
  const headerObj = data.header as
    | {
        playlistHeaderRenderer?: {
          title?: unknown;
          ownerText?: unknown;
        };
        pageHeaderRenderer?: {
          pageTitle?: string;
        };
      }
    | undefined;

  let playlistTitle =
    metadata?.title?.trim() ||
    readRunsText(headerObj?.playlistHeaderRenderer?.title) ||
    headerObj?.pageHeaderRenderer?.pageTitle?.trim() ||
    "";
  let channelName =
    readRunsText(headerObj?.playlistHeaderRenderer?.ownerText) || fallbackChannel;

  const tracks: YouTubePlaylistTrack[] = [];
  let continuationToken: string | null = null;

  const pushTrack = (
    videoId: string | undefined,
    rawTitle: string,
    rawArtist: string,
    durationSec: number,
    thumbnails?: Array<{ url?: string; width?: number }>,
  ) => {
    if (!videoId || !/^[a-zA-Z0-9_-]{6,32}$/.test(videoId) || seen.has(videoId)) return;
    const cleanTitle = rawTitle.trim();
    if (cleanTitle === "[Private video]" || cleanTitle === "[Deleted video]") return;
    seen.add(videoId);
    tracks.push({
      id: videoId,
      title: cleanTitle || `Video ${tracks.length + 1}`,
      artist: rawArtist.trim() || channelName || "YouTube",
      duration: Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec) : 0,
      thumbnail: pickBestThumbnail(null, thumbnails, videoId),
      url: `https://www.youtube.com/watch?v=${videoId}`,
    });
  };

  const stack: unknown[] = [data];
  while (stack.length > 0 && seen.size < maxTracks) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i -= 1) {
        stack.push(node[i]);
      }
      continue;
    }

    const record = node as Record<string, unknown>;

    // Capture playlistPanelRenderer title (used by Mix / Watch+List responses)
    if (!playlistTitle && record.playlistPanelRenderer && typeof record.playlistPanelRenderer === "object") {
      const panel = record.playlistPanelRenderer as { title?: string; titleText?: unknown; ownerName?: unknown };
      const panelTitle = panel.title?.trim() || readRunsText(panel.titleText);
      if (panelTitle) playlistTitle = panelTitle;
      const panelOwner = readRunsText(panel.ownerName);
      if (panelOwner && channelName === "YouTube") channelName = panelOwner;
    }

    // 1. Standard playlist item
    const pvr = record.playlistVideoRenderer as
      | {
          videoId?: string;
          title?: unknown;
          shortBylineText?: unknown;
          lengthSeconds?: string;
          lengthText?: unknown;
          thumbnail?: { thumbnails?: Array<{ url?: string; width?: number }> };
        }
      | undefined;
    if (pvr?.videoId) {
      const dur =
        Number.parseInt(pvr.lengthSeconds ?? "", 10) ||
        parseDurationText(readRunsText(pvr.lengthText));
      pushTrack(
        pvr.videoId,
        readRunsText(pvr.title),
        readRunsText(pvr.shortBylineText),
        dur,
        pvr.thumbnail?.thumbnails,
      );
      continue;
    }

    // 2. Mix / Watch+List panel item
    const ppvr = record.playlistPanelVideoRenderer as
      | {
          videoId?: string;
          title?: unknown;
          shortBylineText?: unknown;
          longBylineText?: unknown;
          lengthText?: unknown;
          thumbnail?: { thumbnails?: Array<{ url?: string; width?: number }> };
        }
      | undefined;
    if (ppvr?.videoId) {
      const dur = parseDurationText(readRunsText(ppvr.lengthText));
      pushTrack(
        ppvr.videoId,
        readRunsText(ppvr.title),
        readRunsText(ppvr.shortBylineText) || readRunsText(ppvr.longBylineText),
        dur,
        ppvr.thumbnail?.thumbnails,
      );
      continue;
    }

    // 3. YouTube Music responsive list item
    const mrlir = record.musicResponsiveListItemRenderer as
      | {
          playlistItemData?: { videoId?: string };
          overlay?: {
            musicItemThumbnailOverlayRenderer?: {
              content?: {
                musicPlayButtonRenderer?: {
                  playNavigationEndpoint?: { watchEndpoint?: { videoId?: string } };
                };
              };
            };
          };
          flexColumns?: Array<{
            musicResponsiveListItemFlexColumnRenderer?: { text?: unknown };
          }>;
          fixedColumns?: Array<{
            musicResponsiveListItemFixedColumnRenderer?: { text?: unknown };
          }>;
          thumbnail?: {
            musicThumbnailRenderer?: {
              thumbnail?: { thumbnails?: Array<{ url?: string; width?: number }> };
            };
          };
        }
      | undefined;
    if (mrlir) {
      const vid =
        mrlir.playlistItemData?.videoId ??
        mrlir.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
          ?.playNavigationEndpoint?.watchEndpoint?.videoId;
      if (vid) {
        const col0 = readRunsText(mrlir.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text);
        const col1 = readRunsText(mrlir.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text);
        const durText = readRunsText(mrlir.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text);
        pushTrack(
          vid,
          col0,
          col1.split("•")[0]?.trim() || channelName,
          parseDurationText(durText),
          mrlir.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails,
        );
        continue;
      }
    }

    // 4. Modern YouTube playlist lockupViewModel (2025/2026 layout)
    const lvm = record.lockupViewModel as
      | {
          contentId?: string;
          contentType?: string;
          contentImage?: {
            thumbnailViewModel?: {
              image?: { sources?: Array<{ url?: string; width?: number }> };
              overlays?: Array<{
                thumbnailBottomOverlayViewModel?: {
                  badges?: Array<{
                    thumbnailBadgeViewModel?: { text?: string };
                  }>;
                };
              }>;
            };
          };
          metadata?: {
            lockupMetadataViewModel?: {
              title?: { content?: string };
              metadata?: {
                contentMetadataViewModel?: {
                  metadataRows?: Array<{
                    metadataParts?: Array<{ text?: { content?: string } }>;
                  }>;
                };
              };
            };
          };
        }
      | undefined;
    if (
      lvm?.contentId &&
      (!lvm.contentType || lvm.contentType === "LOCKUP_CONTENT_TYPE_VIDEO") &&
      /^[a-zA-Z0-9_-]{11}$/.test(lvm.contentId)
    ) {
      const lvmTitle = lvm.metadata?.lockupMetadataViewModel?.title?.content ?? "";
      const lvmArtist =
        lvm.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows?.[0]
          ?.metadataParts?.[0]?.text?.content ?? "";
      let lvmDuration = 0;
      for (const ov of lvm.contentImage?.thumbnailViewModel?.overlays ?? []) {
        const badgeText =
          ov?.thumbnailBottomOverlayViewModel?.badges?.[0]?.thumbnailBadgeViewModel?.text;
        if (badgeText && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(badgeText.trim())) {
          lvmDuration = parseDurationText(badgeText);
          break;
        }
      }
      pushTrack(
        lvm.contentId,
        lvmTitle,
        lvmArtist,
        lvmDuration,
        lvm.contentImage?.thumbnailViewModel?.image?.sources,
      );
      continue;
    }

    // Capture continuation token for multi-page playlists (>100 tracks)
    if (!continuationToken && record.continuationItemRenderer && typeof record.continuationItemRenderer === "object") {
      const cont = record.continuationItemRenderer as {
        continuationEndpoint?: { continuationCommand?: { token?: string } };
      };
      const tok = cont.continuationEndpoint?.continuationCommand?.token;
      if (typeof tok === "string" && tok.length > 8) {
        continuationToken = tok;
      }
    }

    for (const value of Object.values(record)) {
      if (value && typeof value === "object") {
        stack.push(value);
      }
    }
  }

  return {
    title: playlistTitle || "YouTube Playlist",
    channelName: channelName || "YouTube",
    tracks,
    continuationToken,
  };
}

async function fetchYouTubePlaylistViaInnertube(
  playlistId: string,
  canonicalUrl: string,
  videoId?: string | null,
): Promise<YouTubePlaylistInfo | null> {
  const isMixPlaylist = /^RD/i.test(playlistId);

  // For standard playlists, use /youtubei/v1/browse with browseId = "VL" + playlistId
  if (!isMixPlaylist) {
    try {
      const resp = await fetch("https://www.youtube.com/youtubei/v1/browse?prettyPrint=false", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": YOUTUBE_USER_AGENT,
          "Accept-Language": "en-US,en;q=0.9",
        },
        body: JSON.stringify({
          context: { client: YOUTUBE_INNERTUBE_CLIENT },
          browseId: playlistId.startsWith("VL") ? playlistId : `VL${playlistId}`,
        }),
        signal: AbortSignal.timeout(15_000),
      });

      if (resp.ok) {
        const data = (await resp.json()) as Record<string, unknown>;
        const seen = new Set<string>();
        const firstPage = extractPlaylistNodesFromYouTubeJson(data, "YouTube", seen, 150);
        const allTracks = [...firstPage.tracks];
        let nextToken = firstPage.continuationToken;
        let pages = 0;

        while (nextToken && allTracks.length < 150 && pages < 2) {
          pages += 1;
          try {
            const contResp = await fetch(
              "https://www.youtube.com/youtubei/v1/browse?prettyPrint=false",
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "User-Agent": YOUTUBE_USER_AGENT,
                  "Accept-Language": "en-US,en;q=0.9",
                },
                body: JSON.stringify({
                  context: { client: YOUTUBE_INNERTUBE_CLIENT },
                  continuation: nextToken,
                }),
                signal: AbortSignal.timeout(12_000),
              },
            );
            if (!contResp.ok) break;
            const contData = (await contResp.json()) as Record<string, unknown>;
            const nextPage = extractPlaylistNodesFromYouTubeJson(
              contData,
              firstPage.channelName,
              seen,
              150,
            );
            if (nextPage.tracks.length === 0) break;
            allTracks.push(...nextPage.tracks);
            nextToken = nextPage.continuationToken;
          } catch {
            break;
          }
        }

        if (allTracks.length > 0) {
          return {
            id: playlistId,
            title: firstPage.title,
            channelName: firstPage.channelName,
            thumbnail: allTracks[0]?.thumbnail ?? null,
            sourceUrl: canonicalUrl,
            trackCount: allTracks.length,
            truncated: Boolean(nextToken) || allTracks.length >= 150,
            tracks: allTracks.slice(0, 150),
          };
        }
      }
    } catch (err) {
      logger.debug({ err, playlistId }, "youtube: innertube browse playlist failed");
    }
  }

  // For Mix/Radio playlists (RD...) or watch+list fallback, use /youtubei/v1/next
  try {
    const nextResp = await fetch("https://www.youtube.com/youtubei/v1/next?prettyPrint=false", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": YOUTUBE_USER_AGENT,
        "Accept-Language": "en-US,en;q=0.9",
      },
      body: JSON.stringify({
        context: { client: YOUTUBE_INNERTUBE_CLIENT },
        playlistId,
        ...(videoId ? { videoId } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (nextResp.ok) {
      const nextData = (await nextResp.json()) as Record<string, unknown>;
      const parsed = extractPlaylistNodesFromYouTubeJson(nextData, "YouTube", new Set(), 150);
      if (parsed.tracks.length > 0) {
        return {
          id: playlistId,
          title: parsed.title,
          channelName: parsed.channelName,
          thumbnail: parsed.tracks[0]?.thumbnail ?? null,
          sourceUrl: canonicalUrl,
          trackCount: parsed.tracks.length,
          truncated: parsed.tracks.length >= 150,
          tracks: parsed.tracks.slice(0, 150),
        };
      }
    }
  } catch (err) {
    logger.debug({ err, playlistId }, "youtube: innertube next playlist failed");
  }

  return null;
}

async function fetchYouTubePlaylistFromHtml(
  playlistId: string,
  canonicalUrl: string,
  videoId?: string | null,
): Promise<YouTubePlaylistInfo | null> {
  const targetUrl =
    /^RD/i.test(playlistId) && videoId
      ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&list=${encodeURIComponent(playlistId)}`
      : canonicalUrl;

  try {
    const resp = await fetch(targetUrl, {
      headers: {
        "User-Agent": YOUTUBE_USER_AGENT,
        "Accept-Language": "en-US,en;q=0.9",
        Cookie: "CONSENT=YES+cb.20210328-17-p0.en+FX+667; SOCS=CAI",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    const data = extractYtInitialDataJson(html);
    if (!data) return null;

    const parsed = extractPlaylistNodesFromYouTubeJson(data, "YouTube", new Set(), 150);
    if (parsed.tracks.length === 0) return null;

    return {
      id: playlistId,
      title: parsed.title,
      channelName: parsed.channelName,
      thumbnail: parsed.tracks[0]?.thumbnail ?? null,
      sourceUrl: canonicalUrl,
      trackCount: parsed.tracks.length,
      truncated: Boolean(parsed.continuationToken) || parsed.tracks.length >= 100,
      tracks: parsed.tracks,
    };
  } catch (err) {
    logger.warn({ err, playlistId }, "youtube: html playlist fallback failed");
    return null;
  }
}

export function parseYouTubePlaylistRssXml(
  xml: string,
  playlistId: string,
  canonicalUrl: string,
): YouTubePlaylistInfo | null {
  const feedTitleMatch = xml.match(/<feed[\s\S]*?<title>([\s\S]*?)<\/title>/i);
  const feedAuthorMatch = xml.match(/<feed[\s\S]*?<author>\s*<name>([\s\S]*?)<\/name>/i);
  const playlistTitle = feedTitleMatch?.[1]
    ? decodeXmlEntities(feedTitleMatch[1].trim())
    : "YouTube Playlist";
  const channelName = feedAuthorMatch?.[1]
    ? decodeXmlEntities(feedAuthorMatch[1].trim())
    : "YouTube";

  const tracks: YouTubePlaylistTrack[] = [];
  const seen = new Set<string>();
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
  let match: RegExpExecArray | null;

  while ((match = entryRegex.exec(xml)) !== null && tracks.length < 150) {
    const block = match[1];
    const vid = block.match(/<yt:videoId>([a-zA-Z0-9_-]{6,32})<\/yt:videoId>/i)?.[1];
    if (!vid || seen.has(vid)) continue;
    seen.add(vid);
    const titleRaw = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "";
    const authorRaw = block.match(/<author>\s*<name>([\s\S]*?)<\/name>/i)?.[1] ?? "";
    const thumbRaw = block.match(/<media:thumbnail[^>]+url=["']([^"']+)["']/i)?.[1] ?? null;

    tracks.push({
      id: vid,
      title: decodeXmlEntities(titleRaw.trim()) || `Video ${tracks.length + 1}`,
      artist: decodeXmlEntities(authorRaw.trim()) || channelName,
      duration: 0,
      thumbnail: pickBestThumbnail(thumbRaw, undefined, vid),
      url: `https://www.youtube.com/watch?v=${vid}`,
    });
  }

  if (tracks.length === 0) return null;

  return {
    id: playlistId,
    title: playlistTitle,
    channelName,
    thumbnail: tracks[0]?.thumbnail ?? null,
    sourceUrl: canonicalUrl,
    trackCount: tracks.length,
    truncated: false,
    tracks,
  };
}

async function fetchYouTubePlaylistFromRss(
  playlistId: string,
  canonicalUrl: string,
): Promise<YouTubePlaylistInfo | null> {
  if (/^RD/i.test(playlistId)) return null;
  try {
    const resp = await fetch(
      `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(playlistId)}`,
      {
        headers: { "User-Agent": YOUTUBE_USER_AGENT },
        signal: AbortSignal.timeout(12_000),
      },
    );
    if (!resp.ok) return null;
    const xml = await resp.text();
    return parseYouTubePlaylistRssXml(xml, playlistId, canonicalUrl);
  } catch (err) {
    logger.debug({ err, playlistId }, "youtube: rss playlist fallback failed");
    return null;
  }
}

async function fetchYouTubePlaylistFromYtDlp(
  playlistId: string,
  canonicalUrl: string,
): Promise<YouTubePlaylistInfo | null> {
  try {
    const { stdout } = await execYtDlp(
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

    if (tracks.length === 0) return null;

    const total =
      typeof data.playlist_count === "number" && data.playlist_count > tracks.length
        ? data.playlist_count
        : tracks.length;
    return {
      id: playlistId,
      title: data.title?.trim() || "YouTube Playlist",
      channelName: data.channel?.trim() || data.uploader?.trim() || "YouTube",
      thumbnail: pickBestThumbnail(null, data.thumbnails, tracks[0]?.id) ?? tracks[0]?.thumbnail ?? null,
      sourceUrl: canonicalUrl,
      trackCount: total,
      truncated: total > tracks.length,
      tracks,
    };
  } catch (err) {
    logger.warn({ err, playlistId }, "youtube: yt-dlp flat-playlist failed");
    return null;
  }
}

export async function fetchYouTubePlaylist(url: string): Promise<YouTubePlaylistInfo | null> {
  const playlistId = extractYouTubePlaylistId(url);
  if (!playlistId) return null;

  const videoId = extractYouTubeVideoIdFromUrl(url);
  const canonicalUrl = `https://www.youtube.com/playlist?list=${playlistId}`;
  const cacheKey = /^RD/i.test(playlistId) && videoId ? `${playlistId}:${videoId}` : playlistId;

  const cached = youtubePlaylistCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.info;

  const existing = youtubePlaylistInFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<YouTubePlaylistInfo | null> => {
    const result =
      (await fetchYouTubePlaylistViaInnertube(playlistId, canonicalUrl, videoId)) ??
      (await fetchYouTubePlaylistFromHtml(playlistId, canonicalUrl, videoId)) ??
      (await fetchYouTubePlaylistFromRss(playlistId, canonicalUrl)) ??
      (await fetchYouTubePlaylistFromYtDlp(playlistId, canonicalUrl));

    if (result) {
      if (youtubePlaylistCache.size >= 100) {
        const oldest = youtubePlaylistCache.keys().next().value;
        if (oldest) youtubePlaylistCache.delete(oldest);
      }
      youtubePlaylistCache.set(cacheKey, {
        expiresAt: Date.now() + YOUTUBE_PLAYLIST_CACHE_TTL_MS,
        info: result,
      });
    }

    return result;
  })();

  youtubePlaylistInFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    youtubePlaylistInFlight.delete(cacheKey);
  }
}

function findTempOutputByPrefix(dir: string, prefix: string): { path: string; ext: string } | null {
  try {
    for (const name of readdirSync(dir)) {
      if (!name.startsWith(prefix)) continue;
      if (name.endsWith(".part") || name.endsWith(".ytdl") || name.endsWith(".temp")) continue;
      const fullPath = join(dir, name);
      const st = statSync(fullPath);
      if (st.isFile() && st.size > 0) {
        const ext = extname(name).replace(/^\./, "").toLowerCase() || "mp4";
        return { path: fullPath, ext };
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

function cleanupTempByPrefix(dir: string, prefix: string): void {
  try {
    for (const name of readdirSync(dir)) {
      if (name.startsWith(prefix)) {
        unlink(join(dir, name), () => {});
      }
    }
  } catch {
    /* ignore */
  }
}

async function fetchYouTubeOEmbedMeta(url: string): Promise<{ title?: string; author?: string }> {
  try {
    const resp = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`,
      {
        headers: { "User-Agent": YOUTUBE_USER_AGENT },
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!resp.ok) return {};
    const data = (await resp.json()) as { title?: string; author_name?: string };
    return {
      title: typeof data.title === "string" ? data.title.trim() : undefined,
      author: typeof data.author_name === "string" ? data.author_name.trim() : undefined,
    };
  } catch {
    return {};
  }
}

async function downloadYouTubeViaCobalt(
  url: string,
  prefix: string,
  opts: { audio: boolean; quality?: string },
): Promise<{ tmpPath: string; extension: string; mimeType: string } | null> {
  if (!isConfiguredCobaltAvailable()) return null;
  try {
    const qualityNum = opts.quality?.match(/(\d{3,4})/)?.[1];
    const result = await cobaltFetch(url, {
      downloadMode: opts.audio ? "audio" : "auto",
      ...(opts.audio ? { audioFormat: "mp3" } : { videoQuality: qualityNum || "720" }),
      timeoutMs: 10_000,
      apiUrl: process.env.COBALT_API_URL,
      apiKey: process.env.COBALT_API_KEY,
    });
    if (!result?.url) return null;

    let parsedCobaltUrl: URL;
    try {
      parsedCobaltUrl = new URL(result.url);
    } catch {
      return null;
    }
    if (
      (parsedCobaltUrl.protocol !== "https:" && parsedCobaltUrl.protocol !== "http:") ||
      parsedCobaltUrl.username ||
      parsedCobaltUrl.password ||
      isPrivateOrReservedHost(parsedCobaltUrl.hostname)
    ) {
      return null;
    }

    const upstream = await fetch(parsedCobaltUrl.toString(), {
      headers: { "User-Agent": YOUTUBE_USER_AGENT },
      redirect: "error",
      signal: AbortSignal.timeout(90_000),
    });
    if (!upstream.ok || !upstream.body) return null;
    const ct = (upstream.headers.get("content-type") ?? "").toLowerCase();
    if (ct.includes("text/html") || ct.includes("application/json")) return null;

    const ext = opts.audio
      ? ct.includes("mp4") || ct.includes("m4a")
        ? "m4a"
        : "mp3"
      : "mp4";
    const tmpPath = join(tmpdir(), `${prefix}.${ext}`);
    try {
      const webStream = upstream.body as unknown as import("stream/web").ReadableStream;
      await pipeline(Readable.fromWeb(webStream), createWriteStream(tmpPath));
      const st = statSync(tmpPath);
      if (st.size < 4096) {
        await unlinkAsync(tmpPath).catch(() => {});
        return null;
      }
      return {
        tmpPath,
        extension: ext,
        mimeType: inferMimeTypeFromExtension(ext),
      };
    } catch {
      await unlinkAsync(tmpPath).catch(() => {});
      return null;
    }
  } catch {
    return null;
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

  const prefix = `yt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  // Try Cobalt first if configured and healthy
  const fromCobalt = await downloadYouTubeViaCobalt(url, `${prefix}_cb`, {
    audio: false,
    quality: formatStr,
  });
  if (fromCobalt) {
    return fromCobalt.tmpPath;
  }

  const ffmpegPath = await resolveFfmpegPath();
  const hasFfmpeg = Boolean(ffmpegPath);
  const dir = tmpdir();
  const outputTemplate = join(dir, `${prefix}.%(ext)s`);
  const buildArgs = (profileIndex: number) => {
    const resolvedFormat = resolveYouTubeVideoFormatSelector(formatStr, hasFfmpeg, profileIndex > 0);
    const args = [
      "-f", resolvedFormat,
      "--no-playlist",
      "--no-warnings",
      "--no-check-certificates",
      "--concurrent-fragments", "4",
      "--socket-timeout", "12",
      ...getYtDlpYouTubeProfileArgs(profileIndex),
      ...getYtDlpFfmpegArgs(ffmpegPath),
      "-o", outputTemplate,
    ];
    if (ffmpegPath) {
      args.push("--merge-output-format", "mp4", "--remux-video", "mp4");
    }
    args.push("--", url);
    return args;
  };

  let lastErr: unknown = null;
  let botCheckHitCount = 0;

  try {
    for (let i = 0; i < YOUTUBE_YTDLP_CLIENT_PROFILES.length; i++) {
      if (i > 0) {
        cleanupTempByPrefix(dir, prefix);
      }
      try {
        await execYtDlp(buildArgs(i), { timeout: 120_000 });
        const found = findTempOutputByPrefix(dir, prefix);
        if (found) {
          return found.path;
        }
        lastErr = new Error("YouTube download produced no video file.");
      } catch (err) {
        lastErr = err;
        if (isYouTubeBotCheckError(err)) {
          botCheckHitCount++;
          // Try at most one alternate client profile after a bot-check (tv/safari can sometimes bypass web bot-check)
          if (botCheckHitCount >= 2 || (!hasYouTubeServerAuth() && botCheckHitCount >= 1)) {
            throw err;
          }
        }
        logger.warn({ err, url, profileIndex: i }, "youtube: muxed yt-dlp attempt failed, trying next client profile");
      }
    }
    throw lastErr ?? new Error("YouTube download produced no video file.");
  } catch (err) {
    cleanupTempByPrefix(dir, prefix);
    if (isYouTubeBotCheckError(err)) {
      const videoId = extractYouTubeVideoIdFromUrl(url);
      const openUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : "https://www.youtube.com/";
      throw new YouTubeBotCheckError(
        hasYouTubeServerAuth()
          ? "YouTube rejected the server's configured session or cookies. Refresh YOUTUBE_COOKIES or COBALT_API_URL on the server, or download MP3 Audio instead."
          : "YouTube blocked direct video downloads from this server IP. Use MP3 Audio, download inside the Android app, or configure YOUTUBE_COOKIES / COBALT_API_URL on the server.",
        openUrl,
      );
    }
    throw err;
  }
}

export async function streamTempFile(tmpPath: string, res: import("express").Response): Promise<void> {
  try {
    const { size } = await statAsync(tmpPath);
    if (size <= 0) throw new Error("The downloaded media file is empty.");
    res.setHeader("Content-Length", size);
    if (!res.getHeader("Access-Control-Expose-Headers")) {
      res.setHeader(
        "Access-Control-Expose-Headers",
        "Content-Disposition, Content-Length, Content-Type",
      );
    }
    res.flushHeaders?.();
    await new Promise<void>((resolve, reject) => {
      const rs = createReadStream(tmpPath, { highWaterMark: 256 * 1024 });
      const onClose = () => {
        if (!res.writableEnded) {
          rs.destroy();
          resolve();
        }
      };
      res.once("close", onClose);
      rs.pipe(res);
      rs.on("end", () => {
        res.off("close", onClose);
        resolve();
      });
      rs.on("error", (err) => {
        res.off("close", onClose);
        reject(err);
      });
    });
  } finally {
    await unlinkAsync(tmpPath).catch(() => {});
  }
}

/**
 * Extracts best audio stream to a temp file (MP3 when ffmpeg is present, native audio otherwise).
 * Falls back to Cobalt or SoundCloud audio matching when YouTube blocks datacenter server IPs.
 */
export async function downloadYouTubeAudio(
  url: string,
  metadata?: { title?: string; artist?: string; durationSec?: number },
): Promise<{ tmpPath: string; mimeType: string; extension: string }> {
  if (!isYouTubeUrl(url)) {
    throw new Error("Only YouTube video URLs are supported.");
  }

  const prefix = `yt_audio_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const dir = tmpdir();
  const ffmpegPath = await resolveFfmpegPath();

  // Tier 1: Cobalt API (if configured and healthy)
  const fromCobalt = await downloadYouTubeViaCobalt(url, `${prefix}_cb`, { audio: true });
  if (fromCobalt) {
    return fromCobalt;
  }

  // Tier 2: Direct YouTube yt-dlp extraction across client profiles (recovers from HTTP 403)
  const outputTemplate = join(dir, `${prefix}.%(ext)s`);
  let lastErr: unknown = null;
  let audioBotCheckCount = 0;

  for (let i = 0; i < 3; i++) {
    if (i > 0) {
      cleanupTempByPrefix(dir, prefix);
    }
    const args = [
      "-f",
      ffmpegPath ? "bestaudio/best" : "bestaudio[ext=m4a]/bestaudio/best",
      "--no-playlist",
      "--no-warnings",
      "--no-check-certificates",
      "--concurrent-fragments",
      "4",
      "--socket-timeout",
      "12",
      ...getYtDlpYouTubeProfileArgs(i),
      ...getYtDlpFfmpegArgs(ffmpegPath),
      "-o",
      outputTemplate,
    ];
    if (ffmpegPath) {
      args.push("--extract-audio", "--audio-format", "mp3", "--audio-quality", "192K");
    }
    args.push("--", url);

    try {
      await execYtDlp(args, { timeout: 90_000 });
      const found = findTempOutputByPrefix(dir, prefix);
      if (found) {
        return {
          tmpPath: found.path,
          extension: found.ext,
          mimeType: inferMimeTypeFromExtension(found.ext),
        };
      }
    } catch (err) {
      cleanupTempByPrefix(dir, prefix);
      lastErr = err;
      if (isYouTubeBotCheckError(err)) {
        audioBotCheckCount++;
        // Jump straight to fast SoundCloud fallback when server has no cookies/proxy and hits bot-check
        if (!hasYouTubeServerAuth() || audioBotCheckCount >= 2) break;
      }
      logger.warn({ err, url, profileIndex: i }, "youtube: direct yt-dlp audio attempt failed");
    }
  }
  logger.warn({ err: lastErr, url }, "youtube: direct yt-dlp audio failed, trying SoundCloud fallback");

  // Tier 3: SoundCloud audio match fallback when YouTube blocks server IP.
  // Reuse cached YouTube info first to avoid an unnecessary oEmbed round-trip.
  const cachedInfo = youtubeInfoCache.get(url.trim())?.info;
  let fallbackTitle = metadata?.title?.trim() || cachedInfo?.title?.trim() || "";
  let fallbackArtist = metadata?.artist?.trim() || cachedInfo?.channelName?.trim() || "";
  const resolvedDurationSec = metadata?.durationSec || (cachedInfo?.duration && cachedInfo.duration > 0 ? cachedInfo.duration : undefined);
  const isGenericTitle =
    !fallbackTitle ||
    fallbackTitle.length < 5 ||
    fallbackTitle === "YouTube Video" ||
    fallbackTitle === "YouTube Track";
  if (isGenericTitle || !fallbackArtist) {
    const oembed = await fetchYouTubeOEmbedMeta(url);
    if (oembed.title && (isGenericTitle || oembed.title.length > fallbackTitle.length)) {
      fallbackTitle = oembed.title;
    }
    if (!fallbackArtist && oembed.author) {
      fallbackArtist = oembed.author;
    }
  }

  if (fallbackTitle) {
    const fromSoundCloud = await downloadSoundCloudBestAudio({
      title: fallbackTitle,
      artist: fallbackArtist,
      durationSec: resolvedDurationSec,
      prefix: `${prefix}_sc`,
      ffmpegPath,
    });
    if (fromSoundCloud) {
      return fromSoundCloud;
    }
  }

  logger.error({ err: lastErr, url }, "youtube: audio download error");
  if (isYouTubeBotCheckError(lastErr)) {
    const videoId = extractYouTubeVideoIdFromUrl(url);
    const openUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : "https://www.youtube.com/";
    throw new YouTubeBotCheckError(
      hasYouTubeServerAuth()
        ? "YouTube rejected the server's configured session or cookies. Refresh YOUTUBE_COOKIES or COBALT_API_URL on the server."
        : "YouTube blocked direct audio downloads from this server IP. Download inside the Android app or configure YOUTUBE_COOKIES on the server.",
      openUrl,
    );
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error("Could not download YouTube audio right now.");
}
