import { execFile } from "child_process";
import { promisify } from "util";
import { unlink } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { logger } from "./logger";
import {
  extractFirstHttpUrl,
  isSafeDisplayThumbnailUrl,
  parseSafeHttpUrl,
  safeFetchWithRedirectAllowlist,
} from "./url-safety";

const execFileAsync = promisify(execFile);
const unlinkAsync = promisify(unlink);

const YT_DLP = process.env.YT_DLP_PATH ?? resolve(process.cwd(), "yt-dlp");

const SPOTIFY_EXACT_HOSTS = new Set([
  "open.spotify.com",
  "play.spotify.com",
  "spotify.com",
  "www.spotify.com",
  "spotify.link",
  "spoti.fi",
]);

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

  // Handle optional locale segment like /intl-en/track/<id> or /embed/playlist/<id>
  const segments = parsed.pathname.split("/").filter(Boolean);
  let idx = 0;
  if (segments[idx] && /^intl-[a-z]{2}(?:-[a-z]{2})?$/i.test(segments[idx])) {
    idx += 1;
  }
  if (segments[idx] === "embed" || segments[idx] === "embed-legacy") {
    idx += 1;
  }
  // Legacy user playlist URL: /user/<username>/playlist/<id>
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

  // Follow short links (spotify.link / spoti.fi) strictly within Spotify's allowlist.
  try {
    const { response, finalUrl } = await safeFetchWithRedirectAllowlist(parsed.toString(), {
      allowedExactHosts: SPOTIFY_EXACT_HOSTS,
      allowedSuffixes: ["spotify.com", "spotify.link", "spoti.fi"],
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
      const artist = (track.artists ?? []).map((a) => a.name).filter(Boolean).join(", ") || "Unknown Artist";
      const thumb = isSafeDisplayThumbnailUrl(track.album?.images?.[0]?.url, SPOTIFY_THUMBNAIL_SUFFIXES);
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

    // Playlist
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
          artist: (t.artists ?? []).map((a) => a.name).filter(Boolean).join(", ") || "Unknown Artist",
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

    // Fetch public page OG description for artist name if possible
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

/**
 * Resolves a Spotify track to its matching audio stream and extracts a 192K MP3 temp file.
 * Caller is responsible for streaming and deleting the returned temp file.
 */
export async function downloadSpotifyTrackAudio(options: {
  title: string;
  artist?: string;
  spotifyUrl?: string;
}): Promise<{ tmpPath: string; resolvedTitle: string }> {
  let title = sanitizeSearchTerm(options.title);
  let artist = sanitizeSearchTerm(options.artist ?? "");

  // If caller passed only a Spotify track URL, resolve its title/artist first.
  if (!title && options.spotifyUrl && isSpotifyUrl(options.spotifyUrl)) {
    const info = await fetchSpotifyInfo(options.spotifyUrl);
    const firstTrack = info?.tracks[0];
    if (firstTrack) {
      title = sanitizeSearchTerm(firstTrack.title);
      artist = sanitizeSearchTerm(firstTrack.artist);
    }
  }

  if (!title) {
    throw new Error("A track title or valid Spotify track URL is required.");
  }

  const baseQuery = artist ? `${artist} - ${title}` : title;
  const searchCandidates = [
    `ytsearch1:${baseQuery} official audio`,
    `ytsearch1:${baseQuery}`,
  ];

  let lastError: unknown = null;
  for (const searchTarget of searchCandidates) {
    const tmpPath = join(
      tmpdir(),
      `sp_audio_${Date.now()}_${Math.random().toString(36).slice(2)}.mp3`,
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
          "--match-filter", "duration < 1200",
          "-o", tmpPath,
          "--",
          searchTarget,
        ],
        { timeout: 180_000, maxBuffer: 4 * 1024 * 1024 },
      );
      return {
        tmpPath,
        resolvedTitle: baseQuery,
      };
    } catch (err) {
      await unlinkAsync(tmpPath).catch(() => {});
      lastError = err;
    }
  }

  logger.error({ err: lastError, title, artist }, "spotify: audio download failed");
  throw lastError instanceof Error
    ? lastError
    : new Error("Could not find a matching audio stream for this track.");
}
