export type DownloadPlatformId =
  | "tiktok"
  | "facebook"
  | "youtube"
  | "spotify"
  | "twitter"
  | "pinterest"
  | "instagram"
  | "reddit"
  | "threads"
  | "terabox";

export interface DownloadPlatformMeta {
  id: DownloadPlatformId;
  label: string;
  subtitle: string;
}

export const DOWNLOAD_PLATFORMS: readonly DownloadPlatformMeta[] = [
  { id: "tiktok", label: "TikTok", subtitle: "HD no-watermark video, photos & MP3" },
  { id: "facebook", label: "Facebook", subtitle: "Reels, Watch & public video posts" },
  { id: "youtube", label: "YouTube", subtitle: "Videos, Shorts, playlists & MP3 audio" },
  { id: "spotify", label: "Spotify", subtitle: "Tracks, albums & playlists (ZIP or folder)" },
  { id: "twitter", label: "X / Twitter", subtitle: "Post videos, GIFs & clips" },
  { id: "pinterest", label: "Pinterest", subtitle: "Video pins & idea boards" },
  { id: "instagram", label: "Instagram", subtitle: "Reels, clips & public posts" },
  { id: "reddit", label: "Reddit", subtitle: "Videos with audio, GIFs & images" },
  { id: "threads", label: "Threads", subtitle: "Public videos & photo posts" },
  { id: "terabox", label: "TeraBox", subtitle: "Videos, APKs, ZIPs, PDFs & shared files" },
] as const;

export const DEFAULT_UNAVAILABLE_DOWNLOADER_LABEL = "Problem · Not working properly";

export const UNAVAILABLE_STATUS_PRESETS: readonly string[] = [
  "Problem · Not working properly",
  "Broken",
  "Problem",
  "Not working properly",
  "Temporarily unavailable",
] as const;

const ALLOWED_IDS = new Set<string>(DOWNLOAD_PLATFORMS.map((item) => item.id));

export type UnavailableDownloadersMap = Partial<Record<DownloadPlatformId, string>>;

export function normalizeUnavailableDownloaders(
  raw: Record<string, string> | null | undefined,
): UnavailableDownloadersMap {
  if (!raw || typeof raw !== "object") return {};
  const result: UnavailableDownloadersMap = {};
  for (const [key, value] of Object.entries(raw)) {
    const id = key.trim().toLowerCase();
    if (!ALLOWED_IDS.has(id) || typeof value !== "string") continue;
    const trimmed = value.replace(/[\r\n\t]+/g, " ").trim().slice(0, 60);
    if (!trimmed) continue;
    result[id as DownloadPlatformId] = trimmed;
  }
  return result;
}

export function getUnavailableDownloaderNotice(
  raw: Record<string, string> | null | undefined,
  platformId: DownloadPlatformId,
): string | null {
  const normalized = normalizeUnavailableDownloaders(raw);
  return normalized[platformId] ?? null;
}

export function countUnavailableDownloaders(
  raw: Record<string, string> | null | undefined,
): number {
  return Object.keys(normalizeUnavailableDownloaders(raw)).length;
}
