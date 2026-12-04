import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { vi } from "vitest";
import { getGetPublicSettingsQueryKey } from "@workspace/api-client-react";

export const realFetch: typeof globalThis.fetch = globalThis.fetch.bind(globalThis);

export interface BrowserStubOptions {
  hash?: string;
  origin?: string;
  visibilityState?: "visible" | "hidden";
  initialStorage?: Record<string, string>;
  bridge?: Record<string, unknown>;
  notificationPermission?: "granted" | "denied" | "default";
  onNotificationConstructed?: (title: string, options?: NotificationOptions) => void;
  fetchHandler?: (
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    nativeFetch: typeof globalThis.fetch,
  ) => Promise<Response> | Response;
}

export function createMemoryStorage(initial?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
    _dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

export function setupBrowserStubs(options: BrowserStubOptions = {}) {
  const storage = createMemoryStorage(options.initialStorage);
  const origin = options.origin ?? "https://hutaotiktok-mja6.onrender.com";
  const hash = options.hash ?? "#/";

  const notificationsFired: Array<{ title: string; options?: NotificationOptions }> = [];

  class StubNotification {
    static permission: NotificationPermission = options.notificationPermission ?? "granted";
    static requestPermission = vi.fn(async () => StubNotification.permission);
    title: string;
    options?: NotificationOptions;

    constructor(title: string, notifOptions?: NotificationOptions) {
      this.title = title;
      this.options = notifOptions;
      notificationsFired.push({ title, options: notifOptions });
      options.onNotificationConstructed?.(title, notifOptions);
    }
  }

  const windowObj: Record<string, unknown> = {
    location: {
      hash,
      origin,
      href: `${origin}/${hash}`,
      pathname: "/",
      search: "",
    },
    localStorage: storage,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
    open: vi.fn(() => ({})),
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    matchMedia: vi.fn(() => ({
      matches: false,
      media: "",
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
    AndroidStorageBridge: options.bridge,
  };

  if (options.notificationPermission !== undefined || options.onNotificationConstructed) {
    windowObj.Notification = StubNotification;
    vi.stubGlobal("Notification", StubNotification);
  }

  const documentObj = {
    visibilityState: options.visibilityState ?? "visible",
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    documentElement: {
      style: {
        setProperty: vi.fn(),
        removeProperty: vi.fn(),
      },
      dataset: {} as Record<string, string>,
      classList: {
        add: vi.fn(),
        remove: vi.fn(),
        toggle: vi.fn(),
      },
    },
  };

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (options.fetchHandler) {
      return await options.fetchHandler(input, init, realFetch);
    }
    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });

  vi.stubGlobal("window", windowObj);
  vi.stubGlobal("document", documentObj);
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("fetch", fetchMock);

  return {
    storage,
    windowObj,
    documentObj,
    fetchMock,
    notificationsFired,
  };
}

export function renderWithQueryClient(
  element: React.ReactElement,
  publicSettings?: Record<string, unknown>,
): string {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  queryClient.setQueryData(getGetPublicSettingsQueryKey(), {
    siteTitle: "HutaoTik",
    footerText: "HutaoTik",
    downloadsEnabled: true,
    alertsEnabled: true,
    historyEnabled: true,
    showcaseEnabled: true,
    youtubeEnabled: true,
    facebookEnabled: true,
    analyzeEnabled: true,
    ...publicSettings,
  });

  return renderToStaticMarkup(
    React.createElement(QueryClientProvider, { client: queryClient }, element),
  );
}

export function renderStatic(element: React.ReactElement): string {
  return renderToStaticMarkup(element);
}

export function resetGlobals(): void {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
}
