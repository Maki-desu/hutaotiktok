import { Capacitor } from "@capacitor/core";
import {
  clampPercent,
  registerNativeDownloadProgressListener,
  type DownloadProgressState,
} from "@/lib/download-progress";

interface NativeMediaBridge {
  beginTempSave?(extension: string): string;
  appendTempSaveChunk?(saveId: string, base64Chunk: string): boolean;
  abortTempSave?(saveId: string): void;
  convertTempVideoToGif?(
    saveId: string,
    filename: string,
    folderName: string,
    maxSeconds: number,
    requestId: string,
  ): void;
  compressTempVideo?(
    saveId: string,
    crf: number,
    maxHeight: number,
    requestId: string,
  ): void;
  saveCompressedVideo?(
    compressedId: string,
    filename: string,
    folderName: string,
    requestId: string,
  ): void;
  shareCompressedVideo?(compressedId: string, filename: string): boolean;
  discardCompressedVideo?(compressedId: string): void;
  convertTempMedia?(
    saveId: string,
    sourceKind: string,
    targetFormat: string,
    mp3BitrateKbps: number,
    imageQuality: number,
    webpLossless: boolean,
    requestId: string,
  ): void;
  cropTempMedia?(
    saveId: string,
    sourceKind: string,
    cropX: number,
    cropY: number,
    cropW: number,
    cropH: number,
    durationSeconds: number,
    requestId: string,
  ): void;
  reverseTempVideo?(
    saveId: string,
    audioMode: string,
    speedMultiplier: number,
    boomerang: boolean,
    durationSeconds: number,
    requestId: string,
  ): void;
  saveConvertedMedia?(
    convertedId: string,
    filename: string,
    folderName: string,
    requestId: string,
  ): void;
  shareConvertedMedia?(convertedId: string, filename: string): boolean;
  discardConvertedMedia?(convertedId: string): void;
}

declare global {
  interface Window {
    onNativeMediaResult?: (requestId: string, response: string) => void;
  }
}

const pendingMediaRequests = new Map<
  string,
  { resolve: (data: Record<string, unknown>) => void; reject: (error: Error) => void }
>();

function getBridge(): NativeMediaBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { AndroidStorageBridge?: NativeMediaBridge }).AndroidStorageBridge;
}

function ensureResultHandler(): void {
  if (typeof window === "undefined") return;
  window.onNativeMediaResult ??= (requestId, response) => {
    const pending = pendingMediaRequests.get(requestId);
    if (!pending) return;
    pendingMediaRequests.delete(requestId);
    try {
      const parsed = JSON.parse(response) as Record<string, unknown>;
      if (typeof parsed.error === "string" && parsed.error.length > 0) {
        pending.reject(new Error(parsed.error));
      } else {
        pending.resolve(parsed);
      }
    } catch {
      pending.reject(new Error("Invalid response from native media processor."));
    }
  };
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

async function streamBlobToTempSave(
  blob: Blob,
  extension: string,
  onProgress?: (fraction: number) => void,
): Promise<string> {
  const bridge = getBridge();
  if (!bridge?.beginTempSave || !bridge?.appendTempSaveChunk) {
    throw new Error("Android storage bridge is not available.");
  }

  const saveId = bridge.beginTempSave(extension);
  if (!saveId) {
    throw new Error("Could not allocate temporary file on device.");
  }

  const chunkSize = 1024 * 1024;
  const totalSize = Math.max(1, blob.size);
  try {
    for (let offset = 0; offset < blob.size; offset += chunkSize) {
      const end = Math.min(offset + chunkSize, blob.size);
      const buffer = await blob.slice(offset, end).arrayBuffer();
      const base64Chunk = uint8ArrayToBase64(new Uint8Array(buffer));
      if (!bridge.appendTempSaveChunk(saveId, base64Chunk)) {
        throw new Error("Failed while sending media chunk to native processor.");
      }
      onProgress?.(end / totalSize);
    }
    return saveId;
  } catch (err) {
    bridge.abortTempSave?.(saveId);
    throw err;
  }
}

export function hasNativeGifConverter(): boolean {
  const bridge = getBridge();
  return Boolean(
    bridge?.beginTempSave &&
      bridge?.appendTempSaveChunk &&
      bridge?.convertTempVideoToGif,
  );
}

export function hasNativeVideoCompressor(): boolean {
  const bridge = getBridge();
  return Boolean(
    bridge?.beginTempSave &&
      bridge?.appendTempSaveChunk &&
      bridge?.compressTempVideo &&
      bridge?.saveCompressedVideo,
  );
}

export async function convertVideoBlobToGifNative(
  blob: Blob,
  filename: string,
  folderName: string,
  maxSeconds = 15,
  onProgress?: (progress: DownloadProgressState) => void,
  startPercent = 55,
): Promise<{ filename: string }> {
  const bridge = getBridge();
  if (!hasNativeGifConverter() || !bridge?.convertTempVideoToGif) {
    throw new Error("On-device GIF conversion is not available on this device.");
  }
  ensureResultHandler();

  const uploadEnd = Math.min(startPercent + 10, 70);
  onProgress?.({ percent: clampPercent(startPercent), status: "Preparing video for GIF conversion…" });

  const saveId = await streamBlobToTempSave(blob, "mp4", (fraction) => {
    const pct = startPercent + Math.round(fraction * (uploadEnd - startPercent));
    onProgress?.({ percent: clampPercent(pct), status: "Preparing video for GIF conversion…" });
  });

  const requestId = `gif-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const unsubscribe = registerNativeDownloadProgressListener(requestId, (nativeProgress) => {
    const mapped = uploadEnd + Math.round((clampPercent(nativeProgress.percent) / 100) * (100 - uploadEnd));
    onProgress?.({
      ...nativeProgress,
      percent: clampPercent(mapped),
    });
  });

  try {
    const result = await new Promise<Record<string, unknown>>((resolve, reject) => {
      pendingMediaRequests.set(requestId, { resolve, reject });
      bridge.convertTempVideoToGif!(saveId, filename, folderName, maxSeconds, requestId);
    });
    onProgress?.({ percent: 100, status: "GIF saved to device folder" });
    return {
      filename: typeof result.filename === "string" && result.filename ? result.filename : filename,
    };
  } finally {
    unsubscribe();
    pendingMediaRequests.delete(requestId);
  }
}

export interface NativeCompressedVideo {
  compressedId: string;
  size: number;
  filePath: string;
  previewUrl: string;
}

export async function compressVideoNative(
  file: File,
  options: { crf: number; maxHeight: number },
  onProgress?: (percent: number, status?: string) => void,
): Promise<NativeCompressedVideo> {
  const bridge = getBridge();
  if (!hasNativeVideoCompressor() || !bridge?.compressTempVideo) {
    throw new Error("On-device FFmpeg video compression is unavailable.");
  }
  ensureResultHandler();

  const rawExt = file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "mp4";
  onProgress?.(2, "Loading video into native H.264 encoder…");

  const saveId = await streamBlobToTempSave(file, rawExt, (fraction) => {
    onProgress?.(2 + Math.round(fraction * 16), "Preparing video for H.264 compression…");
  });

  const requestId = `compress-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const unsubscribe = registerNativeDownloadProgressListener(requestId, (nativeProgress) => {
    const mapped = 18 + Math.round((clampPercent(nativeProgress.percent) / 100) * 81);
    onProgress?.(Math.min(99, mapped), nativeProgress.status || "Compressing to H.264 MP4…");
  });

  try {
    const result = await new Promise<Record<string, unknown>>((resolve, reject) => {
      pendingMediaRequests.set(requestId, { resolve, reject });
      bridge.compressTempVideo!(saveId, options.crf, options.maxHeight, requestId);
    });

    const compressedId = typeof result.compressedId === "string" ? result.compressedId : "";
    const filePath = typeof result.filePath === "string" ? result.filePath : "";
    const size = typeof result.size === "number" ? result.size : 0;
    if (!compressedId || !filePath || size <= 0) {
      throw new Error("The native video compressor returned an invalid output.");
    }

    onProgress?.(100, "Compressed to compatible H.264 MP4");
    return {
      compressedId,
      size,
      filePath,
      previewUrl: Capacitor.convertFileSrc(filePath),
    };
  } finally {
    unsubscribe();
    pendingMediaRequests.delete(requestId);
  }
}

export async function saveCompressedVideoNative(
  compressedId: string,
  filename: string,
  folderName: string,
  onProgress?: (progress: DownloadProgressState) => void,
): Promise<{ filename: string }> {
  const bridge = getBridge();
  if (!bridge?.saveCompressedVideo) {
    throw new Error("Native compressed video export is unavailable.");
  }
  ensureResultHandler();
  onProgress?.({ percent: 25, status: "Saving MP4 to device Gallery / Movies…" });

  const requestId = `save-comp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const result = await new Promise<Record<string, unknown>>((resolve, reject) => {
    pendingMediaRequests.set(requestId, { resolve, reject });
    bridge.saveCompressedVideo!(compressedId, filename, folderName, requestId);
  });

  onProgress?.({ percent: 100, status: "Saved compatible MP4 to device" });
  return {
    filename: typeof result.filename === "string" && result.filename ? result.filename : filename,
  };
}

export function shareCompressedVideoNative(compressedId: string, filename: string): boolean {
  const bridge = getBridge();
  if (!bridge?.shareCompressedVideo) return false;
  try {
    return Boolean(bridge.shareCompressedVideo(compressedId, filename));
  } catch {
    return false;
  }
}

export function discardCompressedVideoNative(compressedId: string | null): void {
  if (!compressedId) return;
  try {
    getBridge()?.discardCompressedVideo?.(compressedId);
  } catch {
    /* ignore */
  }
}

export interface NativeConvertedMedia {
  convertedId: string;
  size: number;
  filePath: string;
  previewUrl: string;
  mimeType: string;
  extension: string;
}

export function hasNativeMediaConverter(): boolean {
  const bridge = getBridge();
  return Boolean(
    bridge?.beginTempSave &&
      bridge?.appendTempSaveChunk &&
      bridge?.convertTempMedia &&
      bridge?.saveConvertedMedia,
  );
}

export async function convertMediaNative(
  blob: Blob,
  inputExtension: string,
  options: {
    sourceKind: string;
    targetFormat: string;
    mp3BitrateKbps: number;
    imageQuality: number;
    webpLossless: boolean;
  },
  onProgress?: (percent: number, status?: string) => void,
): Promise<NativeConvertedMedia> {
  const bridge = getBridge();
  if (!hasNativeMediaConverter() || !bridge?.convertTempMedia) {
    throw new Error("On-device FFmpeg media converter is unavailable.");
  }
  ensureResultHandler();

  const cleanExt = inputExtension.replace(/[^a-zA-Z0-9]/g, "") || "bin";
  onProgress?.(2, "Preparing file for native conversion…");

  const saveId = await streamBlobToTempSave(blob, cleanExt, (fraction) => {
    onProgress?.(2 + Math.round(fraction * 14), "Transferring file to on-device converter…");
  });

  const requestId = `convert-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const unsubscribe = registerNativeDownloadProgressListener(requestId, (nativeProgress) => {
    const mapped = 16 + Math.round((clampPercent(nativeProgress.percent) / 100) * 83);
    onProgress?.(Math.min(99, mapped), nativeProgress.status || "Converting media…");
  });

  try {
    const result = await new Promise<Record<string, unknown>>((resolve, reject) => {
      pendingMediaRequests.set(requestId, { resolve, reject });
      bridge.convertTempMedia!(
        saveId,
        options.sourceKind,
        options.targetFormat,
        options.mp3BitrateKbps,
        options.imageQuality,
        options.webpLossless,
        requestId,
      );
    });

    const convertedId = typeof result.convertedId === "string" ? result.convertedId : "";
    const filePath = typeof result.filePath === "string" ? result.filePath : "";
    const size = typeof result.size === "number" ? result.size : 0;
    const mimeType = typeof result.mimeType === "string" ? result.mimeType : "application/octet-stream";
    const extension = typeof result.extension === "string" ? result.extension : "bin";
    if (!convertedId || !filePath || size <= 0) {
      throw new Error("The native converter returned an invalid output.");
    }

    onProgress?.(100, `Converted to ${extension.toUpperCase()}`);
    return {
      convertedId,
      size,
      filePath,
      previewUrl: Capacitor.convertFileSrc(filePath),
      mimeType,
      extension,
    };
  } finally {
    unsubscribe();
    pendingMediaRequests.delete(requestId);
  }
}

export async function saveConvertedMediaNative(
  convertedId: string,
  filename: string,
  folderName: string,
  onProgress?: (progress: DownloadProgressState) => void,
): Promise<{ filename: string }> {
  const bridge = getBridge();
  if (!bridge?.saveConvertedMedia) {
    throw new Error("Native converted file export is unavailable.");
  }
  ensureResultHandler();
  onProgress?.({ percent: 30, status: `Saving ${filename} to ${folderName}…` });

  const requestId = `save-conv-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const result = await new Promise<Record<string, unknown>>((resolve, reject) => {
    pendingMediaRequests.set(requestId, { resolve, reject });
    bridge.saveConvertedMedia!(convertedId, filename, folderName, requestId);
  });

  onProgress?.({ percent: 100, status: "Saved converted file to device" });
  return {
    filename: typeof result.filename === "string" && result.filename ? result.filename : filename,
  };
}

export function shareConvertedMediaNative(convertedId: string, filename: string): boolean {
  const bridge = getBridge();
  if (!bridge?.shareConvertedMedia) return false;
  try {
    return Boolean(bridge.shareConvertedMedia(convertedId, filename));
  } catch {
    return false;
  }
}

export function discardConvertedMediaNative(convertedId: string | null): void {
  if (!convertedId) return;
  try {
    getBridge()?.discardConvertedMedia?.(convertedId);
  } catch {
    /* ignore */
  }
}

export function hasNativeMediaCropper(): boolean {
  const bridge = getBridge();
  return Boolean(
    bridge?.beginTempSave &&
      bridge?.appendTempSaveChunk &&
      bridge?.cropTempMedia &&
      bridge?.saveConvertedMedia,
  );
}

export async function cropMediaNative(
  blob: Blob,
  inputExtension: string,
  options: {
    sourceKind: string;
    cropX: number;
    cropY: number;
    cropW: number;
    cropH: number;
    durationSeconds: number;
  },
  onProgress?: (percent: number, status?: string) => void,
): Promise<NativeConvertedMedia> {
  const bridge = getBridge();
  if (!hasNativeMediaCropper() || !bridge?.cropTempMedia) {
    throw new Error("On-device FFmpeg media cropper is unavailable.");
  }
  ensureResultHandler();

  const cleanExt = inputExtension.replace(/[^a-zA-Z0-9]/g, "") || "mp4";
  onProgress?.(2, "Preparing media for cropping…");

  const saveId = await streamBlobToTempSave(blob, cleanExt, (fraction) => {
    onProgress?.(2 + Math.round(fraction * 14), "Loading media into on-device cropper…");
  });

  const requestId = `crop-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const unsubscribe = registerNativeDownloadProgressListener(requestId, (nativeProgress) => {
    const mapped = 16 + Math.round((clampPercent(nativeProgress.percent) / 100) * 83);
    onProgress?.(Math.min(99, mapped), nativeProgress.status || "Cropping media…");
  });

  try {
    const result = await new Promise<Record<string, unknown>>((resolve, reject) => {
      pendingMediaRequests.set(requestId, { resolve, reject });
      bridge.cropTempMedia!(
        saveId,
        options.sourceKind,
        options.cropX,
        options.cropY,
        options.cropW,
        options.cropH,
        options.durationSeconds,
        requestId,
      );
    });

    const convertedId = typeof result.convertedId === "string" ? result.convertedId : "";
    const filePath = typeof result.filePath === "string" ? result.filePath : "";
    const size = typeof result.size === "number" ? result.size : 0;
    const mimeType =
      typeof result.mimeType === "string" ? result.mimeType : "application/octet-stream";
    const extension = typeof result.extension === "string" ? result.extension : "mp4";
    if (!convertedId || !filePath || size <= 0) {
      throw new Error("The native media cropper returned an invalid output.");
    }

    onProgress?.(100, `Cropped ${extension.toUpperCase()}`);
    return {
      convertedId,
      size,
      filePath,
      previewUrl: Capacitor.convertFileSrc(filePath),
      mimeType,
      extension,
    };
  } finally {
    unsubscribe();
    pendingMediaRequests.delete(requestId);
  }
}

export function hasNativeVideoReverser(): boolean {
  const bridge = getBridge();
  return Boolean(
    bridge?.beginTempSave &&
      bridge?.appendTempSaveChunk &&
      bridge?.reverseTempVideo &&
      bridge?.saveConvertedMedia,
  );
}

export async function reverseVideoNative(
  blob: Blob,
  inputExtension: string,
  options: {
    audioMode: "reverse" | "mute" | "keep";
    speedMultiplier: number;
    boomerang: boolean;
    durationSeconds: number;
  },
  onProgress?: (percent: number, status?: string) => void,
): Promise<NativeConvertedMedia> {
  const bridge = getBridge();
  if (!hasNativeVideoReverser() || !bridge?.reverseTempVideo) {
    throw new Error("On-device FFmpeg video reverser is unavailable.");
  }
  ensureResultHandler();

  const cleanExt = inputExtension.replace(/[^a-zA-Z0-9]/g, "") || "mp4";
  onProgress?.(2, "Preparing video for reversing…");

  const saveId = await streamBlobToTempSave(blob, cleanExt, (fraction) => {
    onProgress?.(2 + Math.round(fraction * 14), "Loading video into on-device reverser…");
  });

  const requestId = `reverse-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const unsubscribe = registerNativeDownloadProgressListener(requestId, (nativeProgress) => {
    const mapped = 16 + Math.round((clampPercent(nativeProgress.percent) / 100) * 83);
    onProgress?.(
      Math.min(99, mapped),
      nativeProgress.status || (options.boomerang ? "Building boomerang…" : "Reversing video…"),
    );
  });

  try {
    const result = await new Promise<Record<string, unknown>>((resolve, reject) => {
      pendingMediaRequests.set(requestId, { resolve, reject });
      bridge.reverseTempVideo!(
        saveId,
        options.audioMode,
        options.speedMultiplier,
        options.boomerang,
        options.durationSeconds,
        requestId,
      );
    });

    const convertedId = typeof result.convertedId === "string" ? result.convertedId : "";
    const filePath = typeof result.filePath === "string" ? result.filePath : "";
    const size = typeof result.size === "number" ? result.size : 0;
    const mimeType = typeof result.mimeType === "string" ? result.mimeType : "video/mp4";
    const extension = typeof result.extension === "string" ? result.extension : "mp4";
    if (!convertedId || !filePath || size <= 0) {
      throw new Error("The native video reverser returned an invalid output.");
    }

    onProgress?.(100, options.boomerang ? "Boomerang complete" : "Reversed MP4 ready");
    return {
      convertedId,
      size,
      filePath,
      previewUrl: Capacitor.convertFileSrc(filePath),
      mimeType,
      extension,
    };
  } finally {
    unsubscribe();
    pendingMediaRequests.delete(requestId);
  }
}
