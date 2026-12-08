import { describe, expect, it } from "vitest";
import {
  buildUniqueTrackFilename,
  formatTotalPlaylistDuration,
  formatTrackDuration,
  sanitizeTrackFileStem,
} from "./playlist-downloader";
import { detectSpotifyLinkKind, isSpotifyUrl } from "./spotify-url";
import {
  extractYouTubePlaylistId,
  hasYouTubeVideoId,
  isYouTubePlaylistUrl,
  isYouTubePurePlaylistUrl,
} from "./youtube-url";

describe("playlist-downloader helpers", () => {
  it("formats single and total durations cleanly", () => {
    expect(formatTrackDuration(0)).toBe("--:--");
    expect(formatTrackDuration(185)).toBe("3:05");
    expect(formatTrackDuration(3723)).toBe("1:02:03");

    expect(
      formatTotalPlaylistDuration([
        { id: "1", title: "A", artist: "X", duration: 180, thumbnail: null, url: "https://example.com" },
        { id: "2", title: "B", artist: "Y", duration: 240, thumbnail: null, url: "https://example.com" },
      ]),
    ).toBe("7 min");
  });

  it("sanitizes unsafe filename characters and deduplicates repeated track titles", () => {
    expect(sanitizeTrackFileStem('Song: "Test"/Path?*')).toBe("Song Test Path");

    const used = new Set<string>();
    const first = buildUniqueTrackFilename(
      { title: "Lofi Beat", artist: "Maki" },
      0,
      "mp3",
      used,
      true,
    );
    const second = buildUniqueTrackFilename(
      { title: "Lofi Beat", artist: "Maki" },
      0,
      "mp3",
      used,
      true,
    );
    expect(first).toBe("01 - Maki - Lofi Beat.mp3");
    expect(second).toBe("01 - Maki - Lofi Beat (2).mp3");
  });

  it("detects Spotify track, playlist, album, and short links", () => {
    expect(isSpotifyUrl("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M")).toBe(true);
    expect(detectSpotifyLinkKind("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M")).toBe(
      "playlist",
    );
    expect(detectSpotifyLinkKind("https://open.spotify.com/intl-en/track/4cOdK2wGLETKBW3PvgPWqT")).toBe(
      "track",
    );
    expect(detectSpotifyLinkKind("https://open.spotify.com/album/1DFixLWuPkv3KT3TnV35m3")).toBe(
      "album",
    );
    expect(detectSpotifyLinkKind("https://spotify.link/AbCdEf1234")).toBe("short");
    expect(isSpotifyUrl("https://evil-spotify.com/track/123")).toBe(false);
  });

  it("distinguishes YouTube pure playlist URLs from video+playlist URLs", () => {
    const purePl = "https://www.youtube.com/playlist?list=PL1234567890abcdef";
    const mixed = "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890abcdef";
    const single = "https://youtu.be/dQw4w9WgXcQ";

    expect(extractYouTubePlaylistId(purePl)).toBe("PL1234567890abcdef");
    expect(isYouTubePlaylistUrl(purePl)).toBe(true);
    expect(isYouTubePurePlaylistUrl(purePl)).toBe(true);
    expect(hasYouTubeVideoId(purePl)).toBe(false);

    expect(isYouTubePlaylistUrl(mixed)).toBe(true);
    expect(isYouTubePurePlaylistUrl(mixed)).toBe(false);
    expect(hasYouTubeVideoId(mixed)).toBe(true);

    expect(isYouTubePlaylistUrl(single)).toBe(false);
    expect(hasYouTubeVideoId(single)).toBe(true);
  });
});
