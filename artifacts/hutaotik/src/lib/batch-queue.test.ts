import { describe, it, expect } from "vitest";
import {
  applyFormatToBatchItems,
  detectBatchPlatform,
  extractBatchLinks,
  formatBatchPendingSummary,
  formatFriendlyBatchError,
  formatShortUrl,
  getDefaultBatchFormat,
  isBatchFormatLocked,
  normalizePersistedBatchQueue,
  retryFailedBatchItems,
  type BatchQueueItem,
} from "./batch-queue";
import {
  filterAndSortHistoryRecords,
  type LocalHistoryRecord,
} from "./local-history";

describe("batch-queue link extraction & platform detection", () => {
  it("extracts supported links across multiple platforms and ignores unsupported ones", () => {
    const raw = `
      Check these out:
      https://www.tiktok.com/@creator/video/7123456789012345678,
      https://youtu.be/dQw4w9WgXcQ!
      https://www.instagram.com/reel/CxYz12345/
      https://x.com/user/status/1899999999999999999
      https://www.reddit.com/r/videos/comments/abc123/test_clip/
      https://www.threads.net/@creator/post/C9abcDEF
      https://www.pinterest.com/pin/123456789012345678/
      https://fb.watch/abc123XYZ/
      https://1024terabox.com/s/1abcDEF234
      https://example.com/not-supported
    `;

    const res = extractBatchLinks(raw);
    expect(res.unsupportedCount).toBe(1);
    expect(res.duplicateCount).toBe(0);
    expect(res.items.map((i) => i.platform)).toEqual([
      "tiktok",
      "youtube",
      "instagram",
      "twitter",
      "reddit",
      "threads",
      "pinterest",
      "facebook",
      "terabox",
    ]);
  });

  it("deduplicates URLs within input and against existing queue URLs", () => {
    const existing = new Set(["https://youtu.be/dQw4w9WgXcQ"]);
    const raw = `
      https://youtu.be/dQw4w9WgXcQ
      https://www.tiktok.com/@a/video/111
      https://www.tiktok.com/@a/video/111.
    `;

    const res = extractBatchLinks(raw, existing);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]?.platform).toBe("tiktok");
    expect(res.duplicateCount).toBe(2);
    expect(res.unsupportedCount).toBe(0);
  });

  it("detects individual platform labels and formats compact display URLs", () => {
    expect(detectBatchPlatform("https://x.com/someone/status/123")?.label).toBe(
      "X / Twitter",
    );
    expect(detectBatchPlatform("https://example.org/video")).toBeNull();
    expect(
      formatShortUrl("https://www.tiktok.com/@creator/video/7123456789012345678"),
    ).toBe("tiktok.com/@creator/video/7123456789012345678");
  });
  it("normalizes persisted batch queue items, recovers interrupted downloads, and deduplicates", () => {
    const normalized = normalizePersistedBatchQueue([
      {
        id: "q1",
        url: "https://www.tiktok.com/@creator/video/7123456789012345678",
        platform: "tiktok",
        platformLabel: "TikTok",
        status: "downloading",
        progress: 45,
      },
      {
        id: "q1-dup",
        url: "https://www.tiktok.com/@creator/video/7123456789012345678",
        platform: "tiktok",
        platformLabel: "TikTok",
        status: "queued",
      },
      {
        id: "q2",
        url: "https://youtu.be/dQw4w9WgXcQ",
        platform: "youtube",
        platformLabel: "YouTube",
        status: "done",
        filename: "clip.mp4",
      },
      {
        id: "q3",
        url: "https://example.com/not-supported",
        platform: "tiktok",
        platformLabel: "TikTok",
        status: "queued",
      },
    ]);

    expect(normalized).toHaveLength(2);
    expect(normalized[0]?.status).toBe("queued");
    expect(normalized[0]?.progress).toBeUndefined();
    expect(normalized[1]?.status).toBe("done");
    expect(normalized[1]?.progress).toBe(100);
    expect(normalized[1]?.statusText).toBe("Saved");
  });

  it("re-queues only failed items and formats raw HTML/network errors cleanly", () => {
    const items: BatchQueueItem[] = [
      {
        id: "a",
        url: "https://youtu.be/111",
        platform: "youtube",
        platformLabel: "YouTube",
        status: "done",
        progress: 100,
        statusText: "Saved",
      },
      {
        id: "b",
        url: "https://youtu.be/222",
        platform: "youtube",
        platformLabel: "YouTube",
        status: "error",
        error: "Unexpected token '<', \"<!doctype \"... is not valid JSON",
      },
    ];

    const retried = retryFailedBatchItems(items);
    expect(retried[0]?.status).toBe("done");
    expect(retried[1]?.status).toBe("queued");
    expect(retried[1]?.error).toBeUndefined();

    expect(
      formatFriendlyBatchError(
        new Error(`Unexpected token '<', "<!doctype "... is not valid JSON`),
      ),
    ).toContain("Download service unavailable");
    expect(formatFriendlyBatchError(new Error("TypeError: Failed to fetch"))).toContain(
      "Could not reach the download service",
    );
    expect(formatFriendlyBatchError("Private video")).toBe("Private video");
  });

  it("handles MP4/MP3 format defaults, locking, bulk apply, and pending summary labels", () => {
    expect(getDefaultBatchFormat("tiktok", "mp3")).toBe("mp3");
    expect(getDefaultBatchFormat("spotify", "mp4")).toBe("mp3");
    expect(getDefaultBatchFormat("terabox", "mp3")).toBe("mp4");
    expect(isBatchFormatLocked("spotify")).toBe(true);
    expect(isBatchFormatLocked("terabox")).toBe(true);
    expect(isBatchFormatLocked("youtube")).toBe(false);

    const items: BatchQueueItem[] = [
      { id: "1", url: "https://youtu.be/aaa", platform: "youtube", platformLabel: "YouTube", status: "queued", format: "mp4" },
      { id: "2", url: "https://open.spotify.com/track/bbb", platform: "spotify", platformLabel: "Spotify", status: "queued", format: "mp3" },
      { id: "3", url: "https://youtu.be/ccc", platform: "youtube", platformLabel: "YouTube", status: "done", format: "mp4" },
    ];

    expect(formatBatchPendingSummary(items)).toBe("Download All (1 MP4 · 1 MP3)");

    const allMp3 = applyFormatToBatchItems(items, "mp3");
    expect(allMp3[0]?.format).toBe("mp3");
    expect(allMp3[1]?.format).toBe("mp3");
    expect(allMp3[2]?.format).toBe("mp4");
    expect(formatBatchPendingSummary(allMp3)).toBe("Download 2 as MP3");

    const normalized = normalizePersistedBatchQueue([
      { id: "m1", url: "https://youtu.be/zzz", platform: "youtube", platformLabel: "YouTube", status: "queued", format: "mp3" },
      { id: "s1", url: "https://open.spotify.com/track/yyy", platform: "spotify", platformLabel: "Spotify", status: "queued", format: "mp4" },
    ]);
    expect(normalized[0]?.format).toBe("mp3");
    expect(normalized[1]?.format).toBe("mp3");
  });
});

describe("filterAndSortHistoryRecords", () => {
  const sampleRecords: LocalHistoryRecord[] = [
    {
      id: "1",
      title: "Midnight Dance Clip",
      author: "Phoebe",
      authorUsername: "phoebe_wuwa",
      thumbnail: "https://cdn.example/1.jpg",
      quality: "HD",
      sourceUrl: "https://www.tiktok.com/@phoebe/video/1",
      platform: "tiktok",
      downloadedAt: "2026-06-01T10:00:00.000Z",
    },
    {
      id: "2",
      title: "Ambient Lofi Mix",
      author: "Radio",
      authorUsername: "lofi_station",
      thumbnail: "https://cdn.example/2.jpg",
      quality: "MP3",
      sourceUrl: "https://youtu.be/abc123",
      platform: "youtube",
      downloadedAt: "2026-06-03T12:00:00.000Z",
    },
    {
      id: "3",
      title: "Cat GIF Reaction",
      author: "Cats",
      authorUsername: "dailycats",
      thumbnail: null,
      quality: "GIF",
      sourceUrl: "https://x.com/dailycats/status/99",
      platform: "twitter",
      downloadedAt: "2026-06-02T08:00:00.000Z",
    },
  ];

  it("sorts newest first by default and supports oldest and platform sorting", () => {
    expect(
      filterAndSortHistoryRecords(sampleRecords, { sort: "newest" }).map((r) => r.id),
    ).toEqual(["2", "3", "1"]);

    expect(
      filterAndSortHistoryRecords(sampleRecords, { sort: "oldest" }).map((r) => r.id),
    ).toEqual(["1", "3", "2"]);

    expect(
      filterAndSortHistoryRecords(sampleRecords, { sort: "platform" }).map((r) => r.platform),
    ).toEqual(["tiktok", "twitter", "youtube"]);
  });

  it("filters by platform and search query across title, creator, quality, and URL", () => {
    expect(
      filterAndSortHistoryRecords(sampleRecords, { query: "phoebe" }).map((r) => r.id),
    ).toEqual(["1"]);

    expect(
      filterAndSortHistoryRecords(sampleRecords, { query: "mp3" }).map((r) => r.id),
    ).toEqual(["2"]);

    expect(
      filterAndSortHistoryRecords(sampleRecords, {
        platform: "twitter",
        query: "gif",
      }).map((r) => r.id),
    ).toEqual(["3"]);

    expect(
      filterAndSortHistoryRecords(sampleRecords, {
        platform: "youtube",
        query: "phoebe",
      }),
    ).toEqual([]);
  });
});
