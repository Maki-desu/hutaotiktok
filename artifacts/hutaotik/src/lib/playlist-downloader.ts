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
  extension: string;
  isAudio: boolean;
}

export function formatTrackDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "--:--";
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatTotalPlaylistDuration(tracks: readonly PlaylistTrack[]): string {
  const totalSeconds = tracks.reduce(
    (sum, track) => sum + (Number.isFinite(track.duration) && track.duration > 0 ? track.duration : 0),
    0,
  );
  if (totalSeconds <= 0) return "";
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.round((totalSeconds % 3600) / 60);
  if (hours > 0) return `${hours} hr ${mins} min`;
  return `${Math.max(1, mins)} min`;
}

export function sanitizeTrackFileStem(raw: string, fallback = "Track"): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\.\.+/g, ".")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
  return cleaned || fallback;
}

export function buildUniqueTrackFilename(
  track: Pick<PlaylistTrack, "title" | "artist">,
  index: number,
  extension: string,
  usedFilenames: Set<string>,
  includeArtist = true,
): string {
  const cleanExt = extension.replace(/[^a-z0-9]/gi, "").toLowerCase() || "mp3";
  const prefix = String(index + 1).padStart(2, "0");
  const titleClean = sanitizeTrackFileStem(track.title, `Track ${index + 1}`);
  const artistClean = includeArtist ? sanitizeTrackFileStem(track.artist, "") : "";
  const baseStem =
    artistClean && !titleClean.toLowerCase().includes(artistClean.toLowerCase())
      ? `${prefix} - ${artistClean} - ${titleClean}`
      : `${prefix} - ${titleClean}`;

  const trimmedStem = baseStem.slice(0, 100).trim();
  let candidate = `${trimmedStem}.${cleanExt}`;
  let suffix = 2;
  while (usedFilenames.has(candidate.toLowerCase())) {
    candidate = `${trimmedStem} (${suffix}).${cleanExt}`;
    suffix += 1;
  }
  usedFilenames.add(candidate.toLowerCase());
  return candidate;
}
