import { Router, type IRouter } from "express";
import {
  downloadSpotifyTrackAudio,
  fetchSpotifyInfo,
  isSpotifyUrl,
} from "../lib/spotify";
import { streamTempFile } from "../lib/youtube";
import { sanitizeDownloadFilename } from "../lib/url-safety";
import { logger } from "../lib/logger";

const router: IRouter = Router();

router.get("/spotify/info", async (req, res): Promise<void> => {
  const url = req.query.url;
  if (typeof url !== "string" || !isSpotifyUrl(url)) {
    res.status(400).json({ error: "A valid Spotify track, album, or playlist URL is required." });
    return;
  }

  try {
    const info = await fetchSpotifyInfo(url);
    if (!info) {
      res.status(400).json({
        error: "Could not load this Spotify link. Make sure the track, album, or playlist is public.",
      });
      return;
    }

    res.json(info);
  } catch (err) {
    logger.error({ err, url }, "spotify: info route error");
    res.status(500).json({
      error: "Could not fetch Spotify details right now. Please try again shortly.",
    });
  }
});

router.get("/spotify/download", async (req, res): Promise<void> => {
  const url = typeof req.query.url === "string" ? req.query.url : undefined;
  const title = typeof req.query.title === "string" ? req.query.title : "";
  const artist = typeof req.query.artist === "string" ? req.query.artist : "";
  const rawDuration = typeof req.query.duration === "string" ? Number.parseInt(req.query.duration, 10) : NaN;
  const durationSec =
    Number.isFinite(rawDuration) && rawDuration > 0 && rawDuration <= 3600
      ? rawDuration
      : undefined;

  if (url && !isSpotifyUrl(url)) {
    res.status(400).json({ error: "The provided Spotify URL is invalid." });
    return;
  }

  if (!title.trim() && !url) {
    res.status(400).json({ error: "A Spotify track URL or track title is required." });
    return;
  }

  try {
    const { tmpPath, resolvedTitle, mimeType, extension } = await downloadSpotifyTrackAudio({
      title,
      artist,
      spotifyUrl: url,
      durationSec,
    });
    const rawName = artist.trim() && title.trim()
      ? `${artist.trim()} - ${title.trim()}`
      : resolvedTitle;
    const { filename } = sanitizeDownloadFilename(rawName, "Spotify Track", extension || "mp3");

    res.setHeader("Content-Type", mimeType || "audio/mpeg");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, Content-Length, Content-Type");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    await streamTempFile(tmpPath, res);
  } catch (err) {
    logger.error({ err, title, artist, url }, "spotify: download route error");
    if (!res.headersSent) {
      res.status(500).json({
        error: "Could not download this Spotify track right now. Please try again.",
      });
    } else {
      res.destroy(err instanceof Error ? err : undefined);
    }
  }
});

export default router;
