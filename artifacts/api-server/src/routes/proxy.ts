import { Router, type IRouter } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "stream";
import { pipeline } from "node:stream/promises";
import { parseTrimRange, trimMediaFileWithFfmpeg } from "../lib/media-trim";

const router: IRouter = Router();
const TIKTOK_MEDIA_DOMAINS = [
  "tiktok.com",
  "tiktokcdn.com",
  "tiktokcdn-us.com",
  "tiktokcdn-eu.com",
  "tiktokcdn-in.com",
  "tiktokv.com",
  "tiktokv.us",
  "muscdn.com",
  "ttwstatic.com",
  "byteoversea.com",
  "ibytedtos.com",
  "ibyteimg.com",
  "tikwm.com",
  "cobalt.tools",
];

function isAllowedMediaUrl(url: URL): boolean {
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
    return false;
  }

  const hostname = url.hostname.toLowerCase();
  if (TIKTOK_MEDIA_DOMAINS.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))) {
    return true;
  }

  const cobaltApiUrl = process.env.COBALT_API_URL?.trim();
  if (!cobaltApiUrl) return false;

  try {
    const configuredCobaltUrl = new URL(cobaltApiUrl);
    return configuredCobaltUrl.protocol === "https:" &&
      configuredCobaltUrl.hostname.toLowerCase() === hostname;
  } catch {
    return false;
  }
}

async function fetchMedia(url: URL, signal?: AbortSignal): Promise<Response> {
  let currentUrl = url;

  for (let redirects = 0; redirects <= 5; redirects++) {
    if (!isAllowedMediaUrl(currentUrl)) {
      throw new Error("The media URL is not from an allowed TikTok download host.");
    }

    const timeoutSignal = AbortSignal.timeout(90_000);
    const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

    const response = await fetch(currentUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Referer": "https://www.tiktok.com/",
      },
      redirect: "manual",
      signal: combinedSignal,
    });

    if (response.status < 300 || response.status >= 400) return response;

    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location) return response;
    if (redirects === 5) throw new Error("The media server returned too many redirects.");
    currentUrl = new URL(location, currentUrl);
  }

  throw new Error("The media server returned too many redirects.");
}

router.get("/proxy-download", async (req, res): Promise<void> => {
  const requestedUrl = req.query.url;
  const filename = typeof req.query.filename === "string" ? req.query.filename : "download";
  const trimRange = parseTrimRange(req.query.startSec, req.query.endSec);

  if (typeof requestedUrl !== "string" || !requestedUrl) {
    res.status(400).json({ error: "URL required" });
    return;
  }

  let targetUrl: string;
  try {
    targetUrl = new URL(requestedUrl).toString();
  } catch {
    res.status(400).json({ error: "Invalid URL" });
    return;
  }

  const safeFilename = (filename || "download").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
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
    const parsedUrl = new URL(targetUrl);
    if (!isAllowedMediaUrl(parsedUrl)) {
      res.status(400).json({ error: "Only TikTok media download URLs are supported." });
      return;
    }

    const upstream = await fetchMedia(parsedUrl, abortController.signal);
    if (!upstream.ok || !upstream.body) {
      await upstream.body?.cancel();
      res.status(502).json({ error: "Failed to fetch resource from upstream" });
      return;
    }

    if (abortController.signal.aborted) {
      await upstream.body.cancel().catch(() => {});
      return;
    }

    // Optional server-side FFmpeg clip trimming when startSec / endSec are requested
    if (trimRange) {
      const contentType = upstream.headers.get("content-type") || "video/mp4";
      const isAudio = contentType.includes("audio") || /\.mp3$/i.test(safeFilename);
      const ext = isAudio ? "mp3" : "mp4";
      const rawTmp = path.join(
        os.tmpdir(),
        `hutaotik-src-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${ext}`,
      );
      let trimmedPath: string | null = null;
      try {
        const srcStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
        await pipeline(srcStream, fs.createWriteStream(rawTmp));
        trimmedPath = await trimMediaFileWithFfmpeg(rawTmp, trimRange, {
          audioOnly: isAudio,
          extension: ext,
        });
        const stat = await fs.promises.stat(trimmedPath);
        res.setHeader("Content-Type", isAudio ? "audio/mpeg" : "video/mp4");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, Content-Length, Content-Type");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename*=UTF-8''${encodeURIComponent(safeFilename)}`,
        );
        res.setHeader("Content-Length", String(stat.size));
        res.flushHeaders?.();
        const readStream = fs.createReadStream(trimmedPath);
        nodeStream = readStream;
        await pipeline(readStream, res);
      } finally {
        await fs.promises.unlink(rawTmp).catch(() => {});
        if (trimmedPath) await fs.promises.unlink(trimmedPath).catch(() => {});
      }
      return;
    }

    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, Content-Length, Content-Type");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(safeFilename)}`
    );

    const contentLength = upstream.headers.get("content-length");
    if (contentLength) res.setHeader("Content-Length", contentLength);
    res.flushHeaders?.();

    nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
    nodeStream.on("error", (err: Error) => {
      if (abortController.signal.aborted) return;
      req.log.error({ err }, "proxy-download stream failed");
      if (res.headersSent) res.destroy(err);
      else res.status(502).json({ error: "Failed to stream resource from upstream" });
    });
    nodeStream.pipe(res);
  } catch (err) {
    if (abortController.signal.aborted) return;
    req.log.warn({ err }, "proxy-download request failed");
    if (res.headersSent) {
      res.destroy(err instanceof Error ? err : undefined);
      return;
    }
    const status = err instanceof Error && err.name === "TimeoutError" ? 504 : 502;
    res.status(status).json({
      error: status === 504 ? "TikTok media download timed out." : "Failed to fetch resource from upstream",
    });
  } finally {
    if (!nodeStream) {
      res.off("close", onClose);
    } else {
      res.once("finish", () => res.off("close", onClose));
    }
  }
});

export default router;
