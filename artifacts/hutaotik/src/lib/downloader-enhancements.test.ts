import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildCaptionAndHashtagsClipboardText,
  extractHashtagsFromText,
  findDuplicateDownloadInHistory,
  formatFilenameFromTemplate,
  formatSecondsAsTimestamp,
  generateCaptionSubtitleFile,
  loadFilenameTemplatePreference,
  normalizeMediaLinkForDuplicateCheck,
  parseTimestampToSeconds,
  resolveDownloadFilename,
  saveFilenameTemplatePreference,
  validateClipTrimSelection,
} from "./downloader-enhancements";

describe("downloader-enhancements", () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => store.clear(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps custom filename template opt-in (disabled by default)", () => {
    const pref = loadFilenameTemplatePreference();
    expect(pref.enabled).toBe(false);
    expect(
      resolveDownloadFilename("default_file.mp4", { title: "Clip", creator: "@cyrene" }, "mp4"),
    ).toBe("default_file.mp4");
  });

  it("formats custom filename templates safely when enabled", () => {
    saveFilenameTemplatePreference(true, "{creator} - {title} ({quality}) [{platform}_{date}]");
    const out = resolveDownloadFilename(
      "fallback.mp4",
      {
        title: "Starlight: Edit / Cut?",
        creator: "@Cyrene",
        platform: "tiktok",
        quality: "HD",
        date: new Date(2026, 11, 11),
      },
      "mp4",
    );
    expect(out).toBe("Cyrene - Starlight Edit Cut (HD) [tiktok_2026-12-11].mp4");
  });

  it("parses and validates optional clip trim timestamps accurately", () => {
    expect(parseTimestampToSeconds("1:30")).toBe(90);
    expect(parseTimestampToSeconds("0:05.5")).toBe(5.5);
    expect(parseTimestampToSeconds("1:02:03")).toBe(3723);
    expect(parseTimestampToSeconds("bad")).toBeNull();
    expect(formatSecondsAsTimestamp(125)).toBe("2:05");

    expect(validateClipTrimSelection({ enabled: false, startInput: "0:05", endInput: "0:20" }).active).toBe(
      false,
    );
    const valid = validateClipTrimSelection({ enabled: true, startInput: "0:05", endInput: "0:20" }, 60);
    expect(valid.valid).toBe(true);
    expect(valid.active).toBe(true);
    expect(valid.startSec).toBe(5);
    expect(valid.endSec).toBe(20);

    const invalid = validateClipTrimSelection({ enabled: true, startInput: "0:30", endInput: "0:10" }, 60);
    expect(invalid.valid).toBe(false);
    expect(invalid.error).toMatch(/after Start/i);
  });

  it("detects duplicate downloads while stripping tracking query params", () => {
    const normA = normalizeMediaLinkForDuplicateCheck(
      "https://www.tiktok.com/@cyrene/video/741928374123?is_from_webapp=1&sender_device=pc",
    );
    const normB = normalizeMediaLinkForDuplicateCheck(
      "https://m.tiktok.com/@cyrene/video/741928374123/?utm_source=copy",
    );
    expect(normA).toBe(normB);

    const match = findDuplicateDownloadInHistory(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&si=abcdef",
      [
        {
          id: "1",
          title: "Sample",
          author: "Artist",
          authorUsername: "artist",
          thumbnail: null,
          quality: "1080p MP4",
          sourceUrl: "https://youtube.com/watch?v=dQw4w9WgXcQ",
          downloadUrl: null,
          platform: "youtube",
          downloadedAt: new Date().toISOString(),
        },
      ],
    );
    expect(match?.id).toBe("1");
  });

  it("extracts hashtags and builds SRT/VTT caption subtitle tracks", () => {
    expect(extractHashtagsFromText("Amazing edit #Cyrene #HSR #Cyrene")).toEqual(["#Cyrene", "#HSR"]);
    const clip = buildCaptionAndHashtagsClipboardText("Starlight #HSR", "@makisensei");
    expect(clip.hashtags).toEqual(["#HSR"]);
    expect(clip.fullText).toContain("@makisensei");

    const srt = generateCaptionSubtitleFile("Hello world", 12, "srt");
    expect(srt).toContain("00:00:00,000 --> 00:00:12,000");
    const vtt = generateCaptionSubtitleFile("Hello world", 12, "vtt");
    expect(vtt.startsWith("WEBVTT")).toBe(true);
    expect(formatFilenameFromTemplate("{title}", { title: "Demo" }, ".srt")).toBe("Demo.srt");
  });
});
