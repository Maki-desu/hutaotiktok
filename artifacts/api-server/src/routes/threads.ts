import { Router, type IRouter } from "express";
import { downloadThreadsMedia, fetchThreadsInfo, isThreadsUrl } from "../lib/threads";
import { logger } from "../lib/logger";
import { streamTempFile } from "../lib/youtube";
import { sanitizeDownloadFilename } from "../lib/url-safety";

const router: IRouter = Router();

router.get("/threads/info", async (req, res): Promise<void> => {
  const url = req.query.url;
  if (typeof url !== "string" || !isThreadsUrl(url)) {
    res.status(400).json({ error: "A valid Threads post URL is required." });
    return;
  }

  try {
    const info = await fetchThreadsInfo(url);
    if (!info) {
      res.status(400).json({
        error: "Could not fetch this Threads post. It may be private, text-only, deleted, or unavailable.",
      });
      return;
    }

    res.json(info);
  } catch (err) {
    logger.error({ err, url }, "threads: info route error");
    res.status(500).json({ error: "Could not fetch this Threads post right now. Please try again shortly." });
  }
});

router.get("/threads/download", async (req, res): Promise<void> => {
  const url = req.query.url;
  if (typeof url !== "string" || !isThreadsUrl(url)) {
    res.status(400).json({ error: "A valid Threads post URL is required." });
    return;
  }

  const requestedTitle = typeof req.query.title === "string" ? req.query.title : "Threads Media";

  try {
    const file = await downloadThreadsMedia(url);
    const { filename } = sanitizeDownloadFilename(
      requestedTitle,
      "Threads Media",
      file.extension,
    );
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    await streamTempFile(file.tmpPath, res);
  } catch (err) {
    logger.error({ err, url }, "threads: download route error");
    if (!res.headersSent) {
      res.status(500).json({ error: "The Threads download failed. Please try again later." });
    } else {
      res.destroy(err instanceof Error ? err : undefined);
    }
  }
});

export default router;
