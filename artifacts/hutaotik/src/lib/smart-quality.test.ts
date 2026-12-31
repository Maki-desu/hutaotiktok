import { describe, expect, it } from "vitest";
import {
  formatSmartFallbackNotice,
  parseQualitySpec,
  resolveSmartQualityFallback,
} from "./smart-quality";

describe("smart-quality", () => {
  it("parseQualitySpec handles 4K, 1080p60, audio, and standard labels", () => {
    const k4 = parseQualitySpec("4K");
    expect(k4.height).toBe(2160);
    expect(k4.is4k).toBe(true);

    const hd60 = parseQualitySpec("1080p60");
    expect(hd60.height).toBe(1080);
    expect(hd60.fps).toBe(60);

    const audio = parseQualitySpec("MP3 Audio");
    expect(audio.isAudio).toBe(true);
  });

  it("4K falls back to closest lower quality (1440p then 1080p) without failing", () => {
    const formats = [
      { id: "1440", qualityLabel: "1440p", height: 1440 },
      { id: "1080", qualityLabel: "1080p", height: 1080 },
      { id: "720", qualityLabel: "720p", height: 720 },
    ];
    const res = resolveSmartQualityFallback(formats, "4k");
    expect(res.item?.id).toBe("1440");
    expect(res.fallbackUsed).toBe(true);
    expect(res.requestedLabel).toBe("4K");
    expect(res.resolvedLabel).toBe("1440p");
    expect(formatSmartFallbackNotice(res) ?? "").toMatch(/4K unavailable/i);
  });

  it("1080p60 falls back to 1080p standard fps before dropping to 720p", () => {
    const formats = [
      { id: "1080-30", qualityLabel: "1080p", height: 1080, fps: 30 },
      { id: "720-60", qualityLabel: "720p60", height: 720, fps: 60 },
    ];
    const res = resolveSmartQualityFallback(formats, "1080p60");
    expect(res.item?.id).toBe("1080-30");
    expect(res.fallbackUsed).toBe(true);
  });

  it("exact match does not mark fallbackUsed", () => {
    const formats = [
      { id: "2160", qualityLabel: "4K", height: 2160 },
      { id: "1080", qualityLabel: "1080p", height: 1080 },
    ];
    const res = resolveSmartQualityFallback(formats, "4k");
    expect(res.item?.id).toBe("2160");
    expect(res.fallbackUsed).toBe(false);
    expect(formatSmartFallbackNotice(res)).toBeNull();
  });

  it("picks closest higher quality if nothing lower exists", () => {
    const formats = [{ id: "1080", qualityLabel: "1080p", height: 1080 }];
    const res = resolveSmartQualityFallback(formats, "480p");
    expect(res.item?.id).toBe("1080");
    expect(res.fallbackUsed).toBe(true);
  });

  it("returns null cleanly for empty options", () => {
    const res = resolveSmartQualityFallback([], "1080p");
    expect(res.item).toBeNull();
    expect(res.fallbackUsed).toBe(false);
  });
});
