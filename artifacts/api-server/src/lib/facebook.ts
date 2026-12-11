import { readdir, stat, unlink } from "fs/promises";
import { tmpdir } from "os";
import { extname, join } from "path";
import { logger } from "./logger";
import { cobaltFetch, hasConfiguredCobaltApi } from "./cobalt";
import { execYtDlp, getYtDlpFfmpegArgs, resolveFfmpegPath } from "./media-tools";
import { raceFirstTruthy } from "./stream-helpers";

const FACEBOOK_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

const FACEBOOK_INFO_CACHE_TTL_MS = 300_000;
const facebookInfoCache = new Map<string, { expiresAt: number; info: FacebookVideoInfo }>();
const facebookInfoInFlight = new Map<string, Promise<FacebookVideoInfo | null>>();

const FACEBOOK_PAGE_HOSTS = new Set([
  "facebook.com",
  "www.facebook.com",
  "m.facebook.com",
  "mbasic.facebook.com",
  "web.facebook.com",
  "fb.watch",
  "www.fb.watch",
  "fb.com",
  "www.fb.com",
]);

export interface FacebookVideoInfo {
  title: string;
  thumbnail: string | null;
  hdUrl: string | null;
  sdUrl: string | null;
}

export interface FacebookAudioDownload {
  tmpPath: string;
  contentType: string;
  extension: string;
}

interface YtDlpFormat {
  url?: string;
  height?: number;
  vcodec?: string;
  acodec?: string;
}

interface YtDlpOutput {
  title?: string;
  thumbnail?: string;
  url?: string;
  formats?: YtDlpFormat[];
}

export function isFacebookUrl(input: string): boolean {
  try {
    const parsed = new URL(input.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    if (parsed.username || parsed.password) return false;
    const hostname = parsed.hostname.toLowerCase();
    return (
      FACEBOOK_PAGE_HOSTS.has(hostname) ||
      hostname.endsWith(".facebook.com") ||
      hostname.endsWith(".fb.watch")
    );
  } catch {
    return false;
  }
}

export function isAllowedFacebookMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      (parsed.port && parsed.port !== "443")
    ) {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === "fbcdn.net" ||
      host.endsWith(".fbcdn.net") ||
      host === "facebook.com" ||
      host.endsWith(".facebook.com")
    ) {
      return true;
    }

    const cobaltApiUrl = process.env.COBALT_API_URL?.trim();
    if (cobaltApiUrl) {
      try {
        const cobaltHost = new URL(cobaltApiUrl).hostname.toLowerCase();
        if (cobaltHost && host === cobaltHost) return true;
      } catch {
        // ignore invalid COBALT_API_URL
      }
    }
    return false;
  } catch {
    return false;
  }
}

function unescapeFacebookUrl(raw: string): string {
  return raw
    .replace(/\\u0026/gi, "&")
    .replace(/\\u002f/gi, "/")
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&")
    .trim();
}

function decodeHtmlText(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function extractFacebookMeta(html: string, propertyOrName: string): string | null {
  const escaped = propertyOrName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`, "i"),
  ];
  for (const regex of patterns) {
    const match = html.match(regex);
    if (match?.[1]) return decodeHtmlText(match[1]);
  }
  return null;
}

function extractJsonStringField(html: string, keys: readonly string[]): string | null {
  for (const key of keys) {
    const regex = new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])+)"`, "i");
    const match = html.match(regex);
    if (!match?.[1]) continue;
    const candidate = unescapeFacebookUrl(match[1]);
    if (isAllowedFacebookMediaUrl(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function extractFacebookVideoFromHtml(html: string): FacebookVideoInfo | null {
  if (!html || html.length < 100) return null;

  const rawHd = extractJsonStringField(html, [
    "browser_native_hd_url",
    "playable_url_quality_hd",
    "hd_src_no_ratelimit",
    "hd_src",
  ]);
  const rawSd = extractJsonStringField(html, [
    "browser_native_sd_url",
    "playable_url",
    "sd_src_no_ratelimit",
    "sd_src",
  ]);

  const hdUrl = rawHd ?? rawSd;
  const sdUrl = rawSd && rawSd !== hdUrl ? rawSd : null;
  if (!hdUrl) return null;

  const rawTitle =
    extractFacebookMeta(html, "og:title") ??
    extractFacebookMeta(html, "twitter:title") ??
    "Facebook Video";
  const title = rawTitle.replace(/\s*\|\s*Facebook.*$/i, "").trim() || "Facebook Video";

  const rawThumb =
    extractFacebookMeta(html, "og:image") ??
    extractFacebookMeta(html, "twitter:image");
  const thumbnail = rawThumb && isAllowedFacebookMediaUrl(rawThumb) ? rawThumb : null;

  return {
    title,
    thumbnail,
    hdUrl,
    sdUrl,
  };
}

async function fetchViaDirectHtml(url: string, signal: AbortSignal): Promise<FacebookVideoInfo | null> {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": FACEBOOK_USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Sec-Fetch-Mode": "navigate",
      },
      redirect: "follow",
      signal: AbortSignal.any([signal, AbortSignal.timeout(6_500)]),
    });
    if (!res.ok) {
      await res.body?.cancel();
      return null;
    }
    const html = await res.text();
    return extractFacebookVideoFromHtml(html);
  } catch (err) {
    logger.debug({ err, url }, "facebook: direct HTML attempt failed");
    return null;
  }
}

async function fetchViaYtdlp(url: string): Promise<FacebookVideoInfo | null> {
  try {
    const { stdout } = await execYtDlp(
      [
        "--dump-single-json",
        "--no-playlist",
        "--no-warnings",
        "--no-check-certificates",
        "--socket-timeout", "12",
        "--add-header", "Referer:https://www.facebook.com/",
        "--",
        url,
      ],
      { timeout: 25_000, maxBuffer: 6 * 1024 * 1024 },
    );

    const data = JSON.parse(stdout) as YtDlpOutput;

    let hdUrl: string | null = null;
    let sdUrl: string | null = null;

    if (data.formats?.length) {
      const combined = data.formats
        .filter((f) => f.url && f.vcodec !== "none" && f.acodec !== "none")
        .sort((a, b) => (b.height ?? 0) - (a.height ?? 0));

      const rawHd = combined[0]?.url ?? data.url ?? null;
      hdUrl = rawHd && isAllowedFacebookMediaUrl(rawHd) ? rawHd : null;
      const sdFmt = combined.length > 1 ? combined[combined.length - 1] : null;
      const rawSd = sdFmt && sdFmt.url !== hdUrl ? sdFmt.url ?? null : null;
      sdUrl = rawSd && isAllowedFacebookMediaUrl(rawSd) ? rawSd : null;
    } else if (data.url && isAllowedFacebookMediaUrl(data.url)) {
      hdUrl = data.url;
    }

    if (!hdUrl) return null;

    return {
      title: data.title ?? "Facebook Video",
      thumbnail: data.thumbnail ?? null,
      hdUrl,
      sdUrl,
    };
  } catch (err) {
    logger.debug({ err, url }, "facebook: yt-dlp attempt failed");
    return null;
  }
}

async function fetchViaCobalt(url: string): Promise<FacebookVideoInfo | null> {
  if (!hasConfiguredCobaltApi()) return null;
  try {
    const result = await cobaltFetch(url, {
      downloadMode: "auto",
      apiUrl: process.env.COBALT_API_URL,
      apiKey: process.env.COBALT_API_KEY,
    });
    if (!result?.url || !isAllowedFacebookMediaUrl(result.url)) return null;

    return {
      title: "Facebook Video",
      thumbnail: null,
      hdUrl: result.url,
      sdUrl: null,
    };
  } catch (err) {
    logger.error({ err, url }, "facebook: cobalt attempt failed");
    return null;
  }
}

export async function fetchFacebookVideoInfo(url: string): Promise<FacebookVideoInfo | null> {
  if (!isFacebookUrl(url)) return null;
  const cacheKey = url.trim();
  const cached = facebookInfoCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.info;

  const existing = facebookInfoInFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<FacebookVideoInfo | null> => {
    const fastResult = await raceFirstTruthy<FacebookVideoInfo>(
      [
        (signal) => fetchViaDirectHtml(cacheKey, signal),
        () => fetchViaYtdlp(cacheKey),
      ],
      25_000,
    );
    const resolved = fastResult ?? (await fetchViaCobalt(cacheKey));
    if (resolved) {
      if (facebookInfoCache.size >= 200) {
        const oldest = facebookInfoCache.keys().next().value;
        if (oldest) facebookInfoCache.delete(oldest);
      }
      facebookInfoCache.set(cacheKey, { expiresAt: Date.now() + FACEBOOK_INFO_CACHE_TTL_MS, info: resolved });
    }
    return resolved;
  })();

  facebookInfoInFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    facebookInfoInFlight.delete(cacheKey);
  }
}

function mimeForAudioExt(ext: string): { contentType: string; extension: string } {
  const normalized = ext.replace(/^\./, "").toLowerCase();
  if (normalized === "mp3") return { contentType: "audio/mpeg", extension: "mp3" };
  if (normalized === "m4a" || normalized === "mp4") return { contentType: "audio/mp4", extension: "m4a" };
  if (normalized === "webm") return { contentType: "audio/webm", extension: "webm" };
  if (normalized === "opus" || normalized === "ogg") return { contentType: "audio/ogg", extension: normalized };
  return { contentType: "audio/mpeg", extension: normalized || "mp3" };
}

/**
 * Downloads Facebook audio reliably to a temp file (yt-dlp cannot post-process
 * to MP3 when writing to stdout with `-o -`).
 */
export async function downloadFacebookAudio(url: string): Promise<FacebookAudioDownload> {
  if (!isFacebookUrl(url)) {
    throw new Error("Only Facebook video URLs are supported.");
  }

  const prefix = `fb_audio_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const outputTemplate = join(tmpdir(), `${prefix}.%(ext)s`);
  const ffmpegPath = await resolveFfmpegPath();

  const args = [
    "-f", "bestaudio/best",
    "--no-playlist",
    "--concurrent-fragments", "4",
    "--no-warnings",
    "--no-check-certificates",
    "--socket-timeout", "20",
    "--add-header", "Referer:https://www.facebook.com/",
    "-o", outputTemplate,
  ];

  if (ffmpegPath) {
    args.push(
      ...getYtDlpFfmpegArgs(ffmpegPath),
      "--extract-audio",
      "--audio-format", "mp3",
      "--audio-quality", "0",
    );
  }

  args.push("--", url.trim());

  try {
    await execYtDlp(args, { timeout: 180_000, maxBuffer: 6 * 1024 * 1024 });

    const files = await readdir(tmpdir());
    const matched = files.find((name) => name.startsWith(`${prefix}.`) && !name.endsWith(".part"));
    if (!matched) {
      throw new Error("Could not extract audio from this Facebook video.");
    }
    const tmpPath = join(tmpdir(), matched);
    const info = await stat(tmpPath);
    if (info.size === 0) {
      await unlink(tmpPath).catch(() => {});
      throw new Error("Extracted Facebook audio file is empty.");
    }
    const { contentType, extension } = mimeForAudioExt(extname(matched));
    return { tmpPath, contentType, extension };
  } catch (err) {
    const files = await readdir(tmpdir()).catch(() => []);
    for (const name of files) {
      if (name.startsWith(`${prefix}.`)) {
        await unlink(join(tmpdir(), name)).catch(() => {});
      }
    }
    throw err;
  }
}
