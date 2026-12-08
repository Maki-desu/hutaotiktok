import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PlaylistDownloaderCard } from "./playlist-downloader-card";
import { detectSupportedClipboardLink } from "@/lib/clipboard-link";
import type { PlaylistTrack } from "@/lib/playlist-downloader";

const SAMPLE_TRACKS: PlaylistTrack[] = [
  {
    id: "t1",
    title: "Night Drive",
    artist: "Artist One",
    duration: 210,
    thumbnail: null,
    url: "https://open.spotify.com/track/t1",
  },
  {
    id: "t2",
    title: "Morning Rain",
    artist: "Artist Two",
    duration: 185,
    thumbnail: null,
    url: "https://open.spotify.com/track/t2",
  },
  {
    id: "t3",
    title: "Starlight",
    artist: "Artist Three",
    duration: 240,
    thumbnail: null,
    url: "https://open.spotify.com/track/t3",
  },
];

describe("PlaylistDownloaderCard", () => {
  it("renders Spotify playlist with select-all, clear, individual track toggles, and ZIP/New Folder controls", () => {
    const html = renderToStaticMarkup(
      <PlaylistDownloaderCard
        platform="spotify"
        collectionTypeLabel="Spotify Playlist"
        title="Chill Vibes"
        subtitle="Curator"
        thumbnail="https://i.scdn.co/image/ab67616d0000b273sample"
        sourceUrl="https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"
        tracks={SAMPLE_TRACKS}
        folderName="HutaoTik Downloads"
        formatOptions={[{ id: "mp3", label: "MP3 Audio", extension: "mp3", isAudio: true }]}
        fetchTrackBlob={vi.fn(async () => new Blob())}
      />,
    );

    expect(html).toContain('data-testid="spotify-playlist-card"');
    expect(html).toContain("Chill Vibes");
    expect(html).toContain("3 / 3 selected");
    expect(html).toContain('data-testid="button-select-all-tracks"');
    expect(html).toContain('data-testid="button-deselect-all-tracks"');
    expect(html).toContain('data-testid="playlist-track-t1"');
    expect(html).toContain('data-testid="playlist-track-t2"');
    expect(html).toContain('data-testid="playlist-track-t3"');
    expect(html).toContain('data-testid="save-mode-zip"');
    expect(html).toContain('data-testid="save-mode-folder"');
    expect(html).toContain('data-testid="input-playlist-output-name"');
    expect(html).toContain("Download 3 Tracks as ZIP");
  });

  it("renders YouTube playlist with MP3 and MP4 format options and ZIP/Folder save modes", () => {
    const html = renderToStaticMarkup(
      <PlaylistDownloaderCard
        platform="youtube"
        collectionTypeLabel="YouTube Playlist"
        title="Study Beats"
        subtitle="LoFi Channel"
        thumbnail={null}
        sourceUrl="https://www.youtube.com/playlist?list=PL1234567890"
        tracks={SAMPLE_TRACKS}
        folderName="HutaoTik Downloads"
        formatOptions={[
          { id: "audio", label: "MP3 Audio", extension: "mp3", isAudio: true },
          { id: "720p", label: "720p MP4", extension: "mp4", isAudio: false },
          { id: "1080p", label: "1080p MP4", extension: "mp4", isAudio: false },
        ]}
        defaultFormatId="audio"
        fetchTrackBlob={vi.fn(async () => new Blob())}
      />,
    );

    expect(html).toContain('data-testid="youtube-playlist-card"');
    expect(html).toContain("Study Beats");
    expect(html).toContain("MP3 Audio");
    expect(html).toContain("720p MP4");
    expect(html).toContain("1080p MP4");
    expect(html).toContain("ZIP File");
    expect(html).toContain("New Folder");
  });

  it("detects Spotify links in clipboard auto-detection", () => {
    const detected = detectSupportedClipboardLink(
      "Listen to this playlist https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
    );
    expect(detected).toEqual({
      url: "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
      platform: "spotify",
      label: "Spotify",
    });
  });
});
