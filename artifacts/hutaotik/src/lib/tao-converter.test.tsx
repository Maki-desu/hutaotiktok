import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaoConverterSection } from "@/components/tao-converter";
import TaotoolsPage from "@/pages/taotools";
import {
  buildConvertedFilename,
  encodeRgbaToBmpBlob,
  getAvailableTargets,
  inspectGifBytes,
  inspectMediaBytes,
  inspectWebpBytes,
} from "@/lib/tao-converter";

function asciiBytes(str: string): number[] {
  return Array.from(str).map((ch) => ch.charCodeAt(0));
}

function uint32LE(val: number): number[] {
  return [val & 0xff, (val >>> 8) & 0xff, (val >>> 16) & 0xff, (val >>> 24) & 0xff];
}

function uint24LE(val: number): number[] {
  return [val & 0xff, (val >>> 8) & 0xff, (val >>> 16) & 0xff];
}

function buildStaticWebpBytes(): Uint8Array {
  const vp8Payload = [0x9d, 0x01, 0x2a, 0x10, 0x00, 0x10, 0x00, 0x00];
  const chunk = [...asciiBytes("VP8 "), ...uint32LE(vp8Payload.length), ...vp8Payload];
  const riffBody = [...asciiBytes("WEBP"), ...chunk];
  return new Uint8Array([...asciiBytes("RIFF"), ...uint32LE(riffBody.length), ...riffBody]);
}

function buildAnimatedWebpBytes(frameCount = 2, durationMsPerFrame = 80): Uint8Array {
  // VP8X (10 bytes): flags byte 0 = 0x02 (Animation) | 0x10 (Alpha), canvas 320x240
  const vp8xData = [0x12, 0, 0, 0, ...uint24LE(319), ...uint24LE(239)];
  const vp8xChunk = [...asciiBytes("VP8X"), ...uint32LE(vp8xData.length), ...vp8xData];

  // ANIM (6 bytes)
  const animData = [0, 0, 0, 0, 0, 0];
  const animChunk = [...asciiBytes("ANIM"), ...uint32LE(animData.length), ...animData];

  const anmfChunks: number[] = [];
  for (let i = 0; i < frameCount; i++) {
    const vp8Sub = [...asciiBytes("VP8 "), ...uint32LE(4), 0, 0, 0, 0];
    const anmfHeader = [
      ...uint24LE(0),
      ...uint24LE(0),
      ...uint24LE(319),
      ...uint24LE(239),
      ...uint24LE(durationMsPerFrame),
      0x03,
    ];
    const anmfData = [...anmfHeader, ...vp8Sub];
    anmfChunks.push(...asciiBytes("ANMF"), ...uint32LE(anmfData.length), ...anmfData);
  }

  const riffBody = [...asciiBytes("WEBP"), ...vp8xChunk, ...animChunk, ...anmfChunks];
  return new Uint8Array([...asciiBytes("RIFF"), ...uint32LE(riffBody.length), ...riffBody]);
}

function buildGifBytes(frameCount: number): Uint8Array {
  // GIF89a + 16x16 logical screen descriptor, no GCT (packed = 0x00)
  const header = [...asciiBytes("GIF89a"), 0x10, 0x00, 0x10, 0x00, 0x00, 0x00, 0x00];
  const frames: number[] = [];
  for (let i = 0; i < frameCount; i++) {
    // Graphic Control Extension (optional realistic block)
    frames.push(0x21, 0xf9, 0x04, 0x00, 0x05, 0x00, 0x00, 0x00);
    // Image Descriptor (0x2C + 9 bytes, no LCT) + LZW min code size (0x02) + 1-byte sub-block + 0x00 terminator
    frames.push(0x2c, 0, 0, 0, 0, 0x10, 0x00, 0x10, 0x00, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00);
  }
  return new Uint8Array([...header, ...frames, 0x3b]);
}

describe("TaoConverter Smart Header Detection & Target Matrix", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("distinguishes Static WebP vs Animated/Video WebP via RIFF VP8X & ANIM/ANMF chunks", () => {
    const staticBytes = buildStaticWebpBytes();
    const staticWebp = inspectWebpBytes(staticBytes);
    expect(staticWebp.isWebp).toBe(true);
    expect(staticWebp.isAnimated).toBe(false);

    const staticDetected = inspectMediaBytes(staticBytes, "sticker.webp", "image/webp");
    expect(staticDetected.kind).toBe("static-webp");
    expect(getAvailableTargets(staticDetected).map((t) => t.id)).toEqual(["png", "jpg", "bmp"]);

    // Animated/Video WebP — even if misnamed with .png extension, header inspection wins
    const animBytes = buildAnimatedWebpBytes(3, 100);
    const animWebp = inspectWebpBytes(animBytes);
    expect(animWebp.isWebp).toBe(true);
    expect(animWebp.isAnimated).toBe(true);
    expect(animWebp.frameCount).toBe(3);
    expect(animWebp.durationMs).toBe(300);

    const animDetected = inspectMediaBytes(animBytes, "misnamed-motion.png", "image/png");
    expect(animDetected.kind).toBe("animated-webp");
    const animTargets = getAvailableTargets(animDetected).map((t) => t.id);
    expect(animTargets).toEqual(["mp4", "gif", "webm", "mp3", "png", "jpg"]);
    expect(animTargets).not.toContain("webp");
    expect(animTargets).not.toContain("animated-webp");
  });

  it("distinguishes Static GIF vs Animated Multi-Frame GIF", () => {
    const singleGifBytes = buildGifBytes(1);
    expect(inspectGifBytes(singleGifBytes).isAnimated).toBe(false);
    const staticGif = inspectMediaBytes(singleGifBytes, "still.gif", "image/gif");
    expect(staticGif.kind).toBe("static-gif");
    expect(getAvailableTargets(staticGif).map((t) => t.id)).toEqual(["png", "webp", "jpg"]);

    const multiGifBytes = buildGifBytes(3);
    expect(inspectGifBytes(multiGifBytes).isAnimated).toBe(true);
    const animGif = inspectMediaBytes(multiGifBytes, "dance.gif", "image/gif");
    expect(animGif.kind).toBe("animated-gif");
    expect(getAvailableTargets(animGif).map((t) => t.id)).toEqual([
      "mp4",
      "webm",
      "animated-webp",
      "png",
      "jpg",
    ]);
  });

  it("detects video, audio, and static image headers while always excluding the source format", () => {
    // MP4 ISO-BMFF header
    const mp4Header = new Uint8Array([
      0x00, 0x00, 0x00, 0x18,
      ...asciiBytes("ftyp"),
      ...asciiBytes("isom"),
      0, 0, 0, 0,
    ]);
    const mp4Info = inspectMediaBytes(mp4Header, "clip.mp4", "video/mp4");
    expect(mp4Info.kind).toBe("video");
    expect(mp4Info.format).toBe("mp4");
    const mp4Targets = getAvailableTargets(mp4Info).map((t) => t.id);
    expect(mp4Targets).not.toContain("mp4");
    expect(mp4Targets).toEqual([
      "webm",
      "mov",
      "mkv",
      "gif",
      "animated-webp",
      "mp3",
      "m4a",
      "wav",
      "ogg",
      "flac",
    ]);

    // MP3 ID3 header
    const mp3Header = new Uint8Array([...asciiBytes("ID3"), 0x04, 0x00, 0x00]);
    const mp3Info = inspectMediaBytes(mp3Header, "song.mp3", "audio/mpeg");
    expect(mp3Info.kind).toBe("audio");
    expect(mp3Info.format).toBe("mp3");
    const mp3Targets = getAvailableTargets(mp3Info).map((t) => t.id);
    expect(mp3Targets).toEqual(["m4a", "wav", "ogg", "flac"]);
    expect(mp3Targets).not.toContain("mp3");

    // PNG header
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pngInfo = inspectMediaBytes(pngHeader, "avatar.png", "image/png");
    expect(pngInfo.kind).toBe("image");
    expect(pngInfo.format).toBe("png");
    expect(getAvailableTargets(pngInfo).map((t) => t.id)).toEqual(["webp", "jpg", "bmp"]);
  });

  it("encodes valid 24-bit BMP blobs and builds clean output filenames", async () => {
    const rgba = new Uint8ClampedArray([
      255, 0, 0, 255,
      0, 255, 0, 255,
    ]);
    const bmpBlob = encodeRgbaToBmpBlob(2, 1, rgba);
    expect(bmpBlob.type).toBe("image/bmp");
    const buf = new Uint8Array(await bmpBlob.arrayBuffer());
    expect(buf[0]).toBe(0x42); // 'B'
    expect(buf[1]).toBe(0x4d); // 'M'
    // 54-byte header + 8-byte padded row (2 * 3 = 6 -> aligned to 8) = 62 bytes
    expect(buf.length).toBe(62);

    const pngTarget = getAvailableTargets(inspectMediaBytes(buildStaticWebpBytes()))[0];
    expect(buildConvertedFilename("my:cool*sticker.webp", pngTarget)).toBe(
      "my cool sticker_converted.png",
    );
  });

  it("renders TaoConverter inside TaotoolsPage with keep-alive panels and format-specific controls", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
      clear: () => {},
    });

    const suiteHtml = renderToStaticMarkup(<TaotoolsPage />);
    expect(suiteHtml).toContain("Taotools");
    expect(suiteHtml).not.toContain('data-testid="taotools-tool-dropdown"');
    expect(suiteHtml).toContain('data-testid="taotools-quick-converter"');
    expect(suiteHtml).toContain('data-testid="taotools-panel-converter"');
    expect(suiteHtml).toContain('data-testid="taotools-panel-compressor"');
    expect(suiteHtml).toContain('data-testid="tao-compressor-mode-presets"');
    expect(suiteHtml).toContain('data-testid="tao-compressor-mode-batch"');
    expect(suiteHtml).toContain("TaoConverter");

    const animDetected = inspectMediaBytes(buildAnimatedWebpBytes(4, 50), "loop.webp");
    const converterMp3Html = renderToStaticMarkup(
      <TaoConverterSection
        folderName="HutaoTik Downloads"
        initialState={{
          fileSummary: { name: "loop.webp", size: 48_000 },
          detected: animDetected,
          selectedTargetId: "mp3",
        }}
      />,
    );
    expect(converterMp3Html).toContain("Animated / Video WebP");
    expect(converterMp3Html).toContain('data-testid="tao-converter-format-dropdown"');
    expect(converterMp3Html).toContain("MP3");
    expect(converterMp3Html).toContain('data-testid="tao-converter-mp3-bitrate"');
    expect(converterMp3Html).toContain("192 kbps");

    const pngDetected = inspectMediaBytes(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      "art.png",
    );
    const converterWebpHtml = renderToStaticMarkup(
      <TaoConverterSection
        folderName="HutaoTik Downloads"
        initialState={{
          fileSummary: { name: "art.png", size: 120_000 },
          detected: pngDetected,
          selectedTargetId: "webp",
        }}
      />,
    );
    expect(converterWebpHtml).toContain('data-testid="tao-converter-format-dropdown"');
    expect(converterWebpHtml).toContain('data-testid="webp-lossless-toggle"');
    expect(converterWebpHtml).toContain("WebP Quality");
  });
});
