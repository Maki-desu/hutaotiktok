import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../../../artifacts/api-server/src/app";
import { TEST_ADMIN_APP_KEY } from "../setup";

const nativeFetch: typeof globalThis.fetch = globalThis.fetch.bind(globalThis);

export interface SseEvent {
  event: string;
  data: unknown;
  rawData: string;
}

export interface SseClient {
  status: number;
  headers: Headers;
  readNextEvent: (timeoutMs?: number) => Promise<SseEvent>;
  waitForEvent: (
    predicate: (evt: SseEvent) => boolean,
    timeoutMs?: number,
  ) => Promise<SseEvent>;
  close: () => Promise<void>;
}

export interface TestHttpServer {
  baseUrl: string;
  adminHeaders: Record<string, string>;
  fetch: (path: string, init?: RequestInit) => Promise<Response>;
  json: <T = Record<string, unknown>>(
    path: string,
    init?: RequestInit & { admin?: boolean; bodyJson?: unknown },
  ) => Promise<{ status: number; data: T; headers: Headers }>;
  multipart: <T = Record<string, unknown>>(
    path: string,
    form: FormData,
    init?: { admin?: boolean; headers?: Record<string, string> },
  ) => Promise<{ status: number; data: T; headers: Headers }>;
  openSse: (
    path: string,
    options?: { admin?: boolean; headers?: Record<string, string> },
  ) => Promise<SseClient>;
  close: () => Promise<void>;
}

export async function startTestServer(): Promise<TestHttpServer> {
  const server = http.createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const adminHeaders = { "x-admin-key": TEST_ADMIN_APP_KEY };
  const openSseClients: SseClient[] = [];

  const doFetch = (urlPath: string, init?: RequestInit) =>
    nativeFetch(`${baseUrl}${urlPath}`, init);

  const json = async <T = Record<string, unknown>>(
    urlPath: string,
    init?: RequestInit & { admin?: boolean; bodyJson?: unknown },
  ) => {
    const headers = new Headers(init?.headers);
    if (init?.admin) {
      headers.set("x-admin-key", TEST_ADMIN_APP_KEY);
    }
    let body = init?.body;
    if (init?.bodyJson !== undefined) {
      headers.set("content-type", "application/json");
      body = JSON.stringify(init.bodyJson);
    }
    const res = await doFetch(urlPath, {
      ...init,
      headers,
      body,
    });
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    return { status: res.status, data: data as T, headers: res.headers };
  };

  const multipart = async <T = Record<string, unknown>>(
    urlPath: string,
    form: FormData,
    init?: { admin?: boolean; headers?: Record<string, string> },
  ) => {
    const headers = new Headers(init?.headers);
    if (init?.admin) {
      headers.set("x-admin-key", TEST_ADMIN_APP_KEY);
    }
    const res = await doFetch(urlPath, {
      method: "POST",
      headers,
      body: form,
    });
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    return { status: res.status, data: data as T, headers: res.headers };
  };

  const openSse = async (
    urlPath: string,
    options?: { admin?: boolean; headers?: Record<string, string> },
  ): Promise<SseClient> => {
    const controller = new AbortController();
    const headers = new Headers(options?.headers);
    if (options?.admin) {
      headers.set("x-admin-key", TEST_ADMIN_APP_KEY);
    }
    const res = await doFetch(urlPath, {
      method: "GET",
      headers,
      signal: controller.signal,
    });

    if (!res.body) {
      throw new Error(`SSE endpoint ${urlPath} returned empty body (status ${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const queue: SseEvent[] = [];

    const parseBufferedBlocks = () => {
      let sepIndex = buffer.indexOf("\n\n");
      while (sepIndex !== -1) {
        const block = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + 2);
        sepIndex = buffer.indexOf("\n\n");

        const lines = block.split(/\r?\n/);
        let eventName = "message";
        const dataLines: string[] = [];

        for (const line of lines) {
          if (!line || line.startsWith(":")) continue;
          if (line.startsWith("event:")) {
            eventName = line.slice("event:".length).trim();
          } else if (line.startsWith("data:")) {
            dataLines.push(line.slice("data:".length).trimStart());
          }
        }

        if (dataLines.length > 0) {
          const rawData = dataLines.join("\n");
          let parsed: unknown = rawData;
          try {
            parsed = JSON.parse(rawData);
          } catch {
            /* keep raw string */
          }
          queue.push({ event: eventName, data: parsed, rawData });
        }
      }
    };

    const readNextEvent = async (timeoutMs = 3000): Promise<SseEvent> => {
      if (queue.length > 0) {
        return queue.shift()!;
      }

      const deadline = Date.now() + timeoutMs;
      while (queue.length === 0) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          throw new Error(`Timed out waiting for SSE event after ${timeoutMs}ms`);
        }

        const chunkResult = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) => {
            const timer = setTimeout(
              () => reject(new Error(`Timed out waiting for SSE event after ${timeoutMs}ms`)),
              remaining,
            );
            timer.unref?.();
          }),
        ]);

        if (chunkResult.done) {
          throw new Error("SSE stream closed before expected event arrived.");
        }

        buffer += decoder.decode(chunkResult.value, { stream: true });
        parseBufferedBlocks();
      }

      return queue.shift()!;
    };

    const waitForEvent = async (
      predicate: (evt: SseEvent) => boolean,
      timeoutMs = 4000,
    ): Promise<SseEvent> => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const evt = await readNextEvent(Math.max(100, deadline - Date.now()));
        if (predicate(evt)) return evt;
      }
      throw new Error(`Timed out waiting for matching SSE event after ${timeoutMs}ms`);
    };

    const closeSse = async () => {
      controller.abort();
      try {
        await reader.cancel();
      } catch {
        /* ignore abort error */
      }
    };

    const client: SseClient = {
      status: res.status,
      headers: res.headers,
      readNextEvent,
      waitForEvent,
      close: closeSse,
    };
    openSseClients.push(client);
    return client;
  };

  const close = async () => {
    await Promise.allSettled(openSseClients.map((c) => c.close()));
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  };

  return {
    baseUrl,
    adminHeaders,
    fetch: doFetch,
    json,
    multipart,
    openSse,
    close,
  };
}

export function createFakeApkBuffer(marker = "e2e-apk"): Buffer {
  // PK\x03\x04 ZIP magic header required by isZipMagic() in app-updates.ts
  return Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(marker, "utf8")]);
}
