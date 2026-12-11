import type { Response as ExpressResponse } from "express";
import { Readable } from "stream";
import { logger } from "./logger";

export interface DirectStreamResult {
  response: Response;
  contentType: string;
  extension: string;
}

/**
 * Runs async probe factories concurrently and resolves immediately with the
 * first non-null/non-undefined result, aborting slower sibling probes so they
 * do not waste sockets or hold up the response.
 */
export async function raceFirstTruthy<T>(
  factories: ReadonlyArray<(signal: AbortSignal) => Promise<T | null | undefined>>,
  timeoutMs?: number,
): Promise<T | null> {
  if (factories.length === 0) return null;

  const groupController = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (typeof timeoutMs === "number" && timeoutMs > 0) {
    timer = setTimeout(() => groupController.abort(), timeoutMs);
  }

  return new Promise<T | null>((resolve) => {
    let settled = false;
    let remaining = factories.length;

    const finish = (value: T | null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      groupController.abort();
      resolve(value);
    };

    for (const factory of factories) {
      Promise.resolve()
        .then(() => factory(groupController.signal))
        .then((value) => {
          if (value !== null && value !== undefined) {
            finish(value);
            return;
          }
          remaining -= 1;
          if (remaining === 0) finish(null);
        })
        .catch(() => {
          remaining -= 1;
          if (remaining === 0) finish(null);
        });
    }
  });
}

/**
 * Pipes an upstream CDN fetch Response directly to Express with zero temporary
 * disk buffering, instant first-byte streaming, Content-Length forwarding, and
 * clean client-disconnect cancellation.
 */
export async function streamUpstreamToResponse(
  upstream: Response,
  res: ExpressResponse,
  options: {
    contentType: string;
    filename: string;
    abortController?: AbortController;
    logTag?: string;
  },
): Promise<void> {
  if (!upstream.body) {
    throw new Error("Upstream media response did not contain a readable body.");
  }

  const abortController = options.abortController ?? new AbortController();
  let nodeStream: Readable | null = null;

  res.setHeader("Content-Type", options.contentType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Access-Control-Expose-Headers",
    "Content-Disposition, Content-Length, Content-Type",
  );
  res.setHeader(
    "Content-Disposition",
    `attachment; filename*=UTF-8''${encodeURIComponent(options.filename)}`,
  );

  const contentLength = upstream.headers.get("content-length");
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > 0) {
    res.setHeader("Content-Length", contentLength);
  }
  res.flushHeaders?.();

  await new Promise<void>((resolve, reject) => {
    let done = false;
    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      res.off("close", onClose);
      if (err) reject(err);
      else resolve();
    };

    const onClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
        nodeStream?.destroy();
        upstream.body?.cancel().catch(() => {});
        finish();
      }
    };
    res.on("close", onClose);

    try {
      nodeStream = Readable.fromWeb(
        upstream.body as unknown as import("stream/web").ReadableStream,
      );
    } catch (err) {
      finish(err instanceof Error ? err : new Error("Could not attach upstream media stream."));
      return;
    }

    nodeStream.on("error", (err: Error) => {
      if (abortController.signal.aborted) {
        finish();
        return;
      }
      logger.warn({ err, tag: options.logTag }, "direct stream interrupted");
      finish(err);
    });
    res.on("error", (err: Error) => finish(err));
    res.on("finish", () => finish());

    nodeStream.pipe(res);
  });
}
