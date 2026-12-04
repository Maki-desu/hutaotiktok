import type { DetectedMediaInfo } from "@/lib/tao-converter";
import type { ConvertedMediaOutput } from "@/lib/tao-converter-engine";
import { cropMediaNative, hasNativeMediaCropper } from "@/lib/native-media";

export type CropAspectId = "free" | "1:1" | "9:16" | "16:9" | "4:5" | "4:3";

export interface CropAspectPreset {
  id: CropAspectId;
  label: string;
  ratio: number | null; // width / height, or null for freeform
}

export const CROP_ASPECT_PRESETS: CropAspectPreset[] = [
  { id: "free", label: "Freeform", ratio: null },
  { id: "1:1", label: "1:1 · Square", ratio: 1 },
  { id: "9:16", label: "9:16 · TikTok / Reels", ratio: 9 / 16 },
  { id: "16:9", label: "16:9 · Landscape", ratio: 16 / 9 },
  { id: "4:5", label: "4:5 · Portrait", ratio: 4 / 5 },
  { id: "4:3", label: "4:3 · Standard", ratio: 4 / 3 },
];

export interface NormalizedCropRect {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
}

export interface PixelCropBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type CropDragHandle = "move" | "nw" | "ne" | "sw" | "se";

const MIN_NORM_SPAN = 0.08;

export const FULL_CROP_RECT: NormalizedCropRect = {
  x: 0,
  y: 0,
  w: 1,
  h: 1,
};

export function clampCropRect(
  rect: NormalizedCropRect,
  minSpan = MIN_NORM_SPAN,
): NormalizedCropRect {
  const safeMin = Math.max(0.02, Math.min(0.5, minSpan));
  const w = Math.max(safeMin, Math.min(1, Number.isFinite(rect.w) ? rect.w : 1));
  const h = Math.max(safeMin, Math.min(1, Number.isFinite(rect.h) ? rect.h : 1));
  const x = Math.max(0, Math.min(1 - w, Number.isFinite(rect.x) ? rect.x : 0));
  const y = Math.max(0, Math.min(1 - h, Number.isFinite(rect.y) ? rect.y : 0));
  return { x, y, w, h };
}

/**
 * Computes the largest centered normalized crop box matching `aspectRatio` (width / height)
 * inside media of dimensions `mediaWidth × mediaHeight`.
 */
export function computeCenteredAspectCrop(
  mediaWidth: number,
  mediaHeight: number,
  aspectRatio: number | null,
): NormalizedCropRect {
  if (!aspectRatio || !Number.isFinite(aspectRatio) || aspectRatio <= 0) {
    return { ...FULL_CROP_RECT };
  }
  const mw = Math.max(1, mediaWidth);
  const mh = Math.max(1, mediaHeight);
  const mediaAspect = mw / mh;

  // Normalized w / h must satisfy (w * mw) / (h * mh) = aspectRatio -> w / h = aspectRatio / mediaAspect
  const normRatio = aspectRatio / mediaAspect;
  let w: number;
  let h: number;
  if (normRatio >= 1) {
    w = 1;
    h = Math.min(1, 1 / normRatio);
  } else {
    h = 1;
    w = Math.min(1, normRatio);
  }
  w = Math.max(MIN_NORM_SPAN, w);
  h = Math.max(MIN_NORM_SPAN, h);
  return clampCropRect({
    x: (1 - w) / 2,
    y: (1 - h) / 2,
    w,
    h,
  });
}

/**
 * Updates a normalized crop box from a pointer drag (`move` or one of the 4 corner handles),
 * honoring an optional locked aspect ratio (`width / height` in pixel space).
 */
export function resizeCropRectFromHandle(
  start: NormalizedCropRect,
  handle: CropDragHandle,
  dxNorm: number,
  dyNorm: number,
  mediaWidth: number,
  mediaHeight: number,
  aspectRatio: number | null,
): NormalizedCropRect {
  if (handle === "move") {
    return clampCropRect({
      x: start.x + dxNorm,
      y: start.y + dyNorm,
      w: start.w,
      h: start.h,
    });
  }

  const mw = Math.max(1, mediaWidth);
  const mh = Math.max(1, mediaHeight);
  const right = start.x + start.w;
  const bottom = start.y + start.h;

  if (!aspectRatio || aspectRatio <= 0) {
    let left = start.x;
    let top = start.y;
    let r = right;
    let b = bottom;

    if (handle === "nw" || handle === "sw") {
      left = Math.max(0, Math.min(right - MIN_NORM_SPAN, start.x + dxNorm));
    } else {
      r = Math.min(1, Math.max(start.x + MIN_NORM_SPAN, right + dxNorm));
    }

    if (handle === "nw" || handle === "ne") {
      top = Math.max(0, Math.min(bottom - MIN_NORM_SPAN, start.y + dyNorm));
    } else {
      b = Math.min(1, Math.max(start.y + MIN_NORM_SPAN, bottom + dyNorm));
    }

    return clampCropRect({ x: left, y: top, w: r - left, h: b - top });
  }

  // Aspect-locked corner resize: normW / normH = normRatio
  const normRatio = aspectRatio / (mw / mh);
  const anchorX = handle === "nw" || handle === "sw" ? right : start.x;
  const anchorY = handle === "nw" || handle === "ne" ? bottom : start.y;

  const maxAvailW = handle === "nw" || handle === "sw" ? anchorX : 1 - anchorX;
  const maxAvailH = handle === "nw" || handle === "ne" ? anchorY : 1 - anchorY;
  const maxWByBounds = Math.min(maxAvailW, maxAvailH * normRatio);

  const rawW =
    handle === "nw" || handle === "sw" ? start.w - dxNorm : start.w + dxNorm;
  const minW = Math.max(MIN_NORM_SPAN, MIN_NORM_SPAN * normRatio);
  const nextW = Math.max(Math.min(minW, maxWByBounds), Math.min(maxWByBounds, rawW));
  const nextH = nextW / normRatio;

  const nextX = handle === "nw" || handle === "sw" ? anchorX - nextW : anchorX;
  const nextY = handle === "nw" || handle === "ne" ? anchorY - nextH : anchorY;

  return clampCropRect({ x: nextX, y: nextY, w: nextW, h: nextH }, 0.02);
}

/**
 * Converts a normalized crop rectangle into exact pixel coordinates within `naturalWidth × naturalHeight`.
 * When `forceEven` is true (for H.264/MP4 video encoders), width and height are rounded to even integers >= 2.
 */
export function toPixelCropBox(
  rect: NormalizedCropRect,
  naturalWidth: number,
  naturalHeight: number,
  forceEven = false,
): PixelCropBox {
  const nw = Math.max(2, Math.round(naturalWidth));
  const nh = Math.max(2, Math.round(naturalHeight));
  const clamped = clampCropRect(rect, 0.02);

  let x = Math.max(0, Math.min(nw - 2, Math.round(clamped.x * nw)));
  let y = Math.max(0, Math.min(nh - 2, Math.round(clamped.y * nh)));
  let width = Math.max(2, Math.min(nw - x, Math.round(clamped.w * nw)));
  let height = Math.max(2, Math.min(nh - y, Math.round(clamped.h * nh)));

  if (forceEven) {
    width = Math.max(2, width & ~1);
    height = Math.max(2, height & ~1);
    if (x + width > nw) x = Math.max(0, nw - width);
    if (y + height > nh) y = Math.max(0, nh - height);
  }

  return { x, y, width, height };
}

export function buildCroppedFilename(originalName: string, extension: string): string {
  const trimmed = (originalName || "media").trim();
  const dot = trimmed.lastIndexOf(".");
  const stem = (dot > 0 ? trimmed.slice(0, dot) : trimmed)
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const safeStem = stem || "media";
  const cleanExt = extension.replace(/^\.+/, "").toLowerCase() || "mp4";
  return `${safeStem}_cropped.${cleanExt}`;
}

export function isMotionCropSource(detected: DetectedMediaInfo | null): boolean {
  if (!detected) return false;
  return (
    detected.kind === "video" ||
    detected.kind === "animated-gif" ||
    detected.kind === "animated-webp"
  );
}

async function cropStaticImageInCanvas(
  file: File,
  detected: DetectedMediaInfo,
  crop: PixelCropBox,
): Promise<{ blob: Blob; mimeType: string; extension: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = "async";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image for cropping."));
      el.src = url;
    });

    const nw = Math.max(1, img.naturalWidth || img.width);
    const nh = Math.max(1, img.naturalHeight || img.height);
    const sx = Math.max(0, Math.min(nw - 1, crop.x));
    const sy = Math.max(0, Math.min(nh - 1, crop.y));
    const sw = Math.max(1, Math.min(nw - sx, crop.width));
    const sh = Math.max(1, Math.min(nh - sy, crop.height));

    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas context is unavailable.");

    const outExt =
      detected.format === "jpg"
        ? "jpg"
        : detected.format === "webp"
          ? "webp"
          : "png";
    const outMime =
      outExt === "jpg" ? "image/jpeg" : outExt === "webp" ? "image/webp" : "image/png";

    if (outExt === "jpg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, sw, sh);
    }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b && b.size > 0 ? resolve(b) : reject(new Error("Could not encode cropped image."))),
        outMime,
        outExt === "png" ? undefined : 0.92,
      );
    });

    return { blob, mimeType: outMime, extension: outExt };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function getSupportedBrowserVideoMime(): { mimeType: string; extension: string } {
  if (typeof MediaRecorder !== "undefined") {
    const candidates: Array<{ mimeType: string; extension: string }> = [
      { mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", extension: "mp4" },
      { mimeType: "video/mp4", extension: "mp4" },
      { mimeType: "video/webm;codecs=vp9,opus", extension: "webm" },
      { mimeType: "video/webm;codecs=vp8,opus", extension: "webm" },
      { mimeType: "video/webm", extension: "webm" },
    ];
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    }
  }
  return { mimeType: "", extension: "mp4" };
}

async function cropVideoInBrowserFallback(
  file: File,
  crop: PixelCropBox,
  onProgress?: (percent: number, status?: string) => void,
): Promise<{ blob: Blob; mimeType: string; extension: string }> {
  const chosen = getSupportedBrowserVideoMime();
  if (!chosen.mimeType) {
    throw new Error("Video cropping requires the HutaoTik Android app or a MediaRecorder-capable browser.");
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = objectUrl;
  video.playsInline = true;
  video.muted = true;
  video.preload = "auto";

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error("Could not decode video for cropping."));
    });

    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error("Could not read video duration.");
    }

    const cw = Math.max(2, crop.width & ~1);
    const ch = Math.max(2, crop.height & ~1);
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d");
    if (!ctx || !canvas.captureStream) {
      throw new Error("Canvas video capture is unavailable in this browser.");
    }

    const stream = canvas.captureStream(24);
    const recorder = new MediaRecorder(stream, {
      mimeType: chosen.mimeType,
      videoBitsPerSecond: 2_500_000,
    });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        const out = new Blob(chunks, { type: chosen.mimeType.split(";")[0] });
        if (out.size === 0) reject(new Error("Cropped video output was empty."));
        else resolve(out);
      };
      recorder.onerror = () => reject(new Error("Video encoder failed during cropping."));
    });

    video.currentTime = 0;
    recorder.start(200);
    await video.play();

    await new Promise<void>((resolve) => {
      let rafId = 0;
      const render = () => {
        if (video.ended || video.paused) {
          cancelAnimationFrame(rafId);
          resolve();
          return;
        }
        ctx.drawImage(video, crop.x, crop.y, cw, ch, 0, 0, cw, ch);
        const pct = Math.min(96, 10 + Math.round((video.currentTime / duration) * 86));
        onProgress?.(pct, "Cropping video frames…");
        rafId = requestAnimationFrame(render);
      };
      rafId = requestAnimationFrame(render);
      video.onended = () => {
        cancelAnimationFrame(rafId);
        resolve();
      };
    });

    if (recorder.state !== "inactive") recorder.stop();
    const outBlob = await donePromise;
    return {
      blob: outBlob,
      mimeType: chosen.mimeType.split(";")[0],
      extension: chosen.extension,
    };
  } finally {
    video.pause();
    video.removeAttribute("src");
    URL.revokeObjectURL(objectUrl);
  }
}

export async function runMediaCrop(params: {
  file: File;
  detected: DetectedMediaInfo;
  crop: PixelCropBox;
  durationSeconds?: number;
  onProgress?: (percent: number, status?: string) => void;
}): Promise<ConvertedMediaOutput> {
  const { file, detected, crop, durationSeconds = 0, onProgress } = params;

  // Fast zero-latency Canvas path for all static images (PNG, JPG, Static WebP, Static GIF, BMP, SVG, AVIF)
  if (!isMotionCropSource(detected)) {
    onProgress?.(25, "Cropping image…");
    const out = await cropStaticImageInCanvas(file, detected, crop);
    onProgress?.(100, `Cropped ${out.extension.toUpperCase()}`);
    return {
      size: out.blob.size,
      mimeType: out.mimeType,
      extension: out.extension,
      previewUrl: URL.createObjectURL(out.blob),
      nativeConvertedId: null,
      webBlob: out.blob,
    };
  }

  // Primary Android path for Video, Animated GIF & Animated WebP: bundled on-device FFmpeg
  if (hasNativeMediaCropper()) {
    const ext = file.name.split(".").pop() || detected.format || "mp4";
    const nativeOut = await cropMediaNative(
      file,
      ext,
      {
        sourceKind: detected.kind,
        cropX: crop.x,
        cropY: crop.y,
        cropW: crop.width,
        cropH: crop.height,
        durationSeconds,
      },
      onProgress,
    );
    return {
      size: nativeOut.size,
      mimeType: nativeOut.mimeType,
      extension: nativeOut.extension,
      previewUrl: nativeOut.previewUrl,
      nativeConvertedId: nativeOut.convertedId,
      webBlob: null,
    };
  }

  // Browser fallback for video cropping
  const webOut = await cropVideoInBrowserFallback(file, crop, onProgress);
  onProgress?.(100, `Cropped ${webOut.extension.toUpperCase()}`);
  return {
    size: webOut.blob.size,
    mimeType: webOut.mimeType,
    extension: webOut.extension,
    previewUrl: URL.createObjectURL(webOut.blob),
    nativeConvertedId: null,
    webBlob: webOut.blob,
  };
}
