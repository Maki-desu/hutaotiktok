import { createWriteStream, readdirSync, statSync, unlink } from "fs";
import { tmpdir } from "os";
import { extname, join } from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { promisify } from "util";
import { cobaltFetch, isConfiguredCobaltAvailable } from "./cobalt";
import { logger } from "./logger";
import { execYtDlp, getYtDlpFfmpegArgs, resolveFfmpegPath } from "./media-tools";
import {
  extractFirstHttpUrl,
  inferMimeTypeFromExtension,
  isPrivateOrReservedHost,
  isSafeDisplayThumbnailUrl,
  parseSafeHttpUrl,
  safeFetchWithRedirectAllowlist,
} from "./url-safety";

const unlinkAsync = promisify(unlink);

const SPOTIFY_EXACT_HOSTS = new Set([
  "open.spotify.com",
  "play.spotify.com",
  "spotify.com",
  "www.spotify.com",
  "spotify.link",
  "spotify.app.link",
  "spoti.fi",
]);

const YOUTUBE_BOT_BLOCK_COOLDOWN_MS = 10 * 60 * 1000;
let youtubeAudioBlockedUntil = 0;

function hasYouTubeAuthConfig(): boolean {
  return Boolean(
    process.env.YOUTUBE_COOKIES?.trim() ||
    process.env.YOUTUBE_COOKIES_FILE?.trim() ||
    process.env.YOUTUBE_PROXY?.trim(),
  );
}

function isYouTubeAudioCircuitOpen(): boolean {
  if (hasYouTubeAuthConfig()) return false;
  return Date.now() < youtubeAudioBlockedUntil;
}

function noteYouTubeAudioBotBlocked(): void {
  if (hasYouTubeAuthConfig()) return;
  youtubeAudioBlockedUntil = Date.now() + YOUTUBE_BOT_BLOCK_COOLDOWN_MS;
}

function cleanTrackTitleForSearch(title: string): string {
  return title
    .replace(/\s*\((?:feat\.?|ft\.?|with|official\s+[^)]*|remaster(?:ed)?[^)]*|single\s+version|radio\s+edit|explicit|clean)[^)]*\)/gi, " ")
    .replace(/\s*\[(?:feat\.?|ft\.?|with|official\s+[^\]]*|remaster(?:ed)?[^\]]*)\]/gi, " ")
    .replace(/\s+-\s+(?:remaster(?:ed)?.*|single\s+version|radio\s+edit|from\s+.*)$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

const SPOTIFY_THUMBNAIL_SUFFIXES = ["scdn.co", "spotifycdn.com", "spotify.com"];

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export type SpotifyEntityType = "track" | "playlist" | "album";

export interface SpotifyTrackItem {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  duration: number;
  thumbnail: string | null;
  spotifyUrl: string;
  previewUrl: string | null;
}

export interface SpotifyCollectionInfo {
  id: string;
  type: SpotifyEntityType;
  title: string;
  subtitle: string;
  thumbnail: string | null;
  sourceUrl: string;
  trackCount: number;
  truncated: boolean;
  tracks: SpotifyTrackItem[];
}

export interface ParsedSpotifyLink {
  type: SpotifyEntityType;
  id: string;
  canonicalUrl: string;
}

export function isSpotifyUrl(input: string): boolean {
  return parseSafeHttpUrl(input, SPOTIFY_EXACT_HOSTS) !== null;
}

export function parseSpotifyCanonicalUrl(input: string): ParsedSpotifyLink | null {
  const parsed = parseSafeHttpUrl(input, SPOTIFY_EXACT_HOSTS);
  if (!parsed) return null;

  const segments = parsed.pathname.split("/").filter(Boolean);
  let idx = 0;
  if (segments[idx] && /^intl-[a-z]{2}(?:-[a-z]{2})?$/i.test(segments[idx])) {
    idx += 1;
  }
  if (segments[idx] === "embed" || segments[idx] === "embed-legacy") {
    idx += 1;
  }
  if (segments[idx] === "user" && segments[idx + 2] === "playlist" && segments[idx + 3]) {
    const id = segments[idx + 3].replace(/[^a-zA-Z0-9]/g, "");
    if (id.length >= 10) {
      return {
        type: "playlist",
        id,
        canonicalUrl: `https://open.spotify.com/playlist/${id}`,
      };
    }
  }

  const rawType = segments[idx]?.toLowerCase();
  const rawId = segments[idx + 1]?.replace(/[^a-zA-Z0-9]/g, "");
  if (
    (rawType === "track" || rawType === "playlist" || rawType === "album") &&
    rawId &&
    rawId.length >= 10
  ) {
    return {
      type: rawType,
      id: rawId,
      canonicalUrl: `https://open.spotify.com/${rawType}/${rawId}`,
    };
  }
  return null;
}

async function resolveSpotifyLink(input: string): Promise<ParsedSpotifyLink | null> {
  const direct = parseSpotifyCanonicalUrl(input);
  if (direct) return direct;

  const cleaned = extractFirstHttpUrl(input);
  const parsed = parseSafeHttpUrl(cleaned, SPOTIFY_EXACT_HOSTS);
  if (!parsed) return null;

  try {
    const { response, finalUrl } = await safeFetchWithRedirectAllowlist(parsed.toString(), {
      allowedExactHosts: SPOTIFY_EXACT_HOSTS,
      allowedSuffixes: ["spotify.com", "spotify.link", "spotify.app.link", "spoti.fi"],
      headers: { "User-Agent": USER_AGENT },
      timeoutMs: 12_000,
      maxRedirects: 5,
    });
    const fromFinal = parseSpotifyCanonicalUrl(finalUrl);
    if (fromFinal) {
      try {
        await response.body?.cancel();
      } catch {
        /* ignore */
      }
      return fromFinal;
    }
    const html = await response.text();
    const canonicalMatch = html.match(
      /https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|playlist|album)\/([a-zA-Z0-9]{10,32})/i,
    );
    if (canonicalMatch) {
      const entityType = canonicalMatch[1].toLowerCase() as SpotifyEntityType;
      const entityId = canonicalMatch[2];
      return {
        type: entityType,
        id: entityId,
        canonicalUrl: `https://open.spotify.com/${entityType}/${entityId}`,
      };
    }
  } catch (err) {
    logger.warn({ err, input }, "spotify: short link resolution failed");
  }
  return null;
}

let spotifyApiTokenCache: { token: string; expiresAt: number } | null = null;

async function getSpotifyWebApiToken(): Promise<string | null> {
  const clientId = process.env.SPOTIFY_CLIENT_ID?.trim();
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;

  if (spotifyApiTokenCache && spotifyApiTokenCache.expiresAt > Date.now() + 15_000) {
    return spotifyApiTokenCache.token;
  }

  try {
    const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    const resp = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${credentials}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) return null;
    spotifyApiTokenCache = {
      token: data.access_token,
      expiresAt: Date.now() + Math.max(60, (data.expires_in ?? 3600) - 60) * 1000,
    };
    return data.access_token;
  } catch {
    return null;
  }
}

interface SpotifyApiImage {
  url?: string;
}

interface SpotifyApiArtist {
  name?: string;
}

interface SpotifyApiTrack {
  id?: string;
  name?: string;
  duration_ms?: number;
  preview_url?: string | null;
  artists?: SpotifyApiArtist[];
  album?: {
    name?: string;
    images?: SpotifyApiImage[];
  };
  external_urls?: { spotify?: string };
}

async function fetchFromSpotifyWebApi(
  link: ParsedSpotifyLink,
): Promise<SpotifyCollectionInfo | null> {
  const token = await getSpotifyWebApiToken();
  if (!token) return null;

  const headers = { Authorization: `Bearer ${token}` };
  try {
    if (link.type === "track") {
      const resp = await fetch(`https://api.spotify.com/v1/tracks/${link.id}`, {
        headers,
        signal: AbortSignal.timeout(12_000),
      });
      if (!resp.ok) return null;
      const track = (await resp.json()) as SpotifyApiTrack;
      const artist =
        (track.artists ?? []).map((a) => a.name).filter(Boolean).join(", ") || "Unknown Artist";
      const thumb = isSafeDisplayThumbnailUrl(
        track.album?.images?.[0]?.url,
        SPOTIFY_THUMBNAIL_SUFFIXES,
      );
      const item: SpotifyTrackItem = {
        id: track.id || link.id,
        title: track.name || "Spotify Track",
        artist,
        album: track.album?.name ?? null,
        duration: Math.round((track.duration_ms ?? 0) / 1000),
        thumbnail: thumb,
        spotifyUrl: track.external_urls?.spotify || link.canonicalUrl,
        previewUrl: track.preview_url ?? null,
      };
      return {
        id: link.id,
        type: "track",
        title: item.title,
        subtitle: artist,
        thumbnail: thumb,
        sourceUrl: link.canonicalUrl,
        trackCount: 1,
        truncated: false,
        tracks: [item],
      };
    }

    if (link.type === "album") {
      const resp = await fetch(`https://api.spotify.com/v1/albums/${link.id}`, {
        headers,
        signal: AbortSignal.timeout(15_000),
      });
      if (!resp.ok) return null;
      const album = (await resp.json()) as {
        id?: string;
        name?: string;
        artists?: SpotifyApiArtist[];
        images?: SpotifyApiImage[];
        total_tracks?: number;
        tracks?: { items?: SpotifyApiTrack[]; next?: string | null };
      };
      const thumb = isSafeDisplayThumbnailUrl(album.images?.[0]?.url, SPOTIFY_THUMBNAIL_SUFFIXES);
      const albumArtist =
        (album.artists ?? []).map((a) => a.name).filter(Boolean).join(", ") || "Unknown Artist";
      const collected: SpotifyTrackItem[] = [];
      const pushTracks = (items: SpotifyApiTrack[] | undefined) => {
        for (const t of items ?? []) {
          if (!t?.name) continue;
          const tId = t.id || `alb-${collected.length + 1}`;
          collected.push({
            id: tId,
            title: t.name,
            artist: (t.artists ?? []).map((a) => a.name).filter(Boolean).join(", ") || albumArtist,
            album: album.name ?? null,
            duration: Math.round((t.duration_ms ?? 0) / 1000),
            thumbnail: thumb,
            spotifyUrl: t.external_urls?.spotify || `https://open.spotify.com/track/${tId}`,
            previewUrl: t.preview_url ?? null,
          });
        }
      };
      pushTracks(album.tracks?.items);

      let nextUrl = album.tracks?.next ?? null;
      while (nextUrl && collected.length < 150) {
        const nextParsed = parseSafeHttpUrl(nextUrl, new Set(["api.spotify.com"]));
        if (!nextParsed) break;
        const nextResp = await fetch(nextParsed.toString(), {
          headers,
          signal: AbortSignal.timeout(12_000),
        });
        if (!nextResp.ok) break;
        const page = (await nextResp.json()) as { items?: SpotifyApiTrack[]; next?: string | null };
        pushTracks(page.items);
        nextUrl = page.next ?? null;
      }

      const totalCount = album.total_tracks ?? collected.length;
      return {
        id: link.id,
        type: "album",
        title: album.name || "Spotify Album",
        subtitle: albumArtist,
        thumbnail: thumb,
        sourceUrl: link.canonicalUrl,
        trackCount: totalCount,
        truncated: totalCount > collected.length,
        tracks: collected.slice(0, 150),
      };
    }

    const resp = await fetch(`https://api.spotify.com/v1/playlists/${link.id}`, {
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) return null;
    const playlist = (await resp.json()) as {
      id?: string;
      name?: string;
      owner?: { display_name?: string };
      images?: SpotifyApiImage[];
      tracks?: {
        total?: number;
        items?: Array<{ track?: SpotifyApiTrack | null }>;
        next?: string | null;
      };
    };
    const coverThumb = isSafeDisplayThumbnailUrl(
      playlist.images?.[0]?.url,
      SPOTIFY_THUMBNAIL_SUFFIXES,
    );
    const collected: SpotifyTrackItem[] = [];
    const pushItems = (items: Array<{ track?: SpotifyApiTrack | null }> | undefined) => {
      for (const entry of items ?? []) {
        const t = entry?.track;
        if (!t?.name) continue;
        const tId = t.id || `pl-${collected.length + 1}`;
        collected.push({
          id: tId,
          title: t.name,
          artist:
            (t.artists ?? []).map((a) => a.name).filter(Boolean).join(", ") || "Unknown Artist",
          album: t.album?.name ?? null,
          duration: Math.round((t.duration_ms ?? 0) / 1000),
          thumbnail:
            isSafeDisplayThumbnailUrl(t.album?.images?.[0]?.url, SPOTIFY_THUMBNAIL_SUFFIXES) ??
            coverThumb,
          spotifyUrl: t.external_urls?.spotify || `https://open.spotify.com/track/${tId}`,
          previewUrl: t.preview_url ?? null,
        });
      }
    };
    pushItems(playlist.tracks?.items);

    let nextUrl = playlist.tracks?.next ?? null;
    while (nextUrl && collected.length < 150) {
      const nextParsed = parseSafeHttpUrl(nextUrl, new Set(["api.spotify.com"]));
      if (!nextParsed) break;
      const nextResp = await fetch(nextParsed.toString(), {
        headers,
        signal: AbortSignal.timeout(12_000),
      });
      if (!nextResp.ok) break;
      const page = (await nextResp.json()) as {
        items?: Array<{ track?: SpotifyApiTrack | null }>;
        next?: string | null;
      };
      pushItems(page.items);
      nextUrl = page.next ?? null;
    }

    const totalCount = playlist.tracks?.total ?? collected.length;
    return {
      id: link.id,
      type: "playlist",
      title: playlist.name || "Spotify Playlist",
      subtitle: playlist.owner?.display_name || "Spotify Playlist",
      thumbnail: coverThumb,
      sourceUrl: link.canonicalUrl,
      trackCount: totalCount,
      truncated: totalCount > collected.length,
      tracks: collected.slice(0, 150),
    };
  } catch (err) {
    logger.warn({ err, link }, "spotify: web api fetch failed, falling back to public embed");
    return null;
  }
}

interface SpotifyEmbedVisualImage {
  url?: string;
}

interface SpotifyEmbedTrack {
  uri?: string;
  uid?: string;
  title?: string;
  subtitle?: string;
  duration?: number;
  audioPreview?: { url?: string };
}

interface SpotifyEmbedEntity {
  id?: string;
  type?: string;
  name?: string;
  title?: string;
  subtitle?: string;
  duration?: number;
  artists?: Array<{ name?: string }>;
  visualIdentity?: { image?: SpotifyEmbedVisualImage[] };
  coverArt?: { sources?: SpotifyEmbedVisualImage[] };
  audioPreview?: { url?: string };
  trackList?: SpotifyEmbedTrack[];
}

function extractSpotifyTrackIdFromUri(uri: string | undefined, fallback: string): string {
  if (!uri) return fallback;
  const parts = uri.split(":");
  const last = parts[parts.length - 1]?.replace(/[^a-zA-Z0-9]/g, "");
  return last || fallback;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function extractNextDataEntity(html: string): SpotifyEmbedEntity | null {
  const match = html.match(
    /<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (!match?.[1]) return null;

  try {
    const parsed = JSON.parse(match[1]) as {
      props?: {
        pageProps?: {
          state?: {
            data?: {
              entity?: SpotifyEmbedEntity;
            };
          };
        };
      };
    };
    return parsed?.props?.pageProps?.state?.data?.entity ?? null;
  } catch {
    return null;
  }
}

async function fetchFromSpotifyEmbed(
  link: ParsedSpotifyLink,
): Promise<SpotifyCollectionInfo | null> {
  const embedUrl = `https://open.spotify.com/embed/${link.type}/${link.id}`;
  try {
    const resp = await fetch(embedUrl, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    const entity = extractNextDataEntity(html);
    if (!entity) return null;

    const rawCover =
      entity.visualIdentity?.image?.[0]?.url ??
      entity.coverArt?.sources?.[0]?.url ??
      null;
    const thumbnail = isSafeDisplayThumbnailUrl(rawCover, SPOTIFY_THUMBNAIL_SUFFIXES);

    const entityTitle = decodeHtmlEntities(entity.name || entity.title || "Spotify");
    const entityArtists = (entity.artists ?? [])
      .map((a) => a.name)
      .filter((n): n is string => Boolean(n && n.trim()))
      .join(", ");
    const entitySubtitle = decodeHtmlEntities(
      entity.subtitle || entityArtists || (link.type === "playlist" ? "Spotify Playlist" : "Spotify"),
    );

    if (link.type === "track") {
      const trackArtist = entityArtists || entitySubtitle || "Unknown Artist";
      const trackItem: SpotifyTrackItem = {
        id: entity.id || link.id,
        title: entityTitle,
        artist: trackArtist,
        album: null,
        duration: Math.round((entity.duration ?? 0) / 1000),
        thumbnail,
        spotifyUrl: link.canonicalUrl,
        previewUrl: entity.audioPreview?.url ?? null,
      };
      return {
        id: link.id,
        type: "track",
        title: entityTitle,
        subtitle: trackArtist,
        thumbnail,
        sourceUrl: link.canonicalUrl,
        trackCount: 1,
        truncated: false,
        tracks: [trackItem],
      };
    }

    const rawTracks = Array.isArray(entity.trackList) ? entity.trackList : [];
    const tracks: SpotifyTrackItem[] = rawTracks
      .filter((item) => Boolean(item && item.title))
      .map((item, idx) => {
        const trackId = extractSpotifyTrackIdFromUri(
          item.uri || item.uid,
          `${link.id}-${idx + 1}`,
        );
        return {
          id: trackId,
          title: decodeHtmlEntities(item.title || `Track ${idx + 1}`),
          artist: decodeHtmlEntities(
            (item.subtitle || entityArtists || "Unknown Artist").replace(/\u00a0/g, " "),
          ),
          album: link.type === "album" ? entityTitle : null,
          duration: Math.round((item.duration ?? 0) / 1000),
          thumbnail,
          spotifyUrl:
            item.uri && item.uri.startsWith("spotify:track:")
              ? `https://open.spotify.com/track/${trackId}`
              : link.canonicalUrl,
          previewUrl: item.audioPreview?.url ?? null,
        };
      });

    if (tracks.length === 0) return null;

    return {
      id: link.id,
      type: link.type,
      title: entityTitle,
      subtitle: entitySubtitle,
      thumbnail,
      sourceUrl: link.canonicalUrl,
      trackCount: tracks.length,
      truncated: tracks.length >= 100,
      tracks,
    };
  } catch (err) {
    logger.warn({ err, link }, "spotify: embed extraction failed");
    return null;
  }
}

async function fetchFromSpotifyOEmbed(
  link: ParsedSpotifyLink,
): Promise<SpotifyCollectionInfo | null> {
  if (link.type !== "track") return null;
  try {
    const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(link.canonicalUrl)}`;
    const resp = await fetch(oembedUrl, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      title?: string;
      thumbnail_url?: string;
    };
    if (!data.title) return null;
    const thumb = isSafeDisplayThumbnailUrl(data.thumbnail_url, SPOTIFY_THUMBNAIL_SUFFIXES);

    let artist = "Spotify";
    try {
      const pageResp = await fetch(link.canonicalUrl, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(8_000),
      });
      if (pageResp.ok) {
        const html = await pageResp.text();
        const descMatch = html.match(
          /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i,
        );
        if (descMatch?.[1]) {
          const firstPart = decodeHtmlEntities(descMatch[1]).split("·")[0]?.trim();
          if (firstPart) artist = firstPart;
        }
      }
    } catch {
      /* ignore */
    }

    return {
      id: link.id,
      type: "track",
      title: data.title,
      subtitle: artist,
      thumbnail: thumb,
      sourceUrl: link.canonicalUrl,
      trackCount: 1,
      truncated: false,
      tracks: [
        {
          id: link.id,
          title: data.title,
          artist,
          album: null,
          duration: 0,
          thumbnail: thumb,
          spotifyUrl: link.canonicalUrl,
          previewUrl: null,
        },
      ],
    };
  } catch {
    return null;
  }
}

const SPOTIFY_INFO_CACHE_TTL_MS = 300_000;
const spotifyInfoCache = new Map<string, { expiresAt: number; info: SpotifyCollectionInfo }>();
const spotifyInfoInFlight = new Map<string, Promise<SpotifyCollectionInfo | null>>();

export async function fetchSpotifyInfo(rawUrl: string): Promise<SpotifyCollectionInfo | null> {
  if (!isSpotifyUrl(rawUrl)) return null;

  const link = await resolveSpotifyLink(rawUrl);
  if (!link) return null;

  const cacheKey = `${link.type}:${link.id}`;
  const cached = spotifyInfoCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.info;

  const existing = spotifyInfoInFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<SpotifyCollectionInfo | null> => {
    const info =
      (await fetchFromSpotifyWebApi(link)) ??
      (await fetchFromSpotifyEmbed(link)) ??
      (await fetchFromSpotifyOEmbed(link));

    if (info) {
      if (spotifyInfoCache.size >= 150) {
        const oldest = spotifyInfoCache.keys().next().value;
        if (oldest) spotifyInfoCache.delete(oldest);
      }
      spotifyInfoCache.set(cacheKey, {
        expiresAt: Date.now() + SPOTIFY_INFO_CACHE_TTL_MS,
        info,
      });
    }
    return info;
  })();

  spotifyInfoInFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    spotifyInfoInFlight.delete(cacheKey);
  }
}

function sanitizeSearchTerm(raw: string): string {
  return raw
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .replace(/[^\p{L}\p{N}\s\-&'(),.]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

const YOUTUBE_INNERTUBE_CLIENT = {
  clientName: "WEB",
  clientVersion: "2.20250101.00.00",
  hl: "en",
  gl: "US",
};

function isYouTubeBotCheckError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? `${err.message} ${(err as { stderr?: string }).stderr ?? ""}`
      : String(err ?? "");
  return /sign in to confirm|not a bot|login_required|bot detection|cookies/i.test(msg);
}

/**
 * Fast YouTube video search via public Innertube search endpoint (no yt-dlp subprocess needed).
 */
export async function searchYouTubeVideoId(query: string): Promise<string | null> {
  const cleanQuery = sanitizeSearchTerm(query);
  if (!cleanQuery) return null;
  try {
    const resp = await fetch("https://www.youtube.com/youtubei/v1/search?prettyPrint=false", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
        "Accept-Language": "en-US,en;q=0.9",
      },
      body: JSON.stringify({
        context: { client: YOUTUBE_INNERTUBE_CLIENT },
        query: cleanQuery,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as unknown;

    // Walk JSON to find the first playable videoRenderer with a reasonable duration (< 20m)
    const stack: unknown[] = [data];
    while (stack.length > 0) {
      const node = stack.pop();
      if (!node || typeof node !== "object") continue;
      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i -= 1) stack.push(node[i]);
        continue;
      }
      const rec = node as Record<string, unknown>;
      const vr = rec.videoRenderer as
        | { videoId?: string; lengthText?: { simpleText?: string } }
        | undefined;
      if (vr?.videoId && /^[a-zA-Z0-9_-]{11}$/.test(vr.videoId)) {
        const lenStr = vr.lengthText?.simpleText ?? "";
        const parts = lenStr.split(":").map((p) => Number.parseInt(p, 10));
        const secs =
          parts.length === 3
            ? parts[0] * 3600 + parts[1] * 60 + parts[2]
            : parts.length === 2
              ? parts[0] * 60 + parts[1]
              : 0;
        if (secs === 0 || (secs >= 25 && secs <= 1200)) {
          return vr.videoId;
        }
      }
      for (const val of Object.values(rec)) {
        if (val && typeof val === "object") stack.push(val);
      }
    }
  } catch (err) {
    logger.debug({ err, query: cleanQuery }, "spotify: innertube search failed");
  }
  return null;
}

export interface SoundCloudSearchEntry {
  url?: string;
  webpage_url?: string;
  title?: string;
  uploader?: string;
  duration?: number;
}

const UNWANTED_VARIANT_KEYWORDS = [
  "remix",
  "slowed",
  "reverb",
  "nightcore",
  "sped up",
  "speed up",
  "8d",
  "instrumental",
  "karaoke",
  "cover",
  "mashup",
  "acoustic",
  "live",
  "loop",
  "1 hour",
  "10 hours",
  "remake",
  "edit",
  "bootleg",
  "bass boosted",
];

function tokenizeForMatch(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

/**
 * Ranks SoundCloud flat-playlist search results to prefer genuine full-length tracks
 * matching the requested title, artist, and duration while avoiding 30-second Go+ previews.
 */
export function rankSoundCloudCandidates(
  entries: SoundCloudSearchEntry[],
  title: string,
  artist: string,
  targetDurationSec?: number,
): SoundCloudSearchEntry[] {
  const queryLower = `${artist} ${title}`.toLowerCase();
  const titleTokens = tokenizeForMatch(title);
  const artistTokens = tokenizeForMatch(artist);
  const expectsFullLength = !targetDurationSec || targetDurationSec >= 55;

  const scored = entries
    .filter((entry) => {
      const targetUrl = entry?.webpage_url || entry?.url;
      if (!targetUrl) return false;
      const dur = typeof entry.duration === "number" ? entry.duration : 0;
      if (dur > 1200) return false;
      if (expectsFullLength && dur > 0 && dur <= 35) return false; // skip 30s Go+ previews
      return true;
    })
    .map((entry) => {
      const candText = `${entry.title ?? ""} ${entry.uploader ?? ""}`.toLowerCase();
      let score = 0;

      for (const tok of titleTokens) {
        if (candText.includes(tok)) score += 12;
      }
      for (const tok of artistTokens) {
        if (candText.includes(tok)) score += 8;
      }

      const dur = typeof entry.duration === "number" ? entry.duration : 0;
      if (targetDurationSec && targetDurationSec > 0 && dur > 0) {
        const diff = Math.abs(dur - targetDurationSec);
        if (diff <= 10) score += 35;
        else if (diff <= 25) score += 22;
        else if (diff <= 60) score += 10;
        else if (diff > 180) score -= 20;
      } else if (dur >= 90 && dur <= 420) {
        score += 15;
      }

      for (const kw of UNWANTED_VARIANT_KEYWORDS) {
        if (candText.includes(kw) && !queryLower.includes(kw)) {
          score -= 10;
        }
      }

      return { entry, score };
    })
    .sort((a, b) => b.score - a.score);

  return scored.map((s) => s.entry);
}

function findDownloadedTempFile(dir: string, prefix: string): { path: string; ext: string } | null {
  try {
    const names = readdirSync(dir);
    for (const name of names) {
      if (!name.startsWith(prefix)) continue;
      if (name.endsWith(".part") || name.endsWith(".ytdl") || name.endsWith(".temp")) continue;
      const fullPath = join(dir, name);
      const st = statSync(fullPath);
      if (st.isFile() && st.size > 0) {
        const ext = extname(name).replace(/^\./, "").toLowerCase() || "mp3";
        return { path: fullPath, ext };
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

function cleanupTempPrefix(dir: string, prefix: string): void {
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

async function downloadAudioTargetWithYtDlp(
  target: string,
  prefix: string,
  ffmpegPath: string | null,
  options?: { isYouTube?: boolean; timeoutMs?: number },
): Promise<{ tmpPath: string; extension: string; mimeType: string }> {
  const dir = tmpdir();
  const outputTemplate = join(dir, `${prefix}.%(ext)s`);

  const args = [
    "-f",
    ffmpegPath ? "bestaudio/best" : "bestaudio[ext=m4a]/bestaudio[ext=mp3]/bestaudio/best",
    "--no-playlist",
    "--no-warnings",
    "--match-filter",
    "duration < 1200",
    "--socket-timeout",
    "15",
    ...(options?.isYouTube ? ["--js-runtimes", "node"] : []),
    ...getYtDlpFfmpegArgs(ffmpegPath),
    "-o",
    outputTemplate,
  ];

  if (ffmpegPath) {
    args.push(
      "--extract-audio",
      "--audio-format",
      "mp3",
      "--audio-quality",
      "192K",
    );
  }
  args.push("--", target);

  try {
    await execYtDlp(args, {
      timeout: options?.timeoutMs ?? (options?.isYouTube ? 35_000 : 90_000),
      maxBuffer: 4 * 1024 * 1024,
    });
    const found = findDownloadedTempFile(dir, prefix);
    if (!found) {
      throw new Error("Audio extractor completed without producing an output file.");
    }
    return {
      tmpPath: found.path,
      extension: found.ext,
      mimeType: inferMimeTypeFromExtension(found.ext),
    };
  } catch (err) {
    cleanupTempPrefix(dir, prefix);
    throw err;
  }
}

async function downloadSpotifyAudioViaMusicFab(
  spotifyUrl: string,
  prefix: string,
): Promise<{ tmpPath: string; extension: string; mimeType: string } | null> {
  const canonical = parseSpotifyCanonicalUrl(spotifyUrl);
  if (!canonical || canonical.type !== "track") return null;

  try {
    const res = await fetch("https://musicfab.io/api/spotify", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Origin: "https://musicfab.io",
        Referer: "https://musicfab.io/",
        "User-Agent": USER_AGENT,
      },
      body: JSON.stringify({ url: canonical.canonicalUrl }),
      signal: AbortSignal.timeout(18_000),
    });
    if (!res.ok) return null;

    const payload = (await res.json().catch(() => null)) as {
      data?: {
        metadata?: {
          download?: string;
          extension?: string;
          audioKind?: string;
          audioDurationMs?: number;
        };
        track?: {
          downloadUrl?: string;
          extension?: string;
          audioKind?: string;
          audioDurationMs?: number;
        };
      };
    } | null;

    const trackMeta = payload?.data?.track ?? payload?.data?.metadata;
    const rawDownload = payload?.data?.track?.downloadUrl ?? payload?.data?.metadata?.download;
    if (!rawDownload || typeof rawDownload !== "string") return null;

    // Avoid saving 30-second previews when a full track is expected
    if (
      trackMeta?.audioKind &&
      trackMeta.audioKind !== "full" &&
      typeof trackMeta.audioDurationMs === "number" &&
      trackMeta.audioDurationMs < 45_000
    ) {
      return null;
    }

    const audioUrl = rawDownload.startsWith("/")
      ? `https://musicfab.io${rawDownload}`
      : rawDownload;
    const safeAudioUrl = parseSafeHttpUrl(audioUrl, undefined, ["musicfab.io"]);
    if (!safeAudioUrl) return null;

    const { response: audioRes } = await safeFetchWithRedirectAllowlist(safeAudioUrl.toString(), {
      allowedSuffixes: ["musicfab.io"],
      headers: {
        "User-Agent": USER_AGENT,
        Referer: "https://musicfab.io/",
        Accept: "audio/*,*/*;q=0.8",
      },
      timeoutMs: 45_000,
      maxRedirects: 4,
    });
    if (!audioRes.ok || !audioRes.body) return null;
    const ct = (audioRes.headers.get("content-type") ?? "").toLowerCase();
    if (ct.includes("text/html") || ct.includes("application/json")) {
      await audioRes.body.cancel().catch(() => {});
      return null;
    }

    const extRaw = (trackMeta?.extension ?? "").replace(/^\./, "").toLowerCase();
    const ext =
      extRaw === "m4a" || ct.includes("mp4") || ct.includes("m4a")
        ? "m4a"
        : "mp3";
    const tmpPath = join(tmpdir(), `${prefix}_mf.${ext}`);
    try {
      const webStream = audioRes.body as unknown as import("stream/web").ReadableStream;
      await pipeline(Readable.fromWeb(webStream), createWriteStream(tmpPath));
      const st = statSync(tmpPath);
      if (st.size < 32_768) {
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
  } catch (err) {
    logger.debug({ err, spotifyUrl: canonical.canonicalUrl }, "spotify: direct musicfab resolver failed");
    return null;
  }
}

async function downloadFromCobaltToTemp(
  youtubeUrl: string,
  prefix: string,
): Promise<{ tmpPath: string; extension: string; mimeType: string } | null> {
  if (!isConfiguredCobaltAvailable()) return null;
  try {
    const result = await cobaltFetch(youtubeUrl, {
      downloadMode: "audio",
      audioFormat: "mp3",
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
      headers: { "User-Agent": USER_AGENT },
      redirect: "error",
      signal: AbortSignal.timeout(90_000),
    });
    if (!upstream.ok || !upstream.body) return null;
    const ct = (upstream.headers.get("content-type") ?? "").toLowerCase();
    if (ct.includes("text/html") || ct.includes("application/json")) return null;

    const ext = ct.includes("mp4") || ct.includes("m4a") ? "m4a" : "mp3";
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

export async function downloadSoundCloudBestAudio(options: {
  title: string;
  artist?: string;
  durationSec?: number;
  prefix: string;
  ffmpegPath: string | null;
}): Promise<{ tmpPath: string; extension: string; mimeType: string } | null> {
  const cleanedTitle = cleanTrackTitleForSearch(options.title);
  const primaryArtist = (options.artist ?? "").split(",")[0]?.trim() || "";
  const baseQuery = options.artist
    ? `${options.artist} ${options.title}`
    : options.title;
  const simplifiedQuery = primaryArtist
    ? `${primaryArtist} ${cleanedTitle || options.title}`
    : cleanedTitle || options.title;
  const searchQueries = Array.from(
    new Set([
      `scsearch10:${baseQuery}`,
      ...(simplifiedQuery !== baseQuery ? [`scsearch8:${simplifiedQuery}`] : []),
      ...(options.artist ? [`scsearch8:${cleanedTitle || options.title} ${primaryArtist || options.artist}`] : []),
    ]),
  );

  for (const sq of searchQueries) {
    try {
      const { stdout } = await execYtDlp(
        [
          "--flat-playlist",
          "--dump-single-json",
          "--no-warnings",
          "--socket-timeout",
          "12",
          "--",
          sq,
        ],
        { timeout: 25_000, maxBuffer: 6 * 1024 * 1024 },
      );
      const parsed = JSON.parse(stdout) as { entries?: SoundCloudSearchEntry[] };
      const entries = Array.isArray(parsed.entries) ? parsed.entries : [];
      const ranked = rankSoundCloudCandidates(
        entries,
        options.title,
        options.artist ?? "",
        options.durationSec,
      );

      for (const candidate of ranked.slice(0, 3)) {
        const rawTargetUrl = candidate.webpage_url || candidate.url;
        if (!rawTargetUrl) continue;
        const safeTarget = parseSafeHttpUrl(rawTargetUrl, undefined, ["soundcloud.com"]);
        if (!safeTarget) continue;
        const targetUrl = safeTarget.toString();
        try {
          const downloaded = await downloadAudioTargetWithYtDlp(
            targetUrl,
            `${options.prefix}_sc_${Math.random().toString(36).slice(2, 6)}`,
            options.ffmpegPath,
          );
          const st = statSync(downloaded.tmpPath);
          if (st.size >= 16_384) {
            return downloaded;
          }
          await unlinkAsync(downloaded.tmpPath).catch(() => {});
        } catch (err) {
          logger.debug({ err, targetUrl }, "spotify: soundcloud candidate download failed");
        }
      }
    } catch (err) {
      logger.debug({ err, sq }, "spotify: soundcloud search failed");
    }
  }
  return null;
}

/**
 * Resolves a Spotify track to its matching audio stream and writes a temp audio file.
 * Uses a multi-tier pipeline (direct full-track Spotify resolver -> SoundCloud/YouTube with
 * datacenter bot-check circuit breaker -> Cobalt if configured) so downloads stay fast and
 * reliable even on datacenter IPs like Render.
 * Caller is responsible for streaming and deleting the returned temp file.
 */
export async function downloadSpotifyTrackAudio(options: {
  title: string;
  artist?: string;
  spotifyUrl?: string;
  durationSec?: number;
}): Promise<{ tmpPath: string; resolvedTitle: string; mimeType: string; extension: string }> {
  let title = sanitizeSearchTerm(options.title);
  let artist = sanitizeSearchTerm(options.artist ?? "");
  let resolvedSpotifyUrl = options.spotifyUrl?.trim() || undefined;
  let durationSec =
    typeof options.durationSec === "number" && Number.isFinite(options.durationSec) && options.durationSec > 0
      ? Math.round(options.durationSec)
      : undefined;

  if ((!title || !durationSec) && resolvedSpotifyUrl && isSpotifyUrl(resolvedSpotifyUrl)) {
    const info = await fetchSpotifyInfo(resolvedSpotifyUrl);
    const firstTrack = info?.tracks[0];
    if (firstTrack) {
      if (!title) title = sanitizeSearchTerm(firstTrack.title);
      if (!artist) artist = sanitizeSearchTerm(firstTrack.artist);
      if (!durationSec && firstTrack.duration > 0) durationSec = firstTrack.duration;
      if (firstTrack.spotifyUrl) resolvedSpotifyUrl = firstTrack.spotifyUrl;
    }
  }

  if (!title) {
    throw new Error("A track title or valid Spotify track URL is required.");
  }

  const baseQuery = artist ? `${artist} - ${title}` : title;
  const runId = `sp_audio_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  // Tier 1: Direct Spotify track MP3 resolver (fast & immune to YouTube datacenter bot checks)
  if (resolvedSpotifyUrl && isSpotifyUrl(resolvedSpotifyUrl)) {
    const directSpotifyAudio = await downloadSpotifyAudioViaMusicFab(resolvedSpotifyUrl, runId);
    if (directSpotifyAudio) {
      return { ...directSpotifyAudio, resolvedTitle: baseQuery };
    }
  }

  const ffmpegPath = await resolveFfmpegPath();
  let lastError: unknown = null;
  let triedSoundCloud = false;

  // When YouTube recently bot-blocked this server IP, jump straight to SoundCloud first
  // instead of wasting 15–25s per track on failing YouTube requests.
  if (isYouTubeAudioCircuitOpen()) {
    triedSoundCloud = true;
    const fromSoundCloudFirst = await downloadSoundCloudBestAudio({
      title,
      artist,
      durationSec,
      prefix: runId,
      ffmpegPath,
    });
    if (fromSoundCloudFirst) {
      return { ...fromSoundCloudFirst, resolvedTitle: baseQuery };
    }
  }

  // Tier 2: YouTube Innertube search -> Cobalt (if configured) -> YouTube yt-dlp
  const videoId =
    (await searchYouTubeVideoId(`${baseQuery} official audio`)) ??
    (await searchYouTubeVideoId(baseQuery));

  if (videoId) {
    const ytUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const fromCobalt = await downloadFromCobaltToTemp(ytUrl, `${runId}_cb`);
    if (fromCobalt) {
      return { ...fromCobalt, resolvedTitle: baseQuery };
    }

    if (!isYouTubeAudioCircuitOpen()) {
      try {
        const fromYt = await downloadAudioTargetWithYtDlp(ytUrl, `${runId}_yt`, ffmpegPath, {
          isYouTube: true,
          timeoutMs: 35_000,
        });
        return { ...fromYt, resolvedTitle: baseQuery };
      } catch (err) {
        lastError = err;
        const botBlocked = isYouTubeBotCheckError(err);
        if (botBlocked) noteYouTubeAudioBotBlocked();
        logger.warn(
          { err, videoId, botBlocked },
          "spotify: youtube audio download failed, falling back to SoundCloud",
        );
      }
    }
  } else if (!isYouTubeAudioCircuitOpen()) {
    try {
      const fromYtSearch = await downloadAudioTargetWithYtDlp(
        `ytsearch1:${baseQuery} official audio`,
        `${runId}_yts`,
        ffmpegPath,
        { isYouTube: true, timeoutMs: 35_000 },
      );
      return { ...fromYtSearch, resolvedTitle: baseQuery };
    } catch (err) {
      lastError = err;
      if (isYouTubeBotCheckError(err)) noteYouTubeAudioBotBlocked();
      logger.warn({ err, baseQuery }, "spotify: ytsearch1 audio download failed, falling back to SoundCloud");
    }
  }

  // Tier 3: SoundCloud full-length track matching (works reliably on Render / datacenter IPs)
  if (!triedSoundCloud) {
    const fromSoundCloud = await downloadSoundCloudBestAudio({
      title,
      artist,
      durationSec,
      prefix: runId,
      ffmpegPath,
    });
    if (fromSoundCloud) {
      return { ...fromSoundCloud, resolvedTitle: baseQuery };
    }
  }

  logger.error({ err: lastError, title, artist }, "spotify: all audio download sources failed");
  throw new Error("Could not find a downloadable audio stream for this Spotify track right now.");
}
