import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import AdminPublisher from "./admin-publisher";

function stubLocalStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  });
}

describe("AdminPublisher SSR & integration checks", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders Bug Report & Suggestions and Users tabs without Suggestion Box when unlocked", () => {
    stubLocalStorage({ hutaotik_release_admin_token: "test-admin-token" });
    const html = renderToStaticMarkup(<AdminPublisher />);

    expect(html).toContain("Hutaotik Admin");
    expect(html).toMatch(/Bug Report\s*&amp;\s*Suggestions/i);
    expect(html).toContain("Users");
    expect(html).not.toContain("neon-update-badge");
    expect(html).not.toContain("carbon-bug-badge");
    expect(html).toContain("Version Name");
    expect(html).not.toContain("Build / Version Code");
    expect(html).not.toContain('id="release-version-code"');
    expect(html).not.toContain('id="min-supported-code"');
    expect(html).not.toContain("Force below build #");
    expect(html).toContain("1-Day Update Notice");
    expect(html).toContain('data-testid="one-day-notice-switch"');
    expect(html).toMatch(/id="one-day-notice-switch"[^>]*aria-checked="false"|aria-checked="false"[^>]*id="one-day-notice-switch"/);
    expect(html).not.toContain("This update will only last 1 day — 24h 0m remaining");
    expect(html).toContain('data-testid="admin-opt-menu-trigger"');
    expect(html).toContain("OPT Cloud");
    expect(html).not.toMatch(/Suggestions?\s*Box/i);
    expect(html).not.toMatch(/>Box</i);
  });

  it("wires real-time SSE fleet stream, update requests, and optional 1-day notice toggle without Build number inputs or Neon/Carbon classes", () => {
    const src = fs.readFileSync(path.join(__dirname, "admin-publisher.tsx"), "utf8");
    expect(src).toContain("/api/admin/app-updates/stream");
    expect(src).toContain("/api/admin/app-update-requests");
    expect(src).toContain("showOneDayNotice");
    expect(src).toContain("editShowOneDayNotice");
    expect(src).not.toContain("release-version-code");
    expect(src).not.toContain("min-supported-code");
    expect(src).not.toContain("edit-min-code");
    expect(src).not.toContain("Build / Version Code");
    expect(src).not.toContain("neon-update-badge");
    expect(src).not.toContain("neon-update-surface");
    expect(src).not.toContain("carbon-bug-badge");
    expect(src).not.toContain("carbon-bug-surface");
    expect(src).not.toMatch(/Suggestions?\s*Box/i);
  });

  it("falls back to Admin Sign-In on 401 and does not bake random unshared keys in build-android-admin.mjs", () => {
    const adminSrc = fs.readFileSync(path.join(__dirname, "admin-publisher.tsx"), "utf8");
    const buildScriptSrc = fs.readFileSync(
      path.join(__dirname, "..", "..", "build-android-admin.mjs"),
      "utf8",
    );

    expect(adminSrc).toContain('DEFAULT_API_SERVER_URL = "https://hutaotiktok-api-2abr.onrender.com"');
    expect(adminSrc).toContain("embeddedKeyRejected");
    expect(adminSrc).toContain("setEmbeddedKeyRejected(true)");
    expect(buildScriptSrc).toContain("https://hutaotiktok-api-2abr.onrender.com");
    expect(buildScriptSrc).not.toContain("randomBytes");
  });
});
