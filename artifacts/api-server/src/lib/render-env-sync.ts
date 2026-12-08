import { logger } from "./logger";

export type RenderSyncStatus = "synced" | "not_configured" | "failed";

export interface RenderEnvSyncResult {
  status: RenderSyncStatus;
  persisted: boolean;
  message: string;
}

const RENDER_SERVICE_ID_PATTERN = /^srv-[a-zA-Z0-9_-]{4,64}$/;
const RENDER_API_TIMEOUT_MS = 10_000;

function readRenderPersistenceConfig(): {
  apiKey: string;
  serviceId: string;
} | null {
  const apiKey = process.env.RENDER_API_KEY?.trim() ?? "";
  const serviceId = process.env.RENDER_SERVICE_ID?.trim() ?? "";
  if (!apiKey || !serviceId) {
    return null;
  }
  if (!RENDER_SERVICE_ID_PATTERN.test(serviceId)) {
    return null;
  }
  return { apiKey, serviceId };
}

export function isRenderPersistenceConfigured(): boolean {
  return readRenderPersistenceConfig() !== null;
}

/**
 * Updates the Render service's `DATABASE_URL` environment variable via the
 * official Render REST API so a database switch survives free-plan sleeps,
 * restarts, and future deploys. Secrets stay strictly server-side.
 */
export async function syncDatabaseUrlToRender(
  newDatabaseUrl: string,
): Promise<RenderEnvSyncResult> {
  // Always keep current process env aligned for any runtime reads
  process.env.DATABASE_URL = newDatabaseUrl;

  const config = readRenderPersistenceConfig();
  if (!config) {
    return {
      status: "not_configured",
      persisted: false,
      message:
        "Switched all live users now. Add RENDER_API_KEY in Render Environment Variables to also auto-save across server restarts.",
    };
  }

  const endpoint = `https://api.render.com/v1/services/${encodeURIComponent(config.serviceId)}/env-vars/DATABASE_URL`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), RENDER_API_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ value: newDatabaseUrl }),
      signal: controller.signal,
    });

    if (!response.ok) {
      logger.warn(
        { status: response.status },
        "Render API rejected DATABASE_URL environment variable update.",
      );
      return {
        status: "failed",
        persisted: false,
        message: `Switched all live users, but Render rejected the auto-save (HTTP ${response.status}). Check RENDER_API_KEY permissions in Render.`,
      };
    }

    logger.info("Updated Render DATABASE_URL environment variable for permanent persistence.");
    return {
      status: "synced",
      persisted: true,
      message:
        "Saved permanently to Render DATABASE_URL — all users will stay on the new database even after server sleeps or restarts.",
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    logger.warn(
      { isAbort },
      "Could not reach Render API to persist DATABASE_URL.",
    );
    return {
      status: "failed",
      persisted: false,
      message: isAbort
        ? "Switched all live users, but syncing to Render timed out. Update DATABASE_URL in Render if needed."
        : "Switched all live users, but could not reach the Render API to auto-save DATABASE_URL.",
    };
  } finally {
    clearTimeout(timeout);
  }
}
