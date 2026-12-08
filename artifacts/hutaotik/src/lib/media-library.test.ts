import { describe, expect, it } from "vitest";
import {
  formatMediaDuration,
  formatMediaSize,
  inferMediaKind,
  matchesAcceptFilter,
  parseAcceptedMediaKinds,
} from "./media-library";

describe("HutaoTik custom media library helpers", () => {
  it("infers media kinds from mime type and file extension", () => {
    expect(inferMediaKind("video/mp4", "clip.mp4")).toBe("video");
    expect(inferMediaKind("audio/mpeg", "song.mp3")).toBe("audio");
    expect(inferMediaKind("image/webp", "photo.webp")).toBe("image");
    expect(inferMediaKind("", "capture.mov")).toBe("video");
    expect(inferMediaKind("", "track.flac")).toBe("audio");
  });

  it("parses allowed media kinds and matches accept filters accurately", () => {
    const imgOnly = parseAcceptedMediaKinds("image/png,image/jpeg,image/webp");
    expect(Array.from(imgOnly)).toEqual(["image"]);

    const vidImg = parseAcceptedMediaKinds("video/*,image/*,.gif");
    expect(vidImg.has("video")).toBe(true);
    expect(vidImg.has("image")).toBe(true);
    expect(vidImg.has("audio")).toBe(false);

    expect(
      matchesAcceptFilter({ name: "clip.mp4", mimeType: "video/mp4" }, "video/*"),
    ).toBe(true);
    expect(
      matchesAcceptFilter({ name: "photo.jpg", mimeType: "image/jpeg" }, "video/*"),
    ).toBe(false);
    expect(
      matchesAcceptFilter(
        { name: "track.mp3", mimeType: "audio/mpeg" },
        "audio/*,.mp3",
      ),
    ).toBe(true);
  });

  it("formats media file sizes and video/audio durations cleanly", () => {
    expect(formatMediaSize(0)).toBe("0 B");
    expect(formatMediaSize(2048)).toBe("2.0 KB");
    expect(formatMediaSize(5 * 1024 * 1024)).toBe("5.0 MB");

    expect(formatMediaDuration(0)).toBe("");
    expect(formatMediaDuration(9000)).toBe("0:09");
    expect(formatMediaDuration(125_000)).toBe("2:05");
    expect(formatMediaDuration(3_661_000)).toBe("1:01:01");
  });
});
