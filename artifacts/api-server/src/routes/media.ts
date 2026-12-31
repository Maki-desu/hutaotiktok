import { Router, type IRouter } from "express";
import multer from "multer";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { streamTempFile } from "../lib/youtube";
import { logger } from "../lib/logger";
import { sanitizeDownloadFilename } from "../lib/url-safety";

const execFileAsync = promisify(execFile);
const router: IRouter = Router();

const MAX_EXTRACT_BYTES = 60 * 1024 * 1024;

const extractUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, _file, cb) => {
      cb(
        null,
        `taotik-mp3src-${Date.now()}-${crypto.randomBytes(6).toString("hex")}.bin`,
      );
    },
  }),
  limits: { fileSize: MAX_EXTRACT_BYTES },
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype || "").toLowerCase();
    if (
      !mime ||
      mime.startsWith("video/") ||
      mime.startsWith("audio/") ||
      mime === "application/octet-stream"
    ) {
      cb(null, true);
    } else {
      cb(new Error("Only video or audio files can be converted to MP3."));
    }
  },
});

router.post("/media/extract-mp3", (req, res): void => {
  extractUpload.single("media")(req, res, async (uploadErr) => {
    if (uploadErr) {
      const tooLarge =
        uploadErr instanceof multer.MulterError &&
        uploadErr.code === "LIMIT_FILE_SIZE";
      res.status(tooLarge ? 413 : 400).json({
        error: tooLarge
          ? "File is too large to convert to MP3 (max 60 MB)."
          : uploadErr instanceof Error
            ? uploadErr.message
            : "Invalid media upload.",
      });
      return;
    }

    const uploaded = req.file;
    if (!uploaded?.path) {
      res.status(400).json({ error: "A video or audio file is required." });
      return;
    }

    const rawTitle =
      typeof req.body?.filename === "string" && req.body.filename.trim()
        ? req.body.filename.trim()
        : "audio";
    const { filename } = sanitizeDownloadFilename(
      rawTitle.replace(/\.[^.]+$/, ""),
      "audio",
      "mp3",
    );

    const outPath = path.join(
      os.tmpdir(),
      `taotik-mp3out-${Date.now()}-${crypto.randomBytes(6).toString("hex")}.mp3`,
    );

    try {
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-i",
          uploaded.path,
          "-vn",
          "-c:a",
          "libmp3lame",
          "-b:a",
          "192k",
          outPath,
        ],
        { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 },
      );

      const stat = await fs.promises.stat(outPath);
      if (!stat.size) {
        throw new Error("Output MP3 was empty.");
      }

      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Access-Control-Expose-Headers",
        "Content-Disposition, Content-Length, Content-Type",
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      );
      await streamTempFile(outPath, res);
    } catch (err) {
      await fs.promises.unlink(outPath).catch(() => {});
      logger.error({ err }, "media: extract-mp3 failed");
      if (!res.headersSent) {
        res.status(500).json({
          error: "Could not convert this media to MP3. It may not have an audio track.",
        });
      } else {
        res.destroy(err instanceof Error ? err : undefined);
      }
    } finally {
      await fs.promises.unlink(uploaded.path).catch(() => {});
    }
  });
});

export default router;
