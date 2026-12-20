import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildFastLaneFilename,
  DEFAULT_SHARE_FAST_LANE_PREFS,
  detectShareFastLaneTarget,
  getFastLaneQualityOptions,
  loadShareFastLanePrefs,
  resolveDefaultQualityOptionId,
  saveShareFastLanePrefs,
} from "./share-fast-lane";

describe("Share-Sheet Fast Lane helpers", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("extracts supported URLs from noisy Android share captions", () => {
    const tt = detectShareFastLaneTarget(
      "Look at this clip! https://vt.tiktok.com/ZS999999/ — sent from TikTok",
    );
    expect(tt).toMatchObject({
      platform: "tiktok",
      label: "TikTok",
      url: "https://vt.tiktok.com/ZS999999/",
    });

    const ig = detectShareFastLaneTarget(
      "https://www.instagram.com/reel/C8abCdEf/?igsh=MzRlODBiNWFlZA==).",
    );
    expect(ig).toMatchObject({
      platform: "instagram",
      label: "Instagram",
      url: "https://www.instagram.com/reel/C8abCdEf/?igsh=MzRlODBiNWFlZA==",
    });

    const yt = detectShareFastLaneTarget(
      "Check out this track https://youtu.be/dQw4w9WgXcQ?si=1234",
    );
    expect(yt).toMatchObject({
      platform: "youtube",
      label: "YouTube",
      url: "https://youtu.be/dQw4w9WgXcQ?si=1234",
    });

    expect(detectShareFastLaneTarget("Just some random text without a link")).toBeNull();
    expect(detectShareFastLaneTarget("https://example.com/unknown/video")).toBeNull();
  });

  it("resolves preferred quality cleanly across TikTok, YouTube, and Facebook", () => {
    const ttOpts = getFastLaneQualityOptions("tiktok");
    expect(resolveDefaultQualityOptionId(ttOpts, "best")).toBe("hd");
    expect(resolveDefaultQualityOptionId(ttOpts, "720p")).toBe("normal");
    expect(resolveDefaultQualityOptionId(ttOpts, "480p")).toBe("low");
    expect(resolveDefaultQualityOptionId(ttOpts, "audio")).toBe("audio");

    const ytOpts = getFastLaneQualityOptions("youtube", {
      detectedHeights: [2160, 1080, 720, 480, 360],
    });
    expect(ytOpts.map((o) => o.id)).toEqual(["2160p", "1080p", "720p", "480p", "audio"]);
    expect(resolveDefaultQualityOptionId(ytOpts, "best")).toBe("2160p");
    expect(resolveDefaultQualityOptionId(ytOpts, "1080p")).toBe("1080p");
    expect(resolveDefaultQualityOptionId(ytOpts, "720p")).toBe("720p");
    expect(resolveDefaultQualityOptionId(ytOpts, "audio")).toBe("audio");

    const igOpts = getFastLaneQualityOptions("instagram", { mediaType: "image" });
    expect(igOpts).toHaveLength(1);
    expect(resolveDefaultQualityOptionId(igOpts, "audio")).toBe("best");

    const xGifOpts = getFastLaneQualityOptions("twitter", {
      isGif: true,
      detectedHeights: [480],
    });
    expect(xGifOpts.map((o) => o.id)).toEqual(["gif", "480p"]);
    expect(xGifOpts[0].label).toBe("Animated GIF");
    expect(resolveDefaultQualityOptionId(xGifOpts, "best")).toBe("gif");
    expect(resolveDefaultQualityOptionId(xGifOpts, "720p")).toBe("gif");

    const xVideoOpts = getFastLaneQualityOptions("twitter");
    expect(xVideoOpts.map((o) => o.id)).toEqual(["1080p", "720p", "480p", "gif"]);
    expect(resolveDefaultQualityOptionId(xVideoOpts, "720p")).toBe("720p");
  });

  it("sanitizes filenames and preserves platform audio extensions", () => {
    expect(buildFastLaneFilename("youtube", "Song: Live / 4K?", "audio")).toBe(
      "Song Live 4K.m4a",
    );
    expect(buildFastLaneFilename("tiktok", "Dance * Clip", "hd")).toBe(
      "Dance Clip.mp4",
    );
    expect(buildFastLaneFilename("tiktok", "Wait for it...\nPart 1.5 #fyp", "hd")).toBe(
      "Wait for it... Part 1.5 #fyp.mp4",
    );
    expect(buildFastLaneFilename("tiktok", "Amazing sunset over Tokyo...", "audio")).toBe(
      "Amazing sunset over Tokyo.mp3",
    );
    expect(
      buildFastLaneFilename(
        "youtube",
        "How to build a quiet mechanical keyboard for late night coding and crisp acoustics in under thirty minutes",
        "1080p",
      ),
    ).toBe("How to build a quiet mechanical keyboard for late night coding and crisp acoustics in under.mp4");
    expect(buildFastLaneFilename("tiktok", "TikTok video #7392817465102948123", "hd")).toBe(
      "TikTok Download.mp4",
    );
    expect(buildFastLaneFilename("twitter", "Reaction", "gif")).toBe(
      "Reaction.gif",
    );
    expect(buildFastLaneFilename("instagram", "Photo", "best", "image")).toBe(
      "Photo.jpg",
    );
  });

  it("loads defaults and persists updated Share-Sheet Fast Lane preferences", () => {
    expect(loadShareFastLanePrefs()).toEqual(DEFAULT_SHARE_FAST_LANE_PREFS);

    const saved = saveShareFastLanePrefs({
      enabled: true,
      defaultQuality: "720p",
      autoSaveOnShare: true,
    });
    expect(saved).toEqual({
      enabled: true,
      defaultQuality: "720p",
      autoSaveOnShare: true,
    });
    expect(loadShareFastLanePrefs()).toEqual(saved);
  });
});
