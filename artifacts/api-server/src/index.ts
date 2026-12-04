import app from "./app";
import { logger } from "./lib/logger";
import { startMonitor } from "./lib/monitor";
import { recacheThumbnails } from "./lib/recache-thumbnails";
import { ensureAppUpdatesSchema } from "./routes/app-updates";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  void ensureAppUpdatesSchema();
  startMonitor();
  // Re-download any existing thumbnails that still point to expiring CDN URLs
  void recacheThumbnails();
});
