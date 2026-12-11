import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface TrimRange {
  startSec: number;
  endSec: number | null;
}

const MAX_TRIM_SECONDS = 6 * 3600;

/**
 * Strictly parses optional start/end trim timestamps from query params.
 * Returns null if no valid trim was requested.
 */
export function parseTrimRange(
  rawStart: unknown,
  rawEnd: unknown,
): TrimRange | null {
  const startNum =
    typeof rawStart === "string" && rawStart.trim() !== ""
      ? Number(rawStart)
      : typeof rawStart === "number"
        ? rawStart
        : NaN;
  const endNum =
    typeof rawEnd === "string" && rawEnd.trim() !== ""
      ? Number(rawEnd)
      : typeof rawEnd === "number"
        ? rawEnd
        : NaN;

  const hasStart = Number.isFinite(startNum) && startNum >= 0 && startNum <= MAX_TRIM_SECONDS;
  const hasEnd = Number.isFinite(endNum) && endNum > 0 && endNum <= MAX_TRIM_SECONDS;

  if (!hasStart && !hasEnd) return null;

  const startSec = hasStart ? Math.round(startNum * 100) / 100 : 0;
  const endSec = hasEnd ? Math.round(endNum * 100) / 100 : null;

  if (endSec !== null && endSec <= startSec) {
    return null;
  }
  if (startSec === 0 && endSec === null) {
    return null;
  }
  return { startSec, endSec };
}

/**
 * Trims a local media file using ffmpeg (array args only — zero shell interpolation).
 * Returns the path to a newly created temp file; caller must unlink it after streaming.
 */
export async function trimMediaFileWithFfmpeg(
  inputPath: string,
  range: TrimRange,
  options: { audioOnly?: boolean; extension?: string } = {},
): Promise<string> {
  const ext = (options.extension || (options.audioOnly ? "mp3" : "mp4")).replace(/[^a-z0-9]/gi, "") || "mp4";
  const outPath = path.join(
    os.tmpdir(),
    `hutaotik-trim-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${ext}`,
  );

  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"];
  if (range.startSec > 0) {
    args.push("-ss", String(range.startSec));
  }
  args.push("-i", inputPath);
  if (range.endSec !== null) {
    const duration = Math.max(0.25, range.endSec - range.startSec);
    args.push("-t", duration.toFixed(2));
  }

  if (options.audioOnly) {
    args.push("-vn", "-c:a", ext === "mp3" ? "libmp3lame" : "aac", "-b:a", "192k", outPath);
  } else {
    // Fast accurate re-encode for frame-accurate web/mobile playback
    args.push(
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "23",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      outPath,
    );
  }

  try {
    await execFileAsync("ffmpeg", args, { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 });
    return outPath;
  } catch (err) {
    await fs.promises.unlink(outPath).catch(() => {});
    throw err;
  }
}

/**
 * Extracts YouTube captions (SRT or VTT) directly from a YouTube video's player response
 * captionTracks without shelling out. Only accepts validated YouTube video IDs.
 */
export async function fetchYouTubeSubtitles(
  videoId: string,
  format: "srt" | "vtt" = "srt",
  lang = "en",
): Promise<{ content: string; language: string; format: "srt" | "vtt" } | null> {
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return null;
  const safeLang = lang.replace(/[^A-Za-z0-9-]/g, "").slice(0, 12) || "en";

  const watchRes = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Accept-Language": "en-US,en;q=0.9",
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!watchRes.ok) return null;
  const html = await watchRes.text();

  const match = html.match(/"captionTracks":(\[[\s\S]*?\])/);
  if (!match) return null;

  let tracks: Array<{ baseUrl?: string; languageCode?: string; name?: { simpleText?: string } }> = [];
  try {
    tracks = JSON.parse(match[1]);
  } catch {
    return null;
  }
  if (!Array.isArray(tracks) || tracks.length === 0) return null;

  const chosen =
    tracks.find((t) => t.languageCode?.toLowerCase() === safeLang.toLowerCase()) ??
    tracks.find((t) => t.languageCode?.toLowerCase().startsWith(safeLang.toLowerCase().split("-")[0])) ??
    tracks.find((t) => t.languageCode?.toLowerCase().startsWith("en")) ??
    tracks[0];

  if (!chosen?.baseUrl) return null;

  let trackUrl: URL;
  try {
    trackUrl = new URL(chosen.baseUrl);
  } catch {
    return null;
  }
  if (
    trackUrl.protocol !== "https:" ||
    !(trackUrl.hostname === "www.youtube.com" || trackUrl.hostname.endsWith(".youtube.com"))
  ) {
    return null;
  }
  trackUrl.searchParams.set("fmt", "vtt");

  const capRes = await fetch(trackUrl.toString(), {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!capRes.ok) return null;
  const rawVtt = await capRes.text();
  if (!rawVtt.trim()) return null;

  const content = format === "vtt" ? rawVtt : convertVttToSrt(rawVtt);
  return {
    content,
    language: chosen.languageCode || safeLang,
    format,
  };
}

export function convertVttToSrt(vtt: string): string {
  const normalized = vtt.replace(/\r\n?/g, "\n").replace(/^WEBVTT[^\n]*\n(?:[^\n]*\n)*?\n/i, "");
  const blocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  const out: string[] = [];
  let cueIndex = 1;
  for (const block of blocks) {
    const lines = block.split("\n");
    const timingIdx = lines.findIndex((l) => l.includes("-->"));
    if (timingIdx === -1) continue;
    const timing = lines[timingIdx]
      .replace(/(\d{2}:\d{2}:\d{2})\.(\d{3})/g, "$1,$2")
      .replace(/(^|\s)(\d{2}:\d{2})\.(\d{3})/g, "$100:$2,$3")
      .replace(/\s+align:.*$/i, "")
      .trim();
    const text = lines
      .slice(timingIdx + 1)
      .join("\n")
      .replace(/<[^>]+>/g, "")
      .trim();
    if (!text) continue;
    out.push(`${cueIndex++}\n${timing}\n${text}`);
  }
  return out.join("\n\n") + (out.length ? "\n" : "");
}
