import {
  convertMediaNative,
  discardConvertedMediaNative,
  hasNativeMediaConverter,
  saveConvertedMediaNative,
  shareConvertedMediaNative,
} from "@/lib/native-media";
import { saveBlobToDevice } from "@/lib/download-folder";
import type { DownloadProgressState } from "@/lib/download-progress";
import {
  encodeRgbaToBmpBlob,
  type ConversionOptions,
  type DetectedMediaInfo,
  type TargetFormatOption,
} from "@/lib/tao-converter";

export interface ConvertedMediaOutput {
  size: number;
  mimeType: string;
  extension: string;
  previewUrl: string;
  nativeConvertedId: string | null;
  webBlob: Blob | null;
}

async function rasterizeImageBlobToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = "async";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image in browser."));
      el.src = objectUrl;
    });
    const width = Math.max(1, img.naturalWidth || img.width || 512);
    const height = Math.max(1, img.naturalHeight || img.height || 512);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas context is unavailable.");
    ctx.drawImage(img, 0, 0, width, height);
    return canvas;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function rasterizeVideoFirstFrameToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error("Could not decode video frame."));
    });
    if (video.duration > 0.05) {
      video.currentTime = Math.min(0.1, video.duration / 4);
      await new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
        setTimeout(resolve, 400);
      });
    }

    const width = Math.max(1, video.videoWidth || 640);
    const height = Math.max(1, video.videoHeight || 360);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas context is unavailable.");
    ctx.drawImage(video, 0, 0, width, height);
    return canvas;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function canvasToTargetImageBlob(
  canvas: HTMLCanvasElement,
  target: TargetFormatOption,
  options: ConversionOptions,
): Promise<Blob> {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context is unavailable.");

  if (target.id === "bmp") {
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return encodeRgbaToBmpBlob(canvas.width, canvas.height, imageData.data);
  }

  let targetCanvas = canvas;
  if (target.id === "jpg") {
    const opaqueCanvas = document.createElement("canvas");
    opaqueCanvas.width = canvas.width;
    opaqueCanvas.height = canvas.height;
    const octx = opaqueCanvas.getContext("2d");
    if (octx) {
      octx.fillStyle = "#ffffff";
      octx.fillRect(0, 0, canvas.width, canvas.height);
      octx.drawImage(canvas, 0, 0);
      targetCanvas = opaqueCanvas;
    }
  }

  const qualityFraction =
    target.id === "webp" && options.webpLossless
      ? 1.0
      : Math.max(0.1, Math.min(1.0, options.imageQuality / 100));

  return await new Promise<Blob>((resolve, reject) => {
    targetCanvas.toBlob(
      (out) => {
        if (!out || out.size === 0) {
          reject(new Error(`Browser could not encode ${target.label}.`));
        } else {
          resolve(out);
        }
      },
      target.mimeType,
      target.id === "png" ? undefined : qualityFraction,
    );
  });
}

function encodeAudioBufferToWavBlob(audioBuffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, Math.max(1, audioBuffer.numberOfChannels));
  const sampleRate = audioBuffer.sampleRate;
  const length = audioBuffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export async function runMediaConversion(
  file: File,
  detected: DetectedMediaInfo,
  target: TargetFormatOption,
  options: ConversionOptions,
  onProgress?: (percent: number, status?: string) => void,
): Promise<ConvertedMediaOutput> {
  // Primary path on Android: On-device FFmpeg + native Bitmap/Animated-WebP engine
  if (hasNativeMediaConverter()) {
    let sourceBlob: Blob = file;
    let sourceExt = file.name.split(".").pop() || detected.format;
    let sourceKind: string = detected.kind;

    // Pre-rasterize SVG / AVIF via WebView Canvas so Android BitmapFactory receives crisp lossless pixels
    if (detected.format === "svg" || detected.format === "avif") {
      onProgress?.(5, `Rendering ${detected.format.toUpperCase()} vector/image…`);
      const canvas = await rasterizeImageBlobToCanvas(file);
      sourceBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not rasterize image."))), "image/png");
      });
      sourceExt = "png";
      sourceKind = "image";
    }

    const nativeOut = await convertMediaNative(
      sourceBlob,
      sourceExt,
      {
        sourceKind,
        targetFormat: target.id,
        mp3BitrateKbps: options.mp3BitrateKbps,
        imageQuality: options.imageQuality,
        webpLossless: options.webpLossless,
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

  // Web fallback path (for desktop browser preview / non-native environments)
  if (target.group === "image") {
    onProgress?.(20, `Decoding ${detected.badgeLabel}…`);
    const canvas =
      detected.kind === "video"
        ? await rasterizeVideoFirstFrameToCanvas(file)
        : await rasterizeImageBlobToCanvas(file);
    onProgress?.(65, `Encoding ${target.label}…`);
    const outBlob = await canvasToTargetImageBlob(canvas, target, options);
    onProgress?.(100, `Converted to ${target.label}`);
    return {
      size: outBlob.size,
      mimeType: target.mimeType,
      extension: target.extension,
      previewUrl: URL.createObjectURL(outBlob),
      nativeConvertedId: null,
      webBlob: outBlob,
    };
  }

  if (target.id === "wav" && typeof AudioContext !== "undefined") {
    onProgress?.(25, "Decoding audio stream…");
    const ctx = new AudioContext();
    try {
      const arrayBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      onProgress?.(75, "Encoding PCM WAV…");
      const wavBlob = encodeAudioBufferToWavBlob(decoded);
      onProgress?.(100, "Converted to WAV");
      return {
        size: wavBlob.size,
        mimeType: "audio/wav",
        extension: "wav",
        previewUrl: URL.createObjectURL(wavBlob),
        nativeConvertedId: null,
        webBlob: wavBlob,
      };
    } finally {
      await ctx.close().catch(() => {});
    }
  }

  throw new Error(
    `${target.label} conversion uses the on-device FFmpeg engine in the HutaoTik Android app.`,
  );
}

export async function saveConvertedMediaOutput(
  output: ConvertedMediaOutput,
  filename: string,
  folderName: string,
  onProgress?: (progress: DownloadProgressState) => void,
): Promise<string> {
  if (output.nativeConvertedId) {
    const saved = await saveConvertedMediaNative(
      output.nativeConvertedId,
      filename,
      folderName,
      onProgress,
    );
    return saved.filename;
  }
  if (output.webBlob) {
    await saveBlobToDevice(output.webBlob, filename, folderName, onProgress);
    return filename;
  }
  throw new Error("No converted output is available to save.");
}

export async function shareConvertedMediaOutput(
  output: ConvertedMediaOutput,
  filename: string,
): Promise<boolean> {
  if (output.nativeConvertedId) {
    return shareConvertedMediaNative(output.nativeConvertedId, filename);
  }
  if (output.webBlob && typeof navigator !== "undefined" && typeof navigator.share === "function") {
    const file = new File([output.webBlob], filename, { type: output.mimeType });
    if (!navigator.canShare || navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      return true;
    }
  }
  return false;
}

export function releaseConvertedMediaOutput(output: ConvertedMediaOutput | null): void {
  if (!output) return;
  if (output.nativeConvertedId) {
    discardConvertedMediaNative(output.nativeConvertedId);
  }
  if (output.previewUrl.startsWith("blob:")) {
    URL.revokeObjectURL(output.previewUrl);
  }
}
