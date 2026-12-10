import "./load-env";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getActivePool, isUsingMockDb } from "./lib/db/src/index";
import app from "./artifacts/api-server/src/app";
import { logger } from "./artifacts/api-server/src/lib/logger";
import { startMonitor } from "./artifacts/api-server/src/lib/monitor";
import { recacheThumbnails } from "./artifacts/api-server/src/lib/recache-thumbnails";
import { ensureAppUpdatesSchema } from "./artifacts/api-server/src/routes/app-updates";
import { ensureAdminSettingsWebColumns } from "./artifacts/api-server/src/routes/admin";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, "artifacts/hutaotik");
const distPublicDir = path.resolve(frontendDir, "dist/public");
const isProduction = process.env.NODE_ENV === "production";
const port = isProduction ? Number(process.env.PORT ?? 3000) || 3000 : 3000;

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      configFile: path.resolve(frontendDir, "vite.config.ts"),
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: "spa",
    });

    app.use(vite.middlewares);

    app.use(async (req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api")) {
        return next();
      }
      try {
        const indexPath = path.resolve(frontendDir, "index.html");
        const rawHtml = await fs.promises.readFile(indexPath, "utf-8");
        const html = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).set({ "Content-Type": "text/html" }).end(html);
      } catch (err) {
        next(err);
      }
    });
  } else {
    app.use(express.static(distPublicDir));
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api")) {
        return next();
      }
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.resolve(distPublicDir, "index.html"));
    });
  }

  app.listen(port, "0.0.0.0", () => {
    logger.info({ port, mode: isProduction ? "production" : "development" }, "HutaoTik server listening");
    const activePool = getActivePool();
    if (process.env.DATABASE_URL && !isUsingMockDb && activePool) {
      void activePool
        .query("SELECT 1")
        .then(() => {
          void ensureAppUpdatesSchema();
          void ensureAdminSettingsWebColumns();
          startMonitor();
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
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
