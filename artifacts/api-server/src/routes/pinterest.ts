import { Router, type IRouter } from "express";
import {
  downloadPinterestGif,
  downloadPinterestVideo,
  fetchPinterestInfo,
  isPinterestUrl,
  openDirectSocialMediaStream,
} from "../lib/pinterest";
import { logger } from "../lib/logger";
import { streamTempFile } from "../lib/youtube";
import { streamUpstreamToResponse } from "../lib/stream-helpers";

const router: IRouter = Router();

router.get("/pinterest/info", async (req, res): Promise<void> => {
  const url = req.query.url;
  if (typeof url !== "string" || !isPinterestUrl(url)) {
    res.status(400).json({ error: "A valid Pinterest Pin or pin.it URL is required." });
    return;
  }

  const info = await fetchPinterestInfo(url);
  if (!info) {
    res.status(400).json({
      error: "Could not fetch this Pinterest Pin. It may be private, unavailable, or unsupported.",
    });
    return;
  }

  res.json(info);
});

router.get("/pinterest/download", async (req, res): Promise<void> => {
  const url = req.query.url;
  if (typeof url !== "string" || !isPinterestUrl(url)) {
    res.status(400).json({ error: "A valid Pinterest Pin or pin.it URL is required." });
    return;
  }

  const requestedTitle = typeof req.query.title === "string" ? req.query.title : "Pinterest Video";
  const safeTitle = requestedTitle
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .trim()
    .substring(0, 80) || "Pinterest Video";

  try {
    const abortController = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) abortController.abort();
    });
    const directStream = await openDirectSocialMediaStream(url, "pinterest", abortController);
    if (directStream) {
      await streamUpstreamToResponse(directStream.response, res, {
        contentType: directStream.contentType,
        filename: `${safeTitle}.${directStream.extension}`,
        abortController,
        logTag: "pinterest",
      });
      return;
    }

    const file = await downloadPinterestVideo(url);
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, Content-Length, Content-Type");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(`${safeTitle}.${file.extension}`)}`,
    );
    await streamTempFile(file.tmpPath, res);
  } catch (err) {
    logger.error({ err, url }, "pinterest: download route error");
    if (!res.headersSent) {
      res.status(500).json({ error: "The Pinterest download failed. Please try again later." });
    } else {
      res.destroy(err instanceof Error ? err : undefined);
    }
  }
});

router.get("/pinterest/gif", async (req, res): Promise<void> => {
  const url = req.query.url;
  if (typeof url !== "string" || !isPinterestUrl(url)) {
    res.status(400).json({ error: "A valid Pinterest Pin or pin.it URL is required." });
    return;
  }

  const requestedTitle = typeof req.query.title === "string" ? req.query.title : "Pinterest GIF";
  const safeTitle = requestedTitle
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .trim()
    .substring(0, 80) || "Pinterest GIF";

  const parsedMaxSeconds =
    typeof req.query.maxSeconds === "string" ? Number(req.query.maxSeconds) : undefined;
  const maxSeconds =
    typeof parsedMaxSeconds === "number" && Number.isFinite(parsedMaxSeconds)
      ? parsedMaxSeconds
      : 15;

  try {
    const gifPath = await downloadPinterestGif(url, maxSeconds);
    res.setHeader("Content-Type", "image/gif");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, Content-Length, Content-Type");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(`${safeTitle}.gif`)}`,
    );
    await streamTempFile(gifPath, res);
  } catch (err) {
    logger.error({ err, url }, "pinterest: gif route error");
    if (!res.headersSent) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Could not convert this Pinterest MP4 video to GIF.";
      const status = message.includes("not an MP4 video") ? 400 : 500;
      res.status(status).json({ error: message });
    } else {
      res.destroy(err instanceof Error ? err : undefined);
    }
  }
});

export default router;
