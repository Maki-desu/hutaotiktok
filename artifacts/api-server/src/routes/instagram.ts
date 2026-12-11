import { Router, type IRouter } from "express";
import {
  downloadInstagramVideo,
  fetchInstagramInfo,
  isInstagramUrl,
  openDirectSocialMediaStream,
} from "../lib/pinterest";
import { logger } from "../lib/logger";
import { streamTempFile } from "../lib/youtube";
import { streamUpstreamToResponse } from "../lib/stream-helpers";

const router: IRouter = Router();

router.get("/instagram/info", async (req, res): Promise<void> => {
  const url = req.query.url;
  if (typeof url !== "string" || !isInstagramUrl(url)) {
    res.status(400).json({ error: "A valid Instagram post or Reel URL is required." });
    return;
  }

  const info = await fetchInstagramInfo(url);
  if (!info) {
    res.status(400).json({
      error: "Could not fetch this Instagram media. It may be private, unavailable, or require login.",
    });
    return;
  }

  res.json(info);
});

router.get("/instagram/download", async (req, res): Promise<void> => {
  const url = req.query.url;
  if (typeof url !== "string" || !isInstagramUrl(url)) {
    res.status(400).json({ error: "A valid Instagram post or Reel URL is required." });
    return;
  }

  const requestedTitle = typeof req.query.title === "string" ? req.query.title : "Instagram Video";
  const safeTitle = requestedTitle
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .trim()
    .substring(0, 80) || "Instagram Video";

  try {
    const abortController = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) abortController.abort();
    });
    const directStream = await openDirectSocialMediaStream(url, "instagram", abortController);
    if (directStream) {
      await streamUpstreamToResponse(directStream.response, res, {
        contentType: directStream.contentType,
        filename: `${safeTitle}.${directStream.extension}`,
        abortController,
        logTag: "instagram",
      });
      return;
    }

    const file = await downloadInstagramVideo(url);
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, Content-Length, Content-Type");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(`${safeTitle}.${file.extension}`)}`,
    );
    await streamTempFile(file.tmpPath, res);
  } catch (err) {
    logger.error({ err, url }, "instagram: download route error");
    if (!res.headersSent) {
      const msg = err instanceof Error ? err.message : "";
      const isLoginWall = /logged-in session|INSTAGRAM_COOKIES/i.test(msg);
      res.status(isLoginWall ? 503 : 500).json({
        error: isLoginWall
          ? "Instagram requires a logged-in session for this server IP right now. Please try again later."
          : "The Instagram download failed. Please try again later.",
      });
    } else {
      res.destroy(err instanceof Error ? err : undefined);
    }
  }
});

export default router;
