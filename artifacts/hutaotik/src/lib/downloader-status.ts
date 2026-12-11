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

export interface DownloaderNoteEntry {
  enabled: boolean;
  text: string;
}

export type DownloaderNotesMap = Partial<Record<DownloadPlatformId, DownloaderNoteEntry>>;

export const DOWNLOADER_NOTE_MAX_LENGTH = 400;

export const DEFAULT_DOWNLOADER_NOTE_TEMPLATES: Record<DownloadPlatformId, string> = {
  tiktok:
    "Paste any public TikTok video or photo slideshow link. Tap HD for the cleanest no-watermark video, or MP3 for audio only.",
  facebook:
    "Make sure the Facebook video or Reel is set to Public. Private group or friends-only links cannot be fetched.",
  youtube:
    "Paste a YouTube video, Shorts, or playlist link. Pick your preferred MP4 quality or Audio MP3 after fetching.",
  spotify:
    "Paste a Spotify track, album, or playlist link. For albums or playlists, you can download tracks individually or all at once.",
  twitter:
    "Paste a public X / Twitter post link that contains a video or GIF, then pick your preferred quality.",
  pinterest:
    "Paste a Pinterest pin or pin.it link. For video pins, you can save as MP4 or download it as an animated GIF.",
  instagram:
    "Paste a public Instagram Reel or video post link. Private account posts cannot be accessed.",
  reddit:
    "Paste a Reddit post link with video, GIF, or image media. Audio is merged automatically for Reddit videos.",
  threads:
    "Paste a public Threads post link containing a video or image to fetch direct download options.",
  terabox:
    "Paste a public TeraBox share link. Large files may take a moment to prepare before the download starts.",
};

export function normalizeDownloaderNotes(
  raw: Record<string, { enabled?: boolean; text?: string } | null | undefined> | null | undefined,
): DownloaderNotesMap {
  if (!raw || typeof raw !== "object") return {};
  const result: DownloaderNotesMap = {};
  for (const [key, value] of Object.entries(raw)) {
    const id = key.trim().toLowerCase();
    if (!ALLOWED_IDS.has(id) || !value || typeof value !== "object") continue;
    if (typeof value.text !== "string") continue;
    const normalizedText = value.text
      .replace(/\r\n?/g, "\n")
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, DOWNLOADER_NOTE_MAX_LENGTH);
    if (!normalizedText) continue;
    result[id as DownloadPlatformId] = {
      enabled: value.enabled === true,
      text: normalizedText,
    };
  }
  return result;
}

export function getActiveDownloaderNote(
  raw: Record<string, { enabled?: boolean; text?: string } | null | undefined> | null | undefined,
  platformId: DownloadPlatformId,
): string | null {
  const normalized = normalizeDownloaderNotes(raw);
  const entry = normalized[platformId];
  if (!entry || !entry.enabled || !entry.text) return null;
  return entry.text;
}

export function countActiveDownloaderNotes(
  raw: Record<string, { enabled?: boolean; text?: string } | null | undefined> | null | undefined,
): number {
  const normalized = normalizeDownloaderNotes(raw);
  return Object.values(normalized).filter((entry) => entry?.enabled && Boolean(entry.text)).length;
}

