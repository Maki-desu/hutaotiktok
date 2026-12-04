import fs from "node:fs";
import path from "node:path";

export const MAX_SUGGESTION_IMAGES = 3;
export const MAX_SUGGESTION_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const SUGGESTION_UPLOAD_URL_PREFIX = "/api/uploads/suggestions/";

export type VerifiedImageFormat = {
  ext: ".png" | ".jpg" | ".webp" | ".gif";
  mime: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
};

/**
 * Verifies real image format from file magic bytes.
 * Explicitly excludes SVG and any non-raster payloads to prevent stored XSS.
 */
export function detectImageFormatFromBytes(buf: Buffer): VerifiedImageFormat | null {
  if (buf.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: ".png", mime: "image/png" };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: ".jpg", mime: "image/jpeg" };
  }

  // GIF: GIF87a or GIF89a
  const gifSig = buf.subarray(0, 6).toString("ascii");
  if (gifSig === "GIF87a" || gifSig === "GIF89a") {
    return { ext: ".gif", mime: "image/gif" };
  }

  // WebP: RIFF....WEBP
  const riff = buf.subarray(0, 4).toString("ascii");
  const webp = buf.subarray(8, 12).toString("ascii");
  if (riff === "RIFF" && webp === "WEBP") {
    return { ext: ".webp", mime: "image/webp" };
  }

  return null;
}

export async function inspectUploadedImageFormat(filePath: string): Promise<VerifiedImageFormat | null> {
  const handle = await fs.promises.open(filePath, "r");
  try {
    const header = Buffer.alloc(16);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    return detectImageFormatFromBytes(header.subarray(0, bytesRead));
  } finally {
    await handle.close();
  }
}

export function isSafeSuggestionImageUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!value.startsWith(SUGGESTION_UPLOAD_URL_PREFIX)) return false;
  const filename = value.slice(SUGGESTION_UPLOAD_URL_PREFIX.length);
  return /^[a-f0-9]{16,64}\.(png|jpg|webp|gif)$/i.test(filename);
}

export function parseStoredImageUrls(raw: string | null | undefined): string[] {
  if (!raw || typeof raw !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isSafeSuggestionImageUrl).slice(0, MAX_SUGGESTION_IMAGES);
  } catch {
    return [];
  }
}

export function serializeImageUrls(urls: string[]): string | null {
  const safe = urls.filter(isSafeSuggestionImageUrl).slice(0, MAX_SUGGESTION_IMAGES);
  return safe.length > 0 ? JSON.stringify(safe) : null;
}

export function resolveConfinedSuggestionFile(baseDir: string, imageUrl: string): string | null {
  if (!isSafeSuggestionImageUrl(imageUrl)) return null;
  const filename = imageUrl.slice(SUGGESTION_UPLOAD_URL_PREFIX.length);
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, filename);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}
