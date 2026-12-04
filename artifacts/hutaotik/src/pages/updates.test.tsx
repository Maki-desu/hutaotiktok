import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppUpdateDialogBody } from "@/components/app-update-checker";
import { Dialog } from "@/components/ui/dialog";
import { ONE_DAY_MS, type AvailableRelease } from "@/lib/app-updates";
import Updates from "./updates";

function makeRelease(overrides: Partial<AvailableRelease> = {}): AvailableRelease {
  return {
    id: 42,
    versionCode: 99,
    versionName: "2.0.0",
    title: "Latest Release",
    changelog: "Faster downloads and bug fixes.",
    downloadUrl: "https://hutaotiktok-mja6.onrender.com/api/app-updates/42/download",
    fileSize: 25_000_000,
    sha256: null,
    isMandatory: false,
    showOneDayNotice: false,
    minSupportedVersionCode: null,
    downloadCount: 12,
    createdAt: "2026-11-28T00:00:00.000Z",
    downloadAvailable: true,
    ...overrides,
  };
}

describe("Updates page & AppUpdateDialogBody SSR", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("hides the 1-day update notice by default (showOneDayNotice: false), omits Build numbers and removed Neon badges, and keeps download active", () => {
    const release = makeRelease();
    const otherRelease = makeRelease({ id: 41, versionCode: 98, versionName: "1.9.9", title: "Previous Release" });
    const createdMs = new Date(release.createdAt).getTime();

    const html = renderToStaticMarkup(
      <Updates
        initialState={{
          latest: release,
          history: [release, otherRelease],
          checking: false,
          nowMs: createdMs + 4 * 60 * 60 * 1000,
        }}
      />,
    );

    expect(html).not.toContain("neon-update-surface");
    expect(html).not.toContain("neon-update-badge");
    expect(html).not.toContain("Build ");
    expect(html).toContain("v2.0.0");
    expect(html).toContain("v1.9.9");
    expect(html).not.toContain('data-testid="update-expiration-notice"');
    expect(html).toContain('data-testid="download-update-btn"');
    expect(html).not.toContain('data-testid="request-new-update-btn"');
  });

  it("renders 1-day remaining notice when enabled and hides request button when download is available", () => {
    const release = makeRelease({ showOneDayNotice: true });
    const createdMs = new Date(release.createdAt).getTime();

    const html = renderToStaticMarkup(
      <Updates
        initialState={{
          latest: release,
          checking: false,
          nowMs: createdMs + 4 * 60 * 60 * 1000,
        }}
      />,
    );

    expect(html).not.toContain("neon-update-surface");
    expect(html).not.toContain("neon-update-badge");
    expect(html).toContain('data-testid="update-expiration-notice"');
    expect(html).toContain("1 day");
    expect(html).toContain("20h 0m remaining");
    expect(html).toContain('data-testid="download-update-btn"');
    expect(html).not.toContain('data-testid="request-new-update-btn"');
    expect(html).not.toContain("click to request a newupdate");
  });

  it("renders Expired status once 1 day has elapsed since publication when showOneDayNotice is enabled", () => {
    const release = makeRelease({ showOneDayNotice: true });
    const createdMs = new Date(release.createdAt).getTime();

    const html = renderToStaticMarkup(
      <Updates
        initialState={{
          latest: release,
          checking: false,
          nowMs: createdMs + ONE_DAY_MS + 60_000,
        }}
      />,
    );

    expect(html).toContain('data-testid="update-expiration-notice"');
    expect(html).toContain("Expired");
    // Available download still works unless downloadAvailable === false or downloadFailed === true
    expect(html).not.toContain("click to request a newupdate");
  });

  it("reveals click to request a newupdate and disables the download button when downloadAvailable is false", () => {
    const release = makeRelease({ downloadAvailable: false });
    const createdMs = new Date(release.createdAt).getTime();

    const html = renderToStaticMarkup(
      <Updates
        initialState={{
          latest: release,
          checking: false,
          nowMs: createdMs + 1000,
        }}
      />,
    );

    expect(html).toContain('data-testid="request-new-update-btn"');
    expect(html).toContain("click to request a newupdate");
    expect(html).toMatch(/data-testid="download-update-btn"[^>]*disabled=""/);
  });

  it("reveals click to request a newupdate and disables the download button when downloadFailed is true", () => {
    const release = makeRelease({ downloadAvailable: true });
    const createdMs = new Date(release.createdAt).getTime();

    const html = renderToStaticMarkup(
      <Updates
        initialState={{
          latest: release,
          checking: false,
          downloadFailed: true,
          installError: "HTTP 404 from server",
          nowMs: createdMs + 1000,
        }}
      />,
    );

    expect(html).toContain('data-testid="request-new-update-btn"');
    expect(html).toContain("click to request a newupdate");
    expect(html).toMatch(/data-testid="download-update-btn"[^>]*disabled=""/);
  });

  it("keeps click to request a newupdate hidden when only installError is set (e.g. permission_required) without downloadFailed", () => {
    const release = makeRelease({ downloadAvailable: true });
    const createdMs = new Date(release.createdAt).getTime();

    const html = renderToStaticMarkup(
      <Updates
        initialState={{
          latest: release,
          checking: false,
          downloadFailed: false,
          installError: "Allow HutaoTik to install unknown apps in Android settings, then tap Download again.",
          nowMs: createdMs + 1000,
        }}
      />,
    );

    expect(html).not.toContain("click to request a newupdate");
    expect(html).not.toMatch(/data-testid="download-update-btn"[^>]*disabled=""/);
  });

  it("renders AppUpdateDialogBody without removed Neon badge and shows 1-day notice only when enabled", () => {
    const defaultRelease = makeRelease();
    const createdMs = new Date(defaultRelease.createdAt).getTime();
    const defaultHtml = renderToStaticMarkup(
      <Dialog open={false}>
        <AppUpdateDialogBody
          release={defaultRelease}
          downloading={false}
          progressEvent={null}
          installError={null}
          nowMs={createdMs + 4 * 60 * 60 * 1000}
          onInstall={() => {}}
          onOpenInBrowser={() => {}}
          onDismiss={() => {}}
        />
      </Dialog>,
    );

    expect(defaultHtml).toContain("HutaoTik 2.0.0 is available");
    expect(defaultHtml).not.toContain("neon-update-badge");
    expect(defaultHtml).not.toContain('data-testid="dialog-update-expiration-notice"');

    const enabledHtml = renderToStaticMarkup(
      <Dialog open={false}>
        <AppUpdateDialogBody
          release={makeRelease({ showOneDayNotice: true })}
          downloading={false}
          progressEvent={null}
          installError={null}
          nowMs={createdMs + 4 * 60 * 60 * 1000}
          onInstall={() => {}}
          onOpenInBrowser={() => {}}
          onDismiss={() => {}}
        />
      </Dialog>,
    );

    expect(enabledHtml).toContain('data-testid="dialog-update-expiration-notice"');
    expect(enabledHtml).toContain("1 day");
    expect(enabledHtml).toContain("20h 0m remaining");
  });
});
