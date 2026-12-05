import { isUsingMockDb, pool } from "@workspace/db";
import app from "./app";
import { logger } from "./lib/logger";
import { startMonitor } from "./lib/monitor";
import { recacheThumbnails } from "./lib/recache-thumbnails";
import { ensureAppUpdatesSchema } from "./routes/app-updates";

const rawPort = process.env["PORT"] ?? "3000";
const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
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
