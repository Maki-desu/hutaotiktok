import { Router, type IRouter } from "express";
import { Readable } from "stream";
import {
  downloadFacebookAudio,
  fetchFacebookVideoInfo,
  isAllowedFacebookMediaUrl,
  isFacebookUrl,
} from "../lib/facebook";
import { logger } from "../lib/logger";
import { streamTempFile } from "../lib/youtube";
import { sanitizeDownloadFilename } from "../lib/url-safety";
import { db, adminSettingsTable } from "@workspace/db";

const router: IRouter = Router();

let facebookEnabledCache: { value: boolean; expiresAt: number } | null = null;

async function isFacebookEnabled(): Promise<boolean> {
  const now = Date.now();
  if (facebookEnabledCache && facebookEnabledCache.expiresAt > now) {
    return facebookEnabledCache.value;
  }
  try {
    const [s] = await db
      .select({ facebookEnabled: adminSettingsTable.facebookEnabled })
      .from(adminSettingsTable)
      .limit(1);
    const enabled = s?.facebookEnabled !== false;
    facebookEnabledCache = { value: enabled, expiresAt: now + 30_000 };
    return enabled;
  } catch (err) {
    logger.warn({ err }, "facebook: could not read admin settings, defaulting to enabled");
    return true;
  }
}

router.get("/facebook/info", async (req, res): Promise<void> => {
  if (!(await isFacebookEnabled())) {
    res.status(403).json({ error: "Facebook downloads are currently disabled." });
    return;
  }

  const url = req.query.url;
  if (typeof url !== "string" || !isFacebookUrl(url)) {
    res.status(400).json({ error: "A valid Facebook video URL is required." });
    return;
  }

  const info = await fetchFacebookVideoInfo(url);
  if (!info) {
    res.status(400).json({
      error:
        "Could not extract this Facebook video. Facebook only allows downloading public videos, and some may require you to be logged in. Try a different public video link.",
    });
    return;
  }

  res.json(info);
});

router.get("/facebook/download", async (req, res): Promise<void> => {
  if (!(await isFacebookEnabled())) {
    res.status(403).json({ error: "Facebook downloads are currently disabled." });
    return;
  }

  const url = req.query.url;
  const audio = req.query.audio === "true";
  const quality = typeof req.query.quality === "string" ? req.query.quality : "hd";

  if (typeof url !== "string" || !isFacebookUrl(url)) {
    res.status(400).json({ error: "A valid Facebook video URL is required." });
    return;
  }

  if (audio) {
    try {
      const file = await downloadFacebookAudio(url);
      const { filename } = sanitizeDownloadFilename(
        typeof req.query.title === "string" ? req.query.title : "Facebook Audio",
        "Facebook Audio",
        file.extension,
      );
      res.setHeader("Content-Type", file.contentType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, Content-Length, Content-Type");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      );
      await streamTempFile(file.tmpPath, res);
      return;
    } catch (err) {
      logger.error({ err, url }, "facebook: audio download error");
      if (!res.headersSent) {
        res.status(500).json({ error: "Could not download Facebook audio right now. Please try again." });
      } else {
        res.destroy(err instanceof Error ? err : undefined);
      }
      return;
    }
  }

  // Handle Video MP4 Download
  const abortController = new AbortController();
  let nodeStream: Readable | null = null;
  const onClose = () => {
    if (!res.writableEnded) {
      abortController.abort();
      nodeStream?.destroy();
    }
  };
  res.on("close", onClose);

  try {
    const info = await fetchFacebookVideoInfo(url);
    if (!info) {
      res.status(400).json({ error: "Could not extract Facebook video for download." });
      return;
    }

    const videoStreamUrl = quality === "sd" ? (info.sdUrl || info.hdUrl) : (info.hdUrl || info.sdUrl);
    if (!videoStreamUrl || !isAllowedFacebookMediaUrl(videoStreamUrl)) {
      res.status(400).json({ error: "No valid video stream URL found for this Facebook video." });
      return;
    }

    const upstream = await fetch(videoStreamUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Referer: "https://www.facebook.com/",
      },
      signal: AbortSignal.any([abortController.signal, AbortSignal.timeout(90_000)]),
    });

    if (!upstream.ok || !upstream.body) {
      await upstream.body?.cancel().catch(() => {});
      res.status(502).json({ error: "Upstream Facebook media stream is unavailable." });
      return;
    }

    if (abortController.signal.aborted) {
      await upstream.body.cancel().catch(() => {});
      return;
    }

    const { filename } = sanitizeDownloadFilename(info.title || "facebook_video", "facebook_video", "mp4");
    res.setHeader("Content-Type", "video/mp4");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, Content-Length, Content-Type");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    const contentLength = upstream.headers.get("content-length");
    if (contentLength) res.setHeader("Content-Length", contentLength);
    res.flushHeaders?.();

    nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
    nodeStream.on("error", (err: Error) => {
      if (abortController.signal.aborted) return;
      logger.error({ err }, "facebook: stream error");
      if (res.headersSent) res.destroy(err);
      else res.status(502).json({ error: "Facebook video stream interrupted." });
    });
    nodeStream.pipe(res);
  } catch (err) {
    if (abortController.signal.aborted) return;
    logger.error({ err, url }, "facebook: video download error");
    if (!res.headersSent) {
      const status = err instanceof Error && err.name === "TimeoutError" ? 504 : 500;
      res.status(status).json({ error: status === 504 ? "Facebook video download timed out." : "Download failed" });
    } else {
      res.destroy(err instanceof Error ? err : undefined);
    }
  } finally {
    if (!nodeStream) {
      res.off("close", onClose);
    } else {
      res.once("finish", () => res.off("close", onClose));
    }
  }
});

export default router;
