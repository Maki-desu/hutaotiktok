import { Router, type IRouter } from "express";
import {
  fetchTeraboxInfo,
  isTeraboxUrl,
  streamTeraboxFile,
  TeraboxPasscodeRequiredError,
} from "../lib/terabox";
import { logger } from "../lib/logger";

const router: IRouter = Router();

router.get("/terabox/info", async (req, res): Promise<void> => {
  const url = req.query.url;
  const pwd = typeof req.query.pwd === "string" ? req.query.pwd.slice(0, 32) : undefined;

  if (typeof url !== "string" || !isTeraboxUrl(url)) {
    res.status(400).json({ error: "A valid TeraBox share link is required." });
    return;
  }

  try {
    const info = await fetchTeraboxInfo(url, pwd);
    if (!info) {
      res.status(400).json({
        error:
          "Could not load this TeraBox share. Check that the link is public, active, and includes the full share code.",
      });
      return;
    }

    res.json(info);
  } catch (err) {
    if (err instanceof TeraboxPasscodeRequiredError) {
      res.status(403).json({
        error: err.message,
        requiresPasscode: true,
      });
      return;
    }
    logger.error({ err, url }, "terabox: info route error");
    res.status(500).json({ error: "Could not load this TeraBox link right now. Please try again." });
  }
});

router.get("/terabox/download", async (req, res): Promise<void> => {
  const url = req.query.url;
  const fsId =
    typeof req.query.fsId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(req.query.fsId)
      ? req.query.fsId
      : undefined;
  const pwd = typeof req.query.pwd === "string" ? req.query.pwd.slice(0, 32) : undefined;

  if (typeof url !== "string" || !isTeraboxUrl(url)) {
    res.status(400).json({ error: "A valid TeraBox share link is required." });
    return;
  }

  const abortController = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  try {
    await streamTeraboxFile(url, res, {
      fsId,
      pwd,
      range: typeof req.headers.range === "string" ? req.headers.range : undefined,
      signal: abortController.signal,
    });
  } catch (err) {
    if (err instanceof TeraboxPasscodeRequiredError) {
      if (!res.headersSent) {
        res.status(403).json({ error: err.message, requiresPasscode: true });
      }
      return;
    }
    if (abortController.signal.aborted) {
      return;
    }
    logger.error({ err, url, fsId }, "terabox: download route error");
    if (!res.headersSent) {
      res.status(500).json({ error: "The TeraBox file download failed. Please try again later." });
    } else {
      res.destroy(err instanceof Error ? err : undefined);
    }
  }
});

export default router;
