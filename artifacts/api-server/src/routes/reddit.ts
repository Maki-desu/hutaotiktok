import { Router, type IRouter } from "express";
import {
  downloadRedditMedia,
  fetchRedditInfo,
  isRedditUrl,
  openDirectRedditMediaStream,
} from "../lib/reddit";
import { logger } from "../lib/logger";
import { streamTempFile } from "../lib/youtube";
import { streamUpstreamToResponse } from "../lib/stream-helpers";
import { sanitizeDownloadFilename } from "../lib/url-safety";

const router: IRouter = Router();

router.get("/reddit/info", async (req, res): Promise<void> => {
  const url = req.query.url;
  if (typeof url !== "string" || !isRedditUrl(url)) {
    res.status(400).json({ error: "A valid Reddit post URL is required." });
    return;
  }

  try {
    const info = await fetchRedditInfo(url);
    if (!info) {
      res.status(400).json({
        error: "Could not fetch this Reddit post. It may be text-only, private, removed, or unsupported.",
      });
      return;
    }

    res.json(info);
  } catch (err) {
    logger.error({ err, url }, "reddit: info route error");
    res.status(500).json({ error: "Could not fetch this Reddit post right now. Please try again shortly." });
  }
});

router.get("/reddit/download", async (req, res): Promise<void> => {
  const url = req.query.url;
  if (typeof url !== "string" || !isRedditUrl(url)) {
    res.status(400).json({ error: "A valid Reddit post URL is required." });
    return;
  }

  const requestedTitle = typeof req.query.title === "string" ? req.query.title : "Reddit Media";

  try {
    const abortController = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) abortController.abort();
    });
    const directStream = await openDirectRedditMediaStream(url, abortController);
    if (directStream) {
      const { filename } = sanitizeDownloadFilename(
        requestedTitle,
        "Reddit Media",
        directStream.extension,
      );
      await streamUpstreamToResponse(directStream.response, res, {
        contentType: directStream.contentType,
        filename,
        abortController,
        logTag: "reddit",
      });
      return;
    }

    const file = await downloadRedditMedia(url);
    const { filename } = sanitizeDownloadFilename(
      requestedTitle,
      "Reddit Media",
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
  } catch (err) {
    logger.error({ err, url }, "reddit: download route error");
    if (!res.headersSent) {
      res.status(500).json({ error: "The Reddit download failed. Please try again later." });
    } else {
      res.destroy(err instanceof Error ? err : undefined);
    }
  }
});

export default router;
