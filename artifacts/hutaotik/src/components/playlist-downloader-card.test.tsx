import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlaylistDownloaderCard } from "./playlist-downloader-card";
import type { PlaylistFormatOption, PlaylistTrack } from "@/lib/playlist-downloader";

const SAMPLE_TRACKS: PlaylistTrack[] = [
  {
    id: "t1",
    title: "Starlight Breeze",
    artist: "Sigrika",
    duration: 215,
    thumbnail: null,
    url: "https://open.spotify.com/track/t1",
  },
  {
    id: "t2",
    title: "Midnight Lantern",
    artist: "Hu Tao",
    duration: 190,
    thumbnail: null,
    url: "https://open.spotify.com/track/t2",
  },
];

const MP3_FORMAT: PlaylistFormatOption[] = [
  { id: "mp3", label: "MP3 Audio", extension: "mp3", isAudio: true },
];

const YT_FORMATS: PlaylistFormatOption[] = [
  { id: "audio", label: "MP3 Audio", extension: "mp3", isAudio: true },
  { id: "720p", label: "720p MP4", extension: "mp4", isAudio: false },
];

describe("PlaylistDownloaderCard", () => {
  it("renders all tracks selected by default with Select All, Clear, ZIP, and New Folder controls", () => {
    const html = renderToStaticMarkup(
      <PlaylistDownloaderCard
        platform="spotify"
        collectionTypeLabel="Spotify Playlist"
        title="Night Drive"
        subtitle="Hu Tao"
        thumbnail={null}
        sourceUrl="https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"
        tracks={SAMPLE_TRACKS}
        folderName="HutaoTik Downloads"
        formatOptions={MP3_FORMAT}
        fetchTrackBlob={async () => new Blob(["ok"])}
      />,
    );

    expect(html).toContain("playlist-card-spotify");
    expect(html).toContain("Night Drive");
    expect(html).toContain("2 of 2 selected");
    expect(html).toContain("Starlight Breeze");
    expect(html).toContain("Midnight Lantern");
    expect(html).toContain("Select All");
    expect(html).toContain("Clear");
    expect(html).toContain("ZIP File");
    expect(html).toContain("New Folder");
    expect(html).toContain("Download 2 Songs as ZIP");
  });

  it("renders format picker for multi-format YouTube playlists", () => {
    const html = renderToStaticMarkup(
      <PlaylistDownloaderCard
        platform="youtube"
        collectionTypeLabel="YouTube Playlist"
        title="Study Beats"
        subtitle="Maki"
        thumbnail={null}
        sourceUrl="https://www.youtube.com/playlist?list=PL1234567890"
        tracks={SAMPLE_TRACKS}
        folderName="HutaoTik Downloads"
        formatOptions={YT_FORMATS}
        defaultFormatId="audio"
        fetchTrackBlob={async () => new Blob(["ok"])}
      />,
    );

    expect(html).toContain("playlist-card-youtube");
    expect(html).toContain("MP3 Audio");
    expect(html).toContain("720p MP4");
    expect(html).toContain("Study Beats");
  });

  it("prompts to choose a download folder when none is configured yet", () => {
    const html = renderToStaticMarkup(
      <PlaylistDownloaderCard
        platform="spotify"
        collectionTypeLabel="Spotify Album"
        title="Acoustic"
        subtitle="Artist"
        thumbnail={null}
        sourceUrl="https://open.spotify.com/album/1234567890"
        tracks={SAMPLE_TRACKS}
        folderName={null}
        formatOptions={MP3_FORMAT}
        fetchTrackBlob={async () => new Blob(["ok"])}
      />,
    );

    expect(html).toContain("Choose Download Folder First");
  });
});
