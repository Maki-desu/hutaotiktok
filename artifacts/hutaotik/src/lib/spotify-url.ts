const SPOTIFY_HOSTS = new Set([
  "open.spotify.com",
  "play.spotify.com",
  "spotify.com",
  "www.spotify.com",
  "spotify.link",
  "spoti.fi",
]);

export type SpotifyLinkKind = "track" | "playlist" | "album" | "short";

export function isSpotifyUrl(input: string): boolean {
  try {
    const parsed = new URL(input.trim());
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      SPOTIFY_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export function detectSpotifyLinkKind(input: string): SpotifyLinkKind | null {
  try {
    const parsed = new URL(input.trim());
    const host = parsed.hostname.toLowerCase();
    if (!SPOTIFY_HOSTS.has(host)) return null;
    if (host === "spotify.link" || host === "spoti.fi") return "short";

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
    const kind = segments[idx]?.toLowerCase();
    if (kind === "track" || kind === "playlist" || kind === "album") {
      return kind;
    }
    return null;
  } catch {
    return null;
  }
}
