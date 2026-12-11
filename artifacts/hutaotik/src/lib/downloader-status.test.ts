import { describe, expect, it } from "vitest";
import {
  countActiveDownloaderNotes,
  countUnavailableDownloaders,
  DEFAULT_DOWNLOADER_NOTE_TEMPLATES,
  DOWNLOAD_PLATFORMS,
  DOWNLOADER_NOTE_MAX_LENGTH,
  getActiveDownloaderNote,
  getUnavailableDownloaderNotice,
  normalizeDownloaderNotes,
  normalizeUnavailableDownloaders,
} from "./downloader-status";

describe("downloader-status helpers", () => {
  it("normalizes known platforms and ignores unknown or empty values", () => {
    const map = normalizeUnavailableDownloaders({
      YouTube: "  Problem · Not working properly  ",
      terabox: "Broken",
      tiktok: "   ",
      fakeplatform: "Down",
    });

    expect(map).toEqual({
      youtube: "Problem · Not working properly",
      terabox: "Broken",
    });
    expect(countUnavailableDownloaders(map)).toBe(2);
    expect(getUnavailableDownloaderNotice(map, "youtube")).toBe("Problem · Not working properly");
    expect(getUnavailableDownloaderNotice(map, "terabox")).toBe("Broken");
    expect(getUnavailableDownloaderNotice(map, "spotify")).toBeNull();
  });

  it("includes all 10 supported download platforms", () => {
    expect(DOWNLOAD_PLATFORMS.map((p) => p.id)).toEqual([
      "tiktok",
      "facebook",
      "youtube",
      "spotify",
      "twitter",
      "pinterest",
      "instagram",
      "reddit",
      "threads",
      "terabox",
    ]);
  });

  it("normalizes per-downloader notes, keeps disabled notes saved, and exposes only enabled notes to users", () => {
    const map = normalizeDownloaderNotes({
      TikTok: { enabled: true, text: "  Paste public TikTok links.\r\nTap HD for best quality.  " },
      pinterest: { enabled: false, text: "Saved while turned off." },
      youtube: { enabled: true, text: "   " },
      unknown: { enabled: true, text: "Ignored" },
    });

    expect(map).toEqual({
      tiktok: {
        enabled: true,
        text: "Paste public TikTok links.\nTap HD for best quality.",
      },
      pinterest: {
        enabled: false,
        text: "Saved while turned off.",
      },
    });
    expect(countActiveDownloaderNotes(map)).toBe(1);
    expect(getActiveDownloaderNote(map, "tiktok")).toBe(
      "Paste public TikTok links.\nTap HD for best quality.",
    );
    expect(getActiveDownloaderNote(map, "pinterest")).toBeNull();
    expect(getActiveDownloaderNote(map, "spotify")).toBeNull();
  });

  it("enforces max length and provides starter note templates for every platform", () => {
    const normalized = normalizeDownloaderNotes({
      terabox: { enabled: true, text: "x".repeat(DOWNLOADER_NOTE_MAX_LENGTH + 50) },
    });
    expect(normalized.terabox?.text.length).toBe(DOWNLOADER_NOTE_MAX_LENGTH);

    for (const platform of DOWNLOAD_PLATFORMS) {
      expect(DEFAULT_DOWNLOADER_NOTE_TEMPLATES[platform.id].trim().length).toBeGreaterThan(15);
    }
  });
});
