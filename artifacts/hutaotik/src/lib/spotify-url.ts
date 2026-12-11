import { extractFirstHttpUrl } from "@/lib/pinterest-url";

const SPOTIFY_HOSTS = new Set([
  "open.spotify.com",
  "play.spotify.com",
  "spotify.com",
  "www.spotify.com",
  "spotify.link",
  "spotify.app.link",
  "spoti.fi",
]);

export type SpotifyLinkKind = "track" | "playlist" | "album" | "short" | null;

export function isSpotifyUrl(input: string): boolean {
  const cleaned = extractFirstHttpUrl(input);
  if (!cleaned) return false;
  try {
    const parsed = new URL(cleaned);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      SPOTIFY_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export function detectSpotifyLinkKind(input: string): SpotifyLinkKind {
  const cleaned = extractFirstHttpUrl(input);
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    const host = parsed.hostname.toLowerCase();
    if (!SPOTIFY_HOSTS.has(host)) return null;
    if (host === "spotify.link" || host === "spotify.app.link" || host === "spoti.fi") return "short";
    const segments = parsed.pathname.split("/").filter(Boolean);
    let idx = 0;
    if (segments[idx] && /^intl-[a-z]{2}(?:-[a-z]{2})?$/i.test(segments[idx])) {
      idx += 1;
    }
    if (segments[idx] === "embed" || segments[idx] === "embed-legacy") {
      idx += 1;
    }
    if (segments[idx] === "user" && segments[idx + 2] === "playlist") {
      return "playlist";
    }
    const raw = segments[idx]?.toLowerCase();
    if (raw === "track" || raw === "playlist" || raw === "album") {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}
