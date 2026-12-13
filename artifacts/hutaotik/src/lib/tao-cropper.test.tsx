import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaoCropperSection } from "@/components/tao-cropper";
import TaotoolsPage from "@/pages/taotools";
import { inspectMediaBytes } from "@/lib/tao-converter";
import {
  buildCroppedFilename,
  clampCropRect,
  computeCenteredAspectCrop,
  resizeCropRectFromHandle,
  toPixelCropBox,
} from "@/lib/tao-cropper";

describe("TaoCropper Geometry, Pixel Clamping & UI", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("computes centered aspect-ratio crops accurately for landscape and portrait media", () => {
    // 1:1 square inside 1920x1080 -> 1080x1080 centered horizontally
    const squareIn16x9 = computeCenteredAspectCrop(1920, 1080, 1);
    const pxSquare = toPixelCropBox(squareIn16x9, 1920, 1080, true);
    expect(pxSquare.width).toBe(1080);
    expect(pxSquare.height).toBe(1080);
    expect(pxSquare.x).toBe(420);
    expect(pxSquare.y).toBe(0);

    // 16:9 inside 1080x1920 vertical video -> 1080x608 (even height) centered vertically
    const wideIn9x16 = computeCenteredAspectCrop(1080, 1920, 16 / 9);
    const pxWide = toPixelCropBox(wideIn9x16, 1080, 1920, true);
    expect(pxWide.width).toBe(1080);
    expect(pxWide.height % 2).toBe(0);
    expect(Math.abs(pxWide.height - 608)).toBeLessThanOrEqual(2);
    expect(pxWide.y).toBeGreaterThan(600);
  });

  it("pans and resizes freeform and aspect-locked crop boxes within [0, 1] bounds", () => {
    const start = clampCropRect({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 });

    // Pan beyond right/bottom clamps cleanly at 1.0
    const moved = resizeCropRectFromHandle(start, "move", 0.6, 0.7, 1000, 1000, null);
    expect(moved.x).toBeCloseTo(0.5, 4);
    expect(moved.y).toBeCloseTo(0.5, 4);
    expect(moved.w).toBeCloseTo(0.5, 4);
    expect(moved.h).toBeCloseTo(0.5, 4);

    // Resize SE corner in 1:1 aspect ratio on 1000x500 canvas
    const startLocked = computeCenteredAspectCrop(1000, 500, 1); // w = 0.5, h = 1.0
    const shrunk = resizeCropRectFromHandle(startLocked, "se", -0.2, -0.2, 1000, 500, 1);
    const shrunkPx = toPixelCropBox(shrunk, 1000, 500, false);
    expect(Math.abs(shrunkPx.width - shrunkPx.height)).toBeLessThanOrEqual(1);
  });

  it("enforces even pixel dimensions for H.264 video crops and builds clean filenames", () => {
    const oddBox = toPixelCropBox({ x: 0.111, y: 0.133, w: 0.777, h: 0.655 }, 1081, 1921, true);
    expect(oddBox.width % 2).toBe(0);
    expect(oddBox.height % 2).toBe(0);
    expect(oddBox.x + oddBox.width).toBeLessThanOrEqual(1081);
    expect(oddBox.y + oddBox.height).toBeLessThanOrEqual(1921);

    expect(buildCroppedFilename("dance:clip*final.mp4", "mp4")).toBe("dance clip final_cropped.mp4");
    expect(buildCroppedFilename("avatar.png", ".png")).toBe("avatar_cropped.png");
  });

  it("renders TaoCropper inside TaotoolsPage keep-alive panels for both videos and images", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
      clear: () => {},
    });

    const suiteHtml = renderToStaticMarkup(<TaotoolsPage initialTab="cropper" />);
    expect(suiteHtml).not.toContain('data-testid="taotools-tool-dropdown"');
    expect(suiteHtml).toContain('data-testid="taotools-quick-cropper"');
    expect(suiteHtml).toContain("TaoCropper");
    expect(suiteHtml).toContain('data-testid="taotools-panel-converter"');
    expect(suiteHtml).toContain('data-testid="taotools-panel-cropper"');
    expect(suiteHtml).toContain('data-testid="taotools-panel-compressor"');

    // Video cropper state
    const mp4Bytes = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
    const videoDetected = inspectMediaBytes(mp4Bytes, "reel.mp4", "video/mp4");
    const videoHtml = renderToStaticMarkup(
      <TaoCropperSection
        folderName="HutaoTik Downloads"
        initialState={{
          fileSummary: { name: "reel.mp4", size: 4_200_000 },
          detected: videoDetected,
          naturalSize: { width: 1080, height: 1920 },
          aspectId: "1:1",
          cropRect: computeCenteredAspectCrop(1080, 1920, 1),
        }}
      />,
    );
    expect(videoHtml).toContain('data-testid="tao-cropper-stage"');
    expect(videoHtml).toContain('data-testid="tao-cropper-box"');
    expect(videoHtml).toContain('data-testid="tao-cropper-aspect-dropdown"');
    expect(videoHtml).toContain("1080 × 1080 px");
    expect(videoHtml).toContain("Crop Video");

    // Image cropper state
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const imageDetected = inspectMediaBytes(pngBytes, "photo.png", "image/png");
    const imageHtml = renderToStaticMarkup(
      <TaoCropperSection
        folderName="HutaoTik Downloads"
        initialState={{
          fileSummary: { name: "photo.png", size: 320_000 },
          detected: imageDetected,
          naturalSize: { width: 800, height: 600 },
        }}
      />,
    );
    expect(imageHtml).toContain("800 × 600 px");
    expect(imageHtml).toContain("Crop Image");
  });
});
