import { describe, expect, it } from "vitest";
import { detectSpotifyLinkKind, isSpotifyUrl } from "./spotify-url";
import {
  extractYouTubePlaylistId,
  hasYouTubeVideoId,
  isYouTubePlaylistUrl,
  isYouTubePurePlaylistUrl,
} from "./youtube-url";
import {
  buildUniqueTrackFilename,
  formatTotalPlaylistDuration,
  formatTrackDuration,
} from "./playlist-downloader";
import { sanitizeFolderSegment } from "./download-folder";

describe("Spotify URL detection", () => {
  it("recognizes tracks, playlists, albums, locale paths, and short links", () => {
    expect(isSpotifyUrl("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT")).toBe(true);
    expect(detectSpotifyLinkKind("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT")).toBe("track");

    expect(
      detectSpotifyLinkKind("https://open.spotify.com/intl-en/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc"),
    ).toBe("playlist");

    expect(detectSpotifyLinkKind("https://open.spotify.com/album/1DFixLWuPkv3KT3TnV35m3")).toBe(
      "album",
    );

    expect(detectSpotifyLinkKind("https://spotify.link/abc123XYZ")).toBe("short");
    expect(isSpotifyUrl("https://evil.example.com/open.spotify.com/track/123")).toBe(false);
    expect(isSpotifyUrl("javascript:alert(1)")).toBe(false);
  });
});

describe("YouTube playlist URL detection", () => {
  it("distinguishes pure playlist links from watch+list links and single videos", () => {
    const purePlaylist = "https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI";
    expect(isYouTubePlaylistUrl(purePlaylist)).toBe(true);
    expect(isYouTubePurePlaylistUrl(purePlaylist)).toBe(true);
    expect(hasYouTubeVideoId(purePlaylist)).toBe(false);
    expect(extractYouTubePlaylistId(purePlaylist)).toBe("PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI");

    const watchWithPlaylist =
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI";
    expect(isYouTubePlaylistUrl(watchWithPlaylist)).toBe(true);
    expect(hasYouTubeVideoId(watchWithPlaylist)).toBe(true);
    expect(isYouTubePurePlaylistUrl(watchWithPlaylist)).toBe(false);

    const singleVideo = "https://youtu.be/dQw4w9WgXcQ";
    expect(isYouTubePlaylistUrl(singleVideo)).toBe(false);
    expect(hasYouTubeVideoId(singleVideo)).toBe(true);
  });
});

describe("Playlist filename & folder sanitization", () => {
  it("deduplicates track filenames and strips unsafe path characters", () => {
    const used = new Set<string>();
    const first = buildUniqueTrackFilename(
      { title: "Song: One / Live?", artist: "Artist*A" },
      0,
      "mp3",
      used,
      true,
    );
    const duplicate = buildUniqueTrackFilename(
      { title: "Song: One / Live?", artist: "Artist*A" },
      0,
      "mp3",
      used,
      true,
    );

    expect(first).toBe("01 - Artist A - Song One Live.mp3");
    expect(duplicate).toBe("01 - Artist A - Song One Live (2).mp3");
    expect(sanitizeFolderSegment("../../etc/passwd", "Playlist")).toBe("etc passwd");
    expect(sanitizeFolderSegment("...", "Playlist")).toBe("Playlist");
  });

  it("formats individual and total durations cleanly", () => {
    expect(formatTrackDuration(205)).toBe("3:25");
    expect(formatTrackDuration(3665)).toBe("1:01:05");
    expect(
      formatTotalPlaylistDuration([
        { id: "1", title: "A", artist: "X", duration: 180, thumbnail: null, url: "https://example.com" },
        { id: "2", title: "B", artist: "Y", duration: 240, thumbnail: null, url: "https://example.com" },
      ]),
    ).toBe("7 min");
  });
});
