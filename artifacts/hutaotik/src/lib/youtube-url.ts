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
    const url = new URL(input.trim());
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      YOUTUBE_HOSTS.has(url.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export function extractYouTubePlaylistId(input: string): string | null {
  try {
    const url = new URL(input.trim());
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      !YOUTUBE_HOSTS.has(url.hostname.toLowerCase())
    ) {
      return null;
    }
    const listParam = url.searchParams.get("list")?.trim() ?? "";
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

export function hasYouTubeVideoId(input: string): boolean {
  try {
    const url = new URL(input.trim());
    const host = url.hostname.toLowerCase();
    if (!YOUTUBE_HOSTS.has(host)) return false;
    if (host === "youtu.be") {
      return url.pathname.replace(/^\/+/, "").split("/")[0]?.length >= 6;
    }
    if (url.searchParams.get("v")) return true;
    return /^\/(shorts|embed|live)\/[^/]+/i.test(url.pathname);
  } catch {
    return false;
  }
}

export function isYouTubePurePlaylistUrl(input: string): boolean {
  return isYouTubePlaylistUrl(input) && !hasYouTubeVideoId(input);
}
