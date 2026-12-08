export type PlaylistSaveMode = "zip" | "folder";

export interface PlaylistTrack {
  id: string;
  title: string;
  artist: string;
  album?: string | null;
  duration: number;
  thumbnail: string | null;
  url: string;
}

export interface PlaylistFormatOption {
  id: string;
  label: string;
  extension: "mp3" | "mp4";
  isAudio: boolean;
}

export function formatTrackDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "--:--";
  const rounded = Math.round(seconds);
  const h = Math.floor(rounded / 3600);
  const m = Math.floor((rounded % 3600) / 60);
  const s = rounded % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatTotalPlaylistDuration(tracks: PlaylistTrack[]): string {
  const totalSec = tracks.reduce(
    (sum, item) => sum + (Number.isFinite(item.duration) && item.duration > 0 ? item.duration : 0),
    0,
  );
  if (totalSec <= 0) return "";
  const totalMin = Math.round(totalSec / 60);
  if (totalMin < 60) return `${totalMin} min`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hrs} hr ${mins} min` : `${hrs} hr`;
}

export function sanitizeTrackFileStem(raw: string, fallback = "Track"): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 72)
    .trim();
  return cleaned || fallback;
}

export function buildUniqueTrackFilename(
  track: Pick<PlaylistTrack, "title" | "artist">,
  index: number,
  extension: string,
  usedNames: Set<string>,
  includeArtist = true,
): string {
  const prefix = String(index + 1).padStart(2, "0");
  const titlePart = sanitizeTrackFileStem(track.title, `Track ${index + 1}`);
  const artistPart = includeArtist
    ? sanitizeTrackFileStem(track.artist, "")
    : "";
  const rawBase =
    artistPart &&
    artistPart.toLowerCase() !== "unknown artist" &&
    artistPart.toLowerCase() !== "spotify" &&
    artistPart.toLowerCase() !== "youtube" &&
    !titlePart.toLowerCase().includes(artistPart.toLowerCase())
      ? `${prefix} - ${artistPart} - ${titlePart}`
      : `${prefix} - ${titlePart}`;

  const safeExt = extension.replace(/[^a-z0-9]/gi, "").toLowerCase() || "mp3";
  let candidate = `${rawBase.slice(0, 96).trim()}.${safeExt}`;
  let suffix = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${rawBase.slice(0, 88).trim()} (${suffix}).${safeExt}`;
    suffix += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}
