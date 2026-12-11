export type PresetSizerId =
  | "discord-10mb"
  | "discord-nitro-50mb"
  | "pfp-1x1"
  | "wallpaper-16x9"
  | "wallpaper-9x16"
  | "sticker-512";

export interface PresetSizerOption {
  id: PresetSizerId;
  label: string;
  badge: string;
  summary: string;
  mediaKind: "both" | "image" | "video";
  targetWidth?: number;
  targetHeight?: number;
  fitMode?: "cover" | "contain";
  maxBytes?: number;
  outputImageFormat?: "jpeg" | "png" | "webp";
}

export const PRESET_SIZER_OPTIONS: readonly PresetSizerOption[] = [
  {
    id: "discord-10mb",
    label: "Discord 10 MB",
    badge: "≤ 10 MB",
    summary: "Compress video or photo cleanly under Discord's 10 MB upload cap",
    mediaKind: "both",
    maxBytes: Math.floor(9.4 * 1024 * 1024),
    outputImageFormat: "jpeg",
  },
  {
    id: "discord-nitro-50mb",
    label: "Discord Nitro 50 MB",
    badge: "≤ 50 MB",
    summary: "High-bitrate HD video or photo sized for 50 MB Nitro uploads",
    mediaKind: "both",
    maxBytes: Math.floor(47.5 * 1024 * 1024),
    outputImageFormat: "jpeg",
  },
  {
    id: "pfp-1x1",
    label: "Avatar / PFP 1:1",
    badge: "512 × 512",
    summary: "Square center-cropped profile avatar for Discord, TikTok & X",
    mediaKind: "both",
    targetWidth: 512,
    targetHeight: 512,
    fitMode: "cover",
    outputImageFormat: "png",
  },
  {
    id: "wallpaper-16x9",
    label: "Wallpaper 16:9",
    badge: "1920 × 1080",
    summary: "Full HD desktop widescreen crop for wallpapers & thumbnails",
    mediaKind: "both",
    targetWidth: 1920,
    targetHeight: 1080,
    fitMode: "cover",
    outputImageFormat: "jpeg",
  },
  {
    id: "wallpaper-9x16",
    label: "TikTok / Phone 9:16",
    badge: "1080 × 1920",
    summary: "Vertical full-screen framing for TikTok, Reels & phone wallpapers",
    mediaKind: "both",
    targetWidth: 1080,
    targetHeight: 1920,
    fitMode: "cover",
    outputImageFormat: "jpeg",
  },
  {
    id: "sticker-512",
    label: "Sticker 512 × 512",
    badge: "PNG / Fit",
    summary: "Square sticker-ready PNG preserving full frame & transparency",
    mediaKind: "image",
    targetWidth: 512,
    targetHeight: 512,
    fitMode: "contain",
    maxBytes: 512 * 1024,
    outputImageFormat: "png",
  },
];

export type BatchImageFormat = "jpeg" | "webp" | "png";

export const BATCH_IMAGE_FORMAT_OPTIONS: ReadonlyArray<{
  id: BatchImageFormat;
  label: string;
  mime: string;
  ext: string;
  supportsQuality: boolean;
}> = [
  { id: "jpeg", label: "JPG (Smallest)", mime: "image/jpeg", ext: "jpg", supportsQuality: true },
  { id: "webp", label: "WebP (Crisp & Light)", mime: "image/webp", ext: "webp", supportsQuality: true },
  { id: "png", label: "PNG (Lossless)", mime: "image/png", ext: "png", supportsQuality: false },
];

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function calculateTargetVideoBitrate(
  durationSec: number,
  targetBytes: number,
  audioBps = 96_000,
): number {
  const safeDuration = Math.max(1, Number.isFinite(durationSec) ? durationSec : 15);
  const safeBytes = Math.max(250_000, targetBytes);
  // Reserve 8% container overhead
  const totalBitsPerSec = Math.floor(((safeBytes * 0.92) * 8) / safeDuration);
  const videoBps = totalBitsPerSec - audioBps;
  return Math.max(220_000, Math.min(14_000_000, videoBps));
}

export function computeCoverCropRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): { sx: number; sy: number; sw: number; sh: number } {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const srcRatio = safeSrcW / safeSrcH;
  const dstRatio = Math.max(1, dstW) / Math.max(1, dstH);

  if (srcRatio > dstRatio) {
    const sw = safeSrcH * dstRatio;
    const sx = (safeSrcW - sw) / 2;
    return { sx, sy: 0, sw, sh: safeSrcH };
  }
  const sh = safeSrcW / dstRatio;
  const sy = (safeSrcH - sh) / 2;
  return { sx: 0, sy, sw: safeSrcW, sh };
}

export function computeContainFitRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): { dx: number; dy: number; dw: number; dh: number } {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const scale = Math.min(dstW / safeSrcW, dstH / safeSrcH);
  const dw = Math.max(1, Math.round(safeSrcW * scale));
  const dh = Math.max(1, Math.round(safeSrcH * scale));
  return {
    dx: Math.floor((dstW - dw) / 2),
    dy: Math.floor((dstH - dh) / 2),
    dw,
    dh,
  };
}

export function buildBatchOutputFilename(
  originalName: string,
  format: BatchImageFormat,
  suffix = "",
): string {
  const base = originalName
    .replace(/\.[^.]+$/, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, " ")
    .trim()
    .slice(0, 64) || "image";
  const ext = format === "jpeg" ? "jpg" : format;
  return `${base}${suffix}.${ext}`;
}

/**
 * Pure 16-bit PCM RIFF/WAVE encoder so local video-to-audio extraction works
 * offline in every browser with crisp lossless sound.
 */
export function encodePcmToWavBuffer(
  channels: readonly Float32Array[],
  sampleRate: number,
): ArrayBuffer {
  const numChannels = Math.max(1, Math.min(2, channels.length));
  const numFrames = channels[0]?.length ?? 0;
  const safeSampleRate = Math.max(8000, Math.round(sampleRate || 44100));
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = safeSampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, safeSampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = channels[ch]?.[i] ?? 0;
      const clamped = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
  }

  return buffer;
}
