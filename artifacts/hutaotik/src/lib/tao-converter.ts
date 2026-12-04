export type MediaSourceKind =
  | "static-webp"
  | "animated-webp"
  | "static-gif"
  | "animated-gif"
  | "video"
  | "audio"
  | "image";

export type SourceFormatId =
  | "webp"
  | "gif"
  | "mp4"
  | "mov"
  | "mkv"
  | "webm"
  | "avi"
  | "3gp"
  | "mp3"
  | "m4a"
  | "wav"
  | "ogg"
  | "opus"
  | "flac"
  | "aac"
  | "png"
  | "jpg"
  | "bmp"
  | "avif"
  | "svg";

export type TargetFormatId =
  | "mp4"
  | "webm"
  | "mov"
  | "mkv"
  | "gif"
  | "animated-webp"
  | "mp3"
  | "m4a"
  | "wav"
  | "ogg"
  | "flac"
  | "webp"
  | "png"
  | "jpg"
  | "bmp";

export type TargetGroup = "video" | "audio" | "image";

export type Mp3BitrateKbps = 128 | 192 | 320;

export interface TargetFormatOption {
  id: TargetFormatId;
  label: string;
  extension: string;
  mimeType: string;
  group: TargetGroup;
  description: string;
  supportsQualitySlider?: boolean;
  supportsLosslessToggle?: boolean;
  supportsMp3Bitrate?: boolean;
  firstFrameOnly?: boolean;
}

export interface DetectedMediaInfo {
  kind: MediaSourceKind;
  format: SourceFormatId;
  badgeLabel: string;
  detailLabel: string;
  isAnimated: boolean;
  frameCount?: number;
  durationMs?: number;
  width?: number;
  height?: number;
}

export interface ConversionOptions {
  mp3BitrateKbps: Mp3BitrateKbps;
  imageQuality: number; // 10..100
  webpLossless: boolean;
}

export const DEFAULT_CONVERSION_OPTIONS: ConversionOptions = {
  mp3BitrateKbps: 192,
  imageQuality: 90,
  webpLossless: false,
};

const ALL_TARGET_DEFINITIONS: Record<TargetFormatId, TargetFormatOption> = {
  mp4: {
    id: "mp4",
    label: "MP4",
    extension: "mp4",
    mimeType: "video/mp4",
    group: "video",
    description: "H.264/AAC universal video",
  },
  webm: {
    id: "webm",
    label: "WebM",
    extension: "webm",
    mimeType: "video/webm",
    group: "video",
    description: "Modern web video container",
  },
  mov: {
    id: "mov",
    label: "MOV",
    extension: "mov",
    mimeType: "video/quicktime",
    group: "video",
    description: "QuickTime compatible video",
  },
  mkv: {
    id: "mkv",
    label: "MKV",
    extension: "mkv",
    mimeType: "video/x-matroska",
    group: "video",
    description: "Matroska multi-track video",
  },
  gif: {
    id: "gif",
    label: "Animated GIF",
    extension: "gif",
    mimeType: "image/gif",
    group: "video",
    description: "Looping 256-color animation",
  },
  "animated-webp": {
    id: "animated-webp",
    label: "Animated WebP",
    extension: "webp",
    mimeType: "image/webp",
    group: "video",
    description: "Rich-color looping WebP",
  },
  mp3: {
    id: "mp3",
    label: "MP3",
    extension: "mp3",
    mimeType: "audio/mpeg",
    group: "audio",
    description: "Universal MP3 audio",
    supportsMp3Bitrate: true,
  },
  m4a: {
    id: "m4a",
    label: "M4A (AAC)",
    extension: "m4a",
    mimeType: "audio/mp4",
    group: "audio",
    description: "High-efficiency AAC audio",
  },
  wav: {
    id: "wav",
    label: "WAV",
    extension: "wav",
    mimeType: "audio/wav",
    group: "audio",
    description: "Uncompressed PCM audio",
  },
  ogg: {
    id: "ogg",
    label: "OGG",
    extension: "ogg",
    mimeType: "audio/ogg",
    group: "audio",
    description: "Open Vorbis/Opus audio",
  },
  flac: {
    id: "flac",
    label: "FLAC",
    extension: "flac",
    mimeType: "audio/flac",
    group: "audio",
    description: "Lossless compressed audio",
  },
  webp: {
    id: "webp",
    label: "WebP",
    extension: "webp",
    mimeType: "image/webp",
    group: "image",
    description: "Compact modern WebP image",
    supportsQualitySlider: true,
    supportsLosslessToggle: true,
  },
  png: {
    id: "png",
    label: "PNG",
    extension: "png",
    mimeType: "image/png",
    group: "image",
    description: "Lossless transparent image",
  },
  jpg: {
    id: "jpg",
    label: "JPG",
    extension: "jpg",
    mimeType: "image/jpeg",
    group: "image",
    description: "Compatible JPEG photo",
    supportsQualitySlider: true,
  },
  bmp: {
    id: "bmp",
    label: "BMP",
    extension: "bmp",
    mimeType: "image/bmp",
    group: "image",
    description: "Uncompressed bitmap image",
  },
};

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  if (offset < 0 || offset + length > bytes.length) return "";
  let out = "";
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[offset + i]);
  }
  return out;
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  if (offset + 4 > bytes.length) return 0;
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  if (offset + 3 > bytes.length) return 0;
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16)) >>> 0;
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  if (offset + 2 > bytes.length) return 0;
  return (bytes[offset] | (bytes[offset + 1] << 8)) >>> 0;
}

export interface WebpHeaderInspection {
  isWebp: boolean;
  isAnimated: boolean;
  frameCount: number;
  durationMs: number;
  width?: number;
  height?: number;
}

/**
 * Deep-inspects RIFF/WEBP chunks (VP8X animation bit, ANIM header, and ANMF frames)
 * to distinguish a static WebP image from an animated / video WebP file.
 */
export function inspectWebpBytes(bytes: Uint8Array): WebpHeaderInspection {
  if (bytes.length < 12 || readAscii(bytes, 0, 4) !== "RIFF" || readAscii(bytes, 8, 4) !== "WEBP") {
    return { isWebp: false, isAnimated: false, frameCount: 0, durationMs: 0 };
  }

  let vp8xAnimFlag = false;
  let hasAnimChunk = false;
  let anmfCount = 0;
  let durationMs = 0;
  let width: number | undefined;
  let height: number | undefined;

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkSize = readUint32LE(bytes, offset + 4);
    const dataStart = offset + 8;

    if (chunkId === "VP8X" && dataStart + 10 <= bytes.length) {
      const flags = bytes[dataStart];
      if ((flags & 0x02) !== 0) {
        vp8xAnimFlag = true;
      }
      width = 1 + readUint24LE(bytes, dataStart + 4);
      height = 1 + readUint24LE(bytes, dataStart + 7);
    } else if (chunkId === "ANIM") {
      hasAnimChunk = true;
    } else if (chunkId === "ANMF") {
      anmfCount += 1;
      if (dataStart + 15 <= bytes.length) {
        const frameDuration = readUint24LE(bytes, dataStart + 12);
        durationMs += frameDuration > 0 ? frameDuration : 40;
      }
    }

    const paddedSize = chunkSize + (chunkSize & 1);
    const nextOffset = dataStart + paddedSize;
    if (nextOffset <= offset) break;
    offset = nextOffset;
  }

  const isAnimated = vp8xAnimFlag || hasAnimChunk || anmfCount > 1 || anmfCount === 1;
  return {
    isWebp: true,
    isAnimated,
    frameCount: isAnimated ? Math.max(1, anmfCount) : 1,
    durationMs,
    width,
    height,
  };
}

export interface GifHeaderInspection {
  isGif: boolean;
  isAnimated: boolean;
  frameCount: number;
  width?: number;
  height?: number;
}

/**
 * Parses GIF87a / GIF89a descriptors & sub-blocks to detect multi-frame animated GIFs vs single-frame static GIFs.
 */
export function inspectGifBytes(bytes: Uint8Array): GifHeaderInspection {
  const sig = readAscii(bytes, 0, 6);
  if (sig !== "GIF87a" && sig !== "GIF89a") {
    return { isGif: false, isAnimated: false, frameCount: 0 };
  }
  if (bytes.length < 13) {
    return { isGif: true, isAnimated: false, frameCount: 1 };
  }

  const width = readUint16LE(bytes, 6);
  const height = readUint16LE(bytes, 8);
  const packed = bytes[10];
  let offset = 13;

  // Skip Global Color Table if present
  if ((packed & 0x80) !== 0) {
    const gctEntries = 1 << ((packed & 0x07) + 1);
    offset += gctEntries * 3;
  }

  let frameCount = 0;

  const skipSubBlocks = (pos: number): number => {
    let cur = pos;
    while (cur < bytes.length) {
      const blockLen = bytes[cur];
      cur += 1;
      if (blockLen === 0) break;
      cur += blockLen;
    }
    return cur;
  };

  while (offset < bytes.length) {
    const introducer = bytes[offset];
    if (introducer === 0x3b) {
      // Trailer
      break;
    }
    if (introducer === 0x21) {
      // Extension block: 0x21 <label> <sub-blocks...>
      if (offset + 2 > bytes.length) break;
      offset = skipSubBlocks(offset + 2);
      continue;
    }
    if (introducer === 0x2c) {
      // Image Descriptor: 0x2C + 9 bytes
      frameCount += 1;
      if (frameCount >= 2) {
        return { isGif: true, isAnimated: true, frameCount, width, height };
      }
      if (offset + 10 > bytes.length) break;
      const imgPacked = bytes[offset + 9];
      offset += 10;
      if ((imgPacked & 0x80) !== 0) {
        const lctEntries = 1 << ((imgPacked & 0x07) + 1);
        offset += lctEntries * 3;
      }
      // Skip LZW minimum code size byte + image data sub-blocks
      if (offset >= bytes.length) break;
      offset = skipSubBlocks(offset + 1);
      continue;
    }
    break;
  }

  return {
    isGif: true,
    isAnimated: frameCount > 1,
    frameCount: Math.max(1, frameCount),
    width,
    height,
  };
}

function normalizeExt(fileName?: string): string {
  if (!fileName) return "";
  const idx = fileName.lastIndexOf(".");
  if (idx < 0) return "";
  return fileName
    .slice(idx + 1)
    .trim()
    .toLowerCase();
}

function bytesContainAscii(bytes: Uint8Array, needle: string, maxOffset = 96): boolean {
  const limit = Math.min(bytes.length, maxOffset);
  const text = readAscii(bytes, 0, limit).toLowerCase();
  return text.includes(needle.toLowerCase());
}

/**
 * Inspects binary magic headers + stream markers (with filename/MIME fallback for container ambiguity)
 * and returns a normalized DetectedMediaInfo descriptor.
 */
export function inspectMediaBytes(
  bytes: Uint8Array,
  fileName = "",
  mimeType = "",
): DetectedMediaInfo {
  const ext = normalizeExt(fileName);
  const mime = mimeType.trim().toLowerCase();

  // 1. RIFF family: WEBP, WAVE, AVI
  if (bytes.length >= 12 && readAscii(bytes, 0, 4) === "RIFF") {
    const formType = readAscii(bytes, 8, 4);
    if (formType === "WEBP") {
      const webp = inspectWebpBytes(bytes);
      if (webp.isAnimated) {
        const secLabel =
          webp.durationMs > 0 ? ` · ${(webp.durationMs / 1000).toFixed(1)}s` : "";
        return {
          kind: "animated-webp",
          format: "webp",
          badgeLabel: "Animated / Video WebP",
          detailLabel: `Motion WebP detected (${webp.frameCount} frame${webp.frameCount === 1 ? "" : "s"}${secLabel}) — video & audio targets unlocked`,
          isAnimated: true,
          frameCount: webp.frameCount,
          durationMs: webp.durationMs,
          width: webp.width,
          height: webp.height,
        };
      }
      return {
        kind: "static-webp",
        format: "webp",
        badgeLabel: "Static WebP Image",
        detailLabel: "Single-frame WebP image detected — image targets ready",
        isAnimated: false,
        frameCount: 1,
        width: webp.width,
        height: webp.height,
      };
    }
    if (formType === "WAVE") {
      return {
        kind: "audio",
        format: "wav",
        badgeLabel: "WAV Audio",
        detailLabel: "Uncompressed RIFF/WAVE audio detected",
        isAnimated: false,
      };
    }
    if (formType === "AVI ") {
      return {
        kind: "video",
        format: "avi",
        badgeLabel: "AVI Video",
        detailLabel: "RIFF/AVI video container detected",
        isAnimated: true,
      };
    }
  }

  // 2. GIF87a / GIF89a
  if (bytes.length >= 6) {
    const gif = inspectGifBytes(bytes);
    if (gif.isGif) {
      if (gif.isAnimated) {
        return {
          kind: "animated-gif",
          format: "gif",
          badgeLabel: "Animated GIF",
          detailLabel: "Multi-frame animated GIF detected — video, WebP & frame targets ready",
          isAnimated: true,
          frameCount: gif.frameCount,
          width: gif.width,
          height: gif.height,
        };
      }
      return {
        kind: "static-gif",
        format: "gif",
        badgeLabel: "Static GIF Image",
        detailLabel: "Single-frame GIF image detected — static image targets ready",
        isAnimated: false,
        frameCount: 1,
        width: gif.width,
        height: gif.height,
      };
    }
  }

  // 3. PNG (89 50 4E 47 0D 0A 1A 0A)
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return {
      kind: "image",
      format: "png",
      badgeLabel: "PNG Image",
      detailLabel: "Lossless PNG image detected",
      isAnimated: false,
    };
  }

  // 4. JPEG (FF D8 FF)
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return {
      kind: "image",
      format: "jpg",
      badgeLabel: "JPG Image",
      detailLabel: "JPEG photo detected",
      isAnimated: false,
    };
  }

  // 5. BMP ("BM")
  if (bytes.length >= 6 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return {
      kind: "image",
      format: "bmp",
      badgeLabel: "BMP Image",
      detailLabel: "Bitmap image detected",
      isAnimated: false,
    };
  }

  // 6. ISO BMFF ("ftyp" at offset 4): AVIF, M4A, MOV, 3GP, MP4
  if (bytes.length >= 12 && readAscii(bytes, 4, 4) === "ftyp") {
    const brand = readAscii(bytes, 8, 4);
    const brandLower = brand.toLowerCase();
    if (brandLower === "avif" || brandLower === "avis" || bytesContainAscii(bytes, "avif", 32)) {
      return {
        kind: "image",
        format: "avif",
        badgeLabel: "AVIF Image",
        detailLabel: "AV1 image container detected",
        isAnimated: false,
      };
    }
    if (brand === "M4A " || brand === "M4B " || ext === "m4a" || mime === "audio/mp4" || mime === "audio/x-m4a") {
      return {
        kind: "audio",
        format: "m4a",
        badgeLabel: "M4A Audio",
        detailLabel: "AAC/M4A audio container detected",
        isAnimated: false,
      };
    }
    if (brand === "qt  " || ext === "mov") {
      return {
        kind: "video",
        format: "mov",
        badgeLabel: "MOV Video",
        detailLabel: "QuickTime MOV video detected",
        isAnimated: true,
      };
    }
    if (brandLower.startsWith("3gp") || brandLower.startsWith("3g2") || ext === "3gp") {
      return {
        kind: "video",
        format: "3gp",
        badgeLabel: "3GP Video",
        detailLabel: "3GPP mobile video detected",
        isAnimated: true,
      };
    }
    return {
      kind: "video",
      format: "mp4",
      badgeLabel: "MP4 Video",
      detailLabel: "MP4 video & audio container detected",
      isAnimated: true,
    };
  }

  // 7. EBML (1A 45 DF A3): WebM / Matroska MKV
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    if (bytesContainAscii(bytes, "webm", 96) || ext === "webm" || mime === "video/webm") {
      return {
        kind: "video",
        format: "webm",
        badgeLabel: "WebM Video",
        detailLabel: "WebM video container detected",
        isAnimated: true,
      };
    }
    return {
      kind: "video",
      format: "mkv",
      badgeLabel: "MKV Video",
      detailLabel: "Matroska MKV video container detected",
      isAnimated: true,
    };
  }

  // 8. OGG / OPUS ("OggS")
  if (bytes.length >= 4 && readAscii(bytes, 0, 4) === "OggS") {
    if (bytesContainAscii(bytes, "OpusHead", 128) || ext === "opus") {
      return {
        kind: "audio",
        format: "opus",
        badgeLabel: "Opus Audio",
        detailLabel: "Ogg Opus audio stream detected",
        isAnimated: false,
      };
    }
    return {
      kind: "audio",
      format: "ogg",
      badgeLabel: "OGG Audio",
      detailLabel: "Ogg Vorbis audio stream detected",
      isAnimated: false,
    };
  }

  // 9. FLAC ("fLaC")
  if (bytes.length >= 4 && readAscii(bytes, 0, 4) === "fLaC") {
    return {
      kind: "audio",
      format: "flac",
      badgeLabel: "FLAC Audio",
      detailLabel: "Lossless FLAC audio stream detected",
      isAnimated: false,
    };
  }

  // 10. MP3 / ADTS AAC ("ID3" or MPEG/ADTS sync word)
  if (bytes.length >= 3 && readAscii(bytes, 0, 3) === "ID3") {
    return {
      kind: "audio",
      format: ext === "aac" ? "aac" : "mp3",
      badgeLabel: ext === "aac" ? "AAC Audio" : "MP3 Audio",
      detailLabel: ext === "aac" ? "AAC audio stream detected" : "MP3 audio file detected",
      isAnimated: false,
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) {
    const isAdts = (bytes[1] & 0xf6) === 0xf0;
    if (isAdts && ext === "aac") {
      return {
        kind: "audio",
        format: "aac",
        badgeLabel: "AAC Audio",
        detailLabel: "ADTS AAC audio stream detected",
        isAnimated: false,
      };
    }
    return {
      kind: "audio",
      format: "mp3",
      badgeLabel: "MP3 Audio",
      detailLabel: "MPEG audio stream detected",
      isAnimated: false,
    };
  }

  // 11. SVG XML header
  if (bytes.length > 0) {
    const headText = new TextDecoder("utf-8", { fatal: false })
      .decode(bytes.subarray(0, Math.min(bytes.length, 512)))
      .trimStart()
      .toLowerCase();
    if (headText.startsWith("<svg") || (headText.startsWith("<?xml") && headText.includes("<svg"))) {
      return {
        kind: "image",
        format: "svg",
        badgeLabel: "SVG Vector",
        detailLabel: "Scalable vector graphic detected",
        isAnimated: false,
      };
    }
  }

  // 12. Extension / MIME fallbacks
  const videoExts: Record<string, SourceFormatId> = {
    mp4: "mp4",
    m4v: "mp4",
    mov: "mov",
    mkv: "mkv",
    webm: "webm",
    avi: "avi",
    "3gp": "3gp",
  };
  if (ext in videoExts || mime.startsWith("video/")) {
    const fmt = videoExts[ext] ?? (mime.includes("webm") ? "webm" : mime.includes("quicktime") ? "mov" : "mp4");
    return {
      kind: "video",
      format: fmt,
      badgeLabel: `${fmt.toUpperCase()} Video`,
      detailLabel: "Video file detected — video & audio extraction targets ready",
      isAnimated: true,
    };
  }

  const audioExts: Record<string, SourceFormatId> = {
    mp3: "mp3",
    m4a: "m4a",
    wav: "wav",
    ogg: "ogg",
    oga: "ogg",
    opus: "opus",
    flac: "flac",
    aac: "aac",
  };
  if (ext in audioExts || mime.startsWith("audio/")) {
    const fmt = audioExts[ext] ?? "mp3";
    return {
      kind: "audio",
      format: fmt,
      badgeLabel: `${fmt.toUpperCase()} Audio`,
      detailLabel: "Audio file detected — audio conversion targets ready",
      isAnimated: false,
    };
  }

  if (ext === "webp" || mime === "image/webp") {
    return {
      kind: "static-webp",
      format: "webp",
      badgeLabel: "Static WebP Image",
      detailLabel: "WebP image detected",
      isAnimated: false,
    };
  }
  if (ext === "gif" || mime === "image/gif") {
    return {
      kind: "static-gif",
      format: "gif",
      badgeLabel: "Static GIF Image",
      detailLabel: "GIF image detected",
      isAnimated: false,
    };
  }
  if (ext === "jpg" || ext === "jpeg" || mime === "image/jpeg") {
    return {
      kind: "image",
      format: "jpg",
      badgeLabel: "JPG Image",
      detailLabel: "JPEG image detected",
      isAnimated: false,
    };
  }
  if (ext === "bmp" || mime === "image/bmp") {
    return {
      kind: "image",
      format: "bmp",
      badgeLabel: "BMP Image",
      detailLabel: "Bitmap image detected",
      isAnimated: false,
    };
  }
  if (ext === "avif" || mime === "image/avif") {
    return {
      kind: "image",
      format: "avif",
      badgeLabel: "AVIF Image",
      detailLabel: "AVIF image detected",
      isAnimated: false,
    };
  }
  if (ext === "svg" || mime === "image/svg+xml") {
    return {
      kind: "image",
      format: "svg",
      badgeLabel: "SVG Vector",
      detailLabel: "SVG graphic detected",
      isAnimated: false,
    };
  }

  return {
    kind: "image",
    format: "png",
    badgeLabel: "PNG Image",
    detailLabel: "Image file detected",
    isAnimated: false,
  };
}

/**
 * Reads enough bytes from a File/Blob to perform accurate header & animation chunk inspection.
 */
export async function inspectMediaFile(
  file: Blob & { name?: string; type?: string },
): Promise<DetectedMediaInfo> {
  // Read up to 2 MB so multi-frame GIF / animated WebP ANMF duration sums are accurate without loading huge videos
  const maxInspectBytes = Math.min(file.size, 2 * 1024 * 1024);
  const buffer = await file.slice(0, maxInspectBytes).arrayBuffer();
  return inspectMediaBytes(new Uint8Array(buffer), file.name ?? "", file.type ?? "");
}

function cloneTarget(id: TargetFormatId, overrides?: Partial<TargetFormatOption>): TargetFormatOption {
  return {
    ...ALL_TARGET_DEFINITIONS[id],
    ...overrides,
  };
}

/**
 * Returns ONLY valid, relevant target formats for the detected input media,
 * automatically excluding the file's current format.
 */
export function getAvailableTargets(detected: DetectedMediaInfo): TargetFormatOption[] {
  switch (detected.kind) {
    case "static-webp":
      return [cloneTarget("png"), cloneTarget("jpg"), cloneTarget("bmp")];

    case "animated-webp":
      return [
        cloneTarget("mp4"),
        cloneTarget("gif"),
        cloneTarget("webm"),
        cloneTarget("mp3"),
        cloneTarget("png", {
          label: "First-Frame PNG",
          description: "Export crisp first frame as PNG",
          firstFrameOnly: true,
        }),
        cloneTarget("jpg", {
          label: "First-Frame JPG",
          description: "Export first frame as JPEG",
          firstFrameOnly: true,
        }),
      ];

    case "animated-gif":
      return [
        cloneTarget("mp4"),
        cloneTarget("webm"),
        cloneTarget("animated-webp"),
        cloneTarget("png", {
          label: "First-Frame PNG",
          description: "Export crisp first frame as PNG",
          firstFrameOnly: true,
        }),
        cloneTarget("jpg", {
          label: "First-Frame JPG",
          description: "Export first frame as JPEG",
          firstFrameOnly: true,
        }),
      ];

    case "static-gif":
      return [cloneTarget("png"), cloneTarget("webp"), cloneTarget("jpg")];

    case "video": {
      const videoCandidates: TargetFormatId[] = [
        "mp4",
        "webm",
        "mov",
        "mkv",
        "gif",
        "animated-webp",
      ];
      const audioCandidates: TargetFormatId[] = ["mp3", "m4a", "wav", "ogg", "flac"];
      const filteredVideo = videoCandidates
        .filter((id) => id !== detected.format)
        .map((id) => cloneTarget(id));
      const audioTargets = audioCandidates.map((id) => cloneTarget(id));
      return [...filteredVideo, ...audioTargets];
    }

    case "audio": {
      const audioCandidates: TargetFormatId[] = ["mp3", "m4a", "wav", "ogg", "flac"];
      return audioCandidates
        .filter((id) => id !== detected.format)
        .map((id) => cloneTarget(id));
    }

    case "image": {
      const imageCandidates: TargetFormatId[] = ["webp", "png", "jpg", "bmp"];
      return imageCandidates
        .filter((id) => id !== detected.format)
        .map((id) => cloneTarget(id));
    }
  }
}

export function buildConvertedFilename(originalName: string, target: TargetFormatOption): string {
  const base = originalName.replace(/\.[^.]+$/, "");
  const cleanBase =
    base
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || "converted_media";
  const suffix = target.firstFrameOnly ? "_frame1" : "_converted";
  return `${cleanBase}${suffix}.${target.extension}`;
}

/**
 * Encodes raw RGBA pixel data (from Canvas ImageData) into an uncompressed 24-bit BMP Blob.
 */
export function encodeRgbaToBmpBlob(width: number, height: number, rgba: Uint8ClampedArray): Blob {
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));
  const rowStride = (safeW * 3 + 3) & ~3; // 4-byte aligned BGR rows
  const pixelBytes = rowStride * safeH;
  const headerBytes = 14 + 40;
  const totalBytes = headerBytes + pixelBytes;

  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);

  // BITMAPFILEHEADER (14 bytes)
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  view.setUint32(2, totalBytes, true);
  view.setUint32(10, headerBytes, true);

  // BITMAPINFOHEADER (40 bytes, bottom-up rows)
  view.setUint32(14, 40, true);
  view.setInt32(18, safeW, true);
  view.setInt32(22, safeH, true);
  view.setUint16(26, 1, true); // planes
  view.setUint16(28, 24, true); // 24-bit BGR (composited over white/dark as needed)
  view.setUint32(34, pixelBytes, true);
  view.setInt32(38, 2835, true); // 72 DPI
  view.setInt32(42, 2835, true);

  for (let y = 0; y < safeH; y++) {
    const srcRow = (safeH - 1 - y) * safeW * 4;
    const dstRow = headerBytes + y * rowStride;
    for (let x = 0; x < safeW; x++) {
      const si = srcRow + x * 4;
      const di = dstRow + x * 3;
      const a = (rgba[si + 3] ?? 255) / 255;
      // Composite alpha cleanly onto white for 24-bit BMP compatibility
      const r = Math.round((rgba[si] ?? 0) * a + 255 * (1 - a));
      const g = Math.round((rgba[si + 1] ?? 0) * a + 255 * (1 - a));
      const b = Math.round((rgba[si + 2] ?? 0) * a + 255 * (1 - a));
      out[di] = b;
      out[di + 1] = g;
      out[di + 2] = r;
    }
  }

  return new Blob([out], { type: "image/bmp" });
}
