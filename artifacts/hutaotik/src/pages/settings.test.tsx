import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Settings from "./settings";

describe("Settings page SSR", () => {
  beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("removes the Push Notifications menu and all notification toggle labels while keeping other settings intact", () => {
    const html = renderToStaticMarkup(<Settings />);

    expect(html).not.toContain("Push Notifications");
    expect(html).not.toContain("Live Download Notifications");
    expect(html).not.toContain("App Update Alerts");
    expect(html).not.toContain("Announcement Alerts");
    expect(html).not.toContain("Send Test Notification");
    expect(html).not.toContain("Enable Notifications");
    expect(html).not.toContain("notif-downloads-switch");
    expect(html).not.toContain("notif-updates-switch");
    expect(html).not.toContain("notif-announcements-switch");

    expect(html).not.toContain("database-settings-disclosure");
    expect(html).not.toContain("Database Connection");
    expect(html).toContain("Settings");
    expect(html).toContain("Font Style");
    expect(html).toContain("Themes");
    expect(html).toContain("Interface Style");
    expect(html).toContain("Bounce Animations");
    expect(html).toContain("bounce-animations-switch");
    expect(html).toContain("Storage &amp; Cache");
    expect(html).toContain("settings-accordion-panel");
    expect(html).toContain("settings-accordion-icon");
    expect(html).toContain("settings-accordion-chevron");
  });
});
