import { describe, expect, it } from "vitest";
import {
  buildBatchOutputFilename,
  calculateTargetVideoBitrate,
  computeContainFitRect,
  computeCoverCropRect,
  encodePcmToWavBuffer,
  formatBytesCompact,
  PRESET_SIZER_OPTIONS,
} from "./tao-studio-tools";

describe("tao-studio-tools", () => {
  it("provides all 6 required Discord / TikTok / Avatar / Wallpaper / Sticker presets", () => {
    const ids = PRESET_SIZER_OPTIONS.map((p) => p.id);
    expect(ids).toEqual([
      "discord-10mb",
      "discord-nitro-50mb",
      "pfp-1x1",
      "wallpaper-16x9",
      "wallpaper-9x16",
      "sticker-512",
    ]);
  });

  it("computes bounded target video bitrates for Discord caps", () => {
    const bps10mb = calculateTargetVideoBitrate(30, 9.4 * 1024 * 1024);
    expect(bps10mb).toBeGreaterThan(1_500_000);
    expect(bps10mb).toBeLessThan(3_000_000);

    const floorBps = calculateTargetVideoBitrate(3600, 1_000_000);
    expect(floorBps).toBe(220_000);
  });

  it("calculates centered cover-crop and contain-fit rectangles", () => {
    const squareFromWide = computeCoverCropRect(1920, 1080, 512, 512);
    expect(squareFromWide.sw).toBe(1080);
    expect(squareFromWide.sh).toBe(1080);
    expect(squareFromWide.sx).toBe(420);

    const fit = computeContainFitRect(1000, 500, 512, 512);
    expect(fit.dw).toBe(512);
    expect(fit.dh).toBe(256);
    expect(fit.dy).toBe(128);
  });

  it("encodes valid RIFF/WAVE 16-bit PCM headers and samples", () => {
    const left = new Float32Array([0, 0.5, -0.5, 1]);
    const right = new Float32Array([0, -0.5, 0.5, -1]);
    const buf = encodePcmToWavBuffer([left, right], 44100);
    expect(buf.byteLength).toBe(44 + 4 * 2 * 2);

    const view = new DataView(buf);
    const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
    expect(riff).toBe("RIFF");
    expect(wave).toBe("WAVE");
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(44100);
  });

  it("builds safe batch image filenames and compact byte labels", () => {
    expect(buildBatchOutputFilename("photo.01.webp", "jpeg")).toBe("photo.01.jpg");
    expect(buildBatchOutputFilename("avatar:test?.png", "webp", "_min")).toBe("avatar test _min.webp".replace(" _min", "_min"));
    expect(formatBytesCompact(1536)).toBe("1.5 KB");
    expect(formatBytesCompact(2 * 1024 * 1024)).toBe("2.00 MB");
  });
});
