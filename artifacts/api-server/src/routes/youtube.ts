import { Router, type IRouter } from "express";
import {
  fetchYouTubeInfo,
  fetchYouTubePlaylist,
  isAllowedYouTubeFormatStr,
  isYouTubePlaylistUrl,
  isYouTubeUrl,
  downloadYouTubeAudio,
  downloadYouTubeMuxed,
  streamTempFile,
  YouTubeBotCheckError,
} from "../lib/youtube";
import fs from "node:fs";
import { logger } from "../lib/logger";
import { db, adminSettingsTable } from "@workspace/db";
import {
  fetchYouTubeSubtitles,
  parseTrimRange,
  trimMediaFileWithFfmpeg,
} from "../lib/media-trim";

const router: IRouter = Router();

let youtubeEnabledCache: { value: boolean; expiresAt: number } | null = null;

async function isYouTubeEnabled(): Promise<boolean> {
  const now = Date.now();
  if (youtubeEnabledCache && youtubeEnabledCache.expiresAt > now) {
    return youtubeEnabledCache.value;
  }
  const [s] = await db
    .select({ youtubeEnabled: adminSettingsTable.youtubeEnabled })
    .from(adminSettingsTable)
    .limit(1);
  const enabled = s?.youtubeEnabled !== false;
  youtubeEnabledCache = { value: enabled, expiresAt: now + 30_000 };
  return enabled;
}

router.get("/youtube/info", async (req, res): Promise<void> => {
  let enabled: boolean;
  try {
    enabled = await isYouTubeEnabled();
  } catch (err) {
    logger.error({ err }, "youtube: feature setting lookup failed");
    res.status(503).json({ error: "YouTube downloads are temporarily unavailable. Please try again later." });
    return;
  }
  if (!enabled) {
    res.status(403).json({ error: "YouTube downloads are currently disabled." });
    return;
  }

  const url = req.query.url as string | undefined;
  if (!url || !isYouTubeUrl(url)) {
    res.status(400).json({ error: "A valid YouTube video URL is required." });
    return;
  }

  const info = await fetchYouTubeInfo(url);
  if (!info) {
    res.status(400).json({
      error: "Could not fetch video info. The video may be unavailable, age-restricted, or private.",
    });
    return;
  }

  res.json(info);
});

router.get("/youtube/playlist", async (req, res): Promise<void> => {
  let enabled: boolean;
  try {
    enabled = await isYouTubeEnabled();
  } catch (err) {
    logger.error({ err }, "youtube: feature setting lookup failed");
    res.status(503).json({ error: "YouTube downloads are temporarily unavailable. Please try again later." });
    return;
  }
  if (!enabled) {
    res.status(403).json({ error: "YouTube downloads are currently disabled." });
    return;
  }

  const url = req.query.url as string | undefined;
  if (!url || !isYouTubePlaylistUrl(url)) {
    res.status(400).json({ error: "A valid YouTube playlist URL is required." });
    return;
  }

  const playlist = await fetchYouTubePlaylist(url);
  if (!playlist || playlist.tracks.length === 0) {
    res.status(400).json({
      error: "Could not load this YouTube playlist. Make sure it is public or unlisted and contains playable videos.",
    });
    return;
  }

  res.json(playlist);
});

router.get("/youtube/download", async (req, res): Promise<void> => {
  let enabled: boolean;
  try {
    enabled = await isYouTubeEnabled();
  } catch (err) {
    logger.error({ err }, "youtube: feature setting lookup failed");
    res.status(503).json({ error: "YouTube downloads are temporarily unavailable. Please try again later." });
    return;
  }
  if (!enabled) {
    res.status(403).json({ error: "YouTube downloads are currently disabled." });
    return;
  }

  const url = req.query.url as string | undefined;
  const formatStr =
    (req.query.formatStr as string | undefined) ??
    (req.query.format as string | undefined) ??
    (req.query.itag as string | undefined);
  const audio = req.query.audio === "true";
  const titleParam = (req.query.title as string | undefined) ?? "YouTube Video";
  const safeTitle = titleParam.replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").trim().substring(0, 80) || "YouTube Video";
  const artistParam = typeof req.query.artist === "string" ? req.query.artist.trim().substring(0, 80) : "";
  const rawDuration = typeof req.query.duration === "string" ? Number.parseInt(req.query.duration, 10) : NaN;
  const durationSec =
    Number.isFinite(rawDuration) && rawDuration > 0 && rawDuration <= 3600
      ? rawDuration
      : undefined;
  const qualityParam = (req.query.quality as string | undefined) ?? "";
  const quality = qualityParam.replace(/[^a-zA-Z0-9._ -]/g, "").trim().substring(0, 24);

  if (!url || !isYouTubeUrl(url)) {
    res.status(400).json({ error: "A valid YouTube video URL is required." });
    return;
  }

  if (!audio && (!formatStr || !isAllowedYouTubeFormatStr(formatStr))) {
    res.status(400).json({ error: "A valid YouTube video format is required." });
    return;
  }

  const trimRange = parseTrimRange(req.query.startSec, req.query.endSec);

  // ── Audio: Cobalt / yt-dlp / SoundCloud fallback → MP3/M4A ────────────────
  if (audio) {
    try {
      const { tmpPath, mimeType, extension } = await downloadYouTubeAudio(url, {
        title: safeTitle,
        artist: artistParam || undefined,
        durationSec,
      });
      const outExt = extension || "mp3";
      let finalPath = tmpPath;
      if (trimRange) {
        finalPath = await trimMediaFileWithFfmpeg(tmpPath, trimRange, {
          audioOnly: true,
          extension: outExt,
        });
        await fs.promises.unlink(tmpPath).catch(() => {});
      }
      res.setHeader("Content-Type", mimeType || "audio/mpeg");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(`${safeTitle}.${outExt}`)}`
      );
      await streamTempFile(finalPath, res);
    } catch (err) {
      logger.error({ err, url }, "youtube: audio route error");
      if (!res.headersSent) {
        if (err instanceof YouTubeBotCheckError) {
          res.status(503).json({
            error: err.message,
            requiresServerSession: true,
            audioFallbackAvailable: false,
            openYouTubeUrl: err.openYouTubeUrl,
          });
        } else {
          res.status(500).json({ error: "YouTube audio conversion failed. Please try again later." });
        }
      } else {
        res.destroy(err instanceof Error ? err : undefined);
      }
    }
    return;
  }

  // ── Video ──────────────────────────────────────────────────────────────────
  if (!formatStr) {
    res.status(400).json({ error: "formatStr is required for video downloads" });
    return;
  }

  const filename = `${safeTitle}${quality ? ` - ${quality}` : ""}.mp4`;
  try {
    const tmpPath = await downloadYouTubeMuxed(url, formatStr);
    let finalPath = tmpPath;
    if (trimRange) {
      finalPath = await trimMediaFileWithFfmpeg(tmpPath, trimRange, {
        audioOnly: false,
        extension: "mp4",
      });
      await fs.promises.unlink(tmpPath).catch(() => {});
    }
    res.setHeader("Content-Type", "video/mp4");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`
    );
    await streamTempFile(finalPath, res);
  } catch (err) {
    logger.error({ err, url, formatStr }, "youtube: video download error");
    if (!res.headersSent) {
      if (err instanceof YouTubeBotCheckError) {
        res.status(503).json({
          error: err.message,
          requiresServerSession: true,
          audioFallbackAvailable: true,
          openYouTubeUrl: err.openYouTubeUrl,
        });
      } else {
        res.status(500).json({ error: "YouTube download failed. Please try a different quality." });
      }
    } else {
      res.destroy(err instanceof Error ? err : undefined);
    }
  }
});

router.get("/youtube/subtitles", async (req, res): Promise<void> => {
  const url = typeof req.query.url === "string" ? req.query.url.trim() : "";
  const format = req.query.format === "vtt" ? "vtt" : "srt";
  const lang = typeof req.query.lang === "string" ? req.query.lang.trim() : "en";
  const titleParam = typeof req.query.title === "string" ? req.query.title : "YouTube Subtitles";
  const safeTitle =
    titleParam.replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").trim().substring(0, 80) || "YouTube Subtitles";

  if (!url || !isYouTubeUrl(url)) {
    res.status(400).json({ error: "A valid YouTube video URL is required." });
    return;
  }

  let videoId = "";
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes("youtu.be")) {
      videoId = parsed.pathname.replace(/^\/+/, "").split("/")[0] || "";
    } else if (parsed.pathname.startsWith("/shorts/")) {
      videoId = parsed.pathname.split("/")[2] || "";
    } else {
      videoId = parsed.searchParams.get("v") || "";
    }
  } catch {
    videoId = "";
  }

  if (!videoId) {
    res.status(400).json({ error: "Could not identify YouTube video ID." });
    return;
  }

  try {
    const sub = await fetchYouTubeSubtitles(videoId, format, lang);
    if (!sub) {
      res.status(404).json({ error: "No captions or subtitles are available for this video." });
      return;
    }
    res.setHeader("Content-Type", format === "vtt" ? "text/vtt; charset=utf-8" : "application/x-subrip; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(`${safeTitle} (${sub.language}).${sub.format}`)}`,
    );
    res.send(sub.content);
  } catch (err) {
    logger.warn({ err, videoId }, "youtube: subtitle fetch failed");
    res.status(502).json({ error: "Could not fetch subtitles right now." });
  }
});

export default router;
