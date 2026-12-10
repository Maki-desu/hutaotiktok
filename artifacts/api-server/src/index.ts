import express from "express";
import fs from "node:fs";
import path from "node:path";
import { isUsingMockDb, pool } from "@workspace/db";
import app from "./app";
import { logger } from "./lib/logger";
import { startMonitor } from "./lib/monitor";
import { recacheThumbnails } from "./lib/recache-thumbnails";
import { ensureAdminSettingsWebColumns } from "./routes/admin";
import { ensureAppUpdatesSchema } from "./routes/app-updates";

const rawPort = process.env["PORT"] ?? "3000";
const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

function resolveWebDistDir(): string | null {
  const candidates = [
    process.env.WEB_DIST_DIR ? path.resolve(process.env.WEB_DIST_DIR) : null,
    path.resolve(process.cwd(), "../hutaotik/dist/public"),
    path.resolve(process.cwd(), "artifacts/hutaotik/dist/public"),
    typeof __dirname === "string"
      ? path.resolve(__dirname, "../../hutaotik/dist/public")
      : null,
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "index.html"))) {
      return dir;
    }
  }
  return null;
}

const webDistDir = resolveWebDistDir();
if (webDistDir) {
  const indexHtmlPath = path.join(webDistDir, "index.html");
  const webEditionBootScript = "<script>window.__HUTAOTIK_WEB_EDITION__=true;</script>";
  const rawIndexHtml = fs.readFileSync(indexHtmlPath, "utf-8");
  const webEditionIndexHtml = rawIndexHtml.includes("</head>")
    ? rawIndexHtml.replace("</head>", `${webEditionBootScript}</head>`)
    : `${webEditionBootScript}${rawIndexHtml}`;

  app.use(
    "/assets",
    express.static(path.join(webDistDir, "assets"), {
      immutable: true,
      maxAge: "365d",
    }),
  );
  app.use(
    express.static(webDistDir, {
      index: false,
      maxAge: "1h",
    }),
  );
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api")) {
      return next();
    }
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.type("html").send(webEditionIndexHtml);
  });
  logger.info({ webDistDir }, "Serving HutaoTik Web Edition static bundle");
}

app.listen(port, "0.0.0.0", (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  if (process.env.DATABASE_URL && !isUsingMockDb && pool) {
    void pool
      .query("SELECT 1")
      .then(() => {
        void ensureAppUpdatesSchema();
        void ensureAdminSettingsWebColumns();
        startMonitor();
        // Re-download any existing thumbnails that still point to expiring CDN URLs
        void recacheThumbnails();
      })
      .catch((dbErr) => {
        logger.warn(
          { err: dbErr },
          "Database unreachable on startup; skipping background schema/monitor/thumbnail tasks.",
        );
      });
  }
});
