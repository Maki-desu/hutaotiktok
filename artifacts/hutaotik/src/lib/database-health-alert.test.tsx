import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DISCORD_DATABASE_INVITE_URL,
  dismissDatabaseInactiveBanner,
  evaluateStatusResponseActive,
  getDatabaseHealthAlertState,
  reportDatabaseHealth,
  resetDatabaseHealthAlertForTests,
  shouldDisplayDatabaseInactiveBanner,
  shouldShowOptDatabaseWarning,
} from "./database-health-alert";
import { DatabaseInactiveBannerContent } from "@/components/database-inactive-banner";
import type { DatabaseStatusResponse } from "./database-connection";

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => {
      map.clear();
    },
  };
}

describe("database-health-alert", () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", {
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      AndroidStorageBridge: {
        getNotificationStatus: () =>
          JSON.stringify({ granted: true, downloads: true, updates: true, announcements: true, sdkInt: 34 }),
        notifyCustomPush: vi.fn(),
      },
    });
    resetDatabaseHealthAlertForTests();
  });

  it("evaluates dbActive and unreachable status responses accurately", () => {
    const base: DatabaseStatusResponse = {
      mode: "connected",
      source: "env",
      maskedUrl: "postgresql://user:****@host/db",
      host: "host",
      databaseName: "db",
      connected: true,
      isUsingMockDb: false,
      canUndo: false,
      canRedo: false,
      previousSummary: null,
      redoSummary: null,
      lastAction: "initial",
      lastChangedAt: null,
      authMode: "env",
      authorized: false,
    };

    expect(evaluateStatusResponseActive({ ...base, dbActive: true, dbReachable: true })).toEqual({
      active: true,
      reason: null,
    });

    expect(
      evaluateStatusResponseActive({
        ...base,
        connected: false,
        dbActive: false,
        dbReachable: false,
        dbInactiveReason: "unreachable",
      }),
    ).toEqual({
      active: false,
      reason: "unreachable",
    });

    expect(
      evaluateStatusResponseActive({
        ...base,
        mode: "removed",
        connected: false,
        dbActive: false,
        dbInactiveReason: "removed",
      }),
    ).toEqual({
      active: false,
      reason: "removed",
    });
  });

  it("notifies once on inactive detection, respects cooldown, and resets when active again", () => {
    const t0 = 1_700_000_000_000;
    const first = reportDatabaseHealth({ active: false, reason: "unreachable", nowMs: t0 });
    expect(first.state.status).toBe("inactive");
    expect(first.pushedNotification).toBe(true);

    const second = reportDatabaseHealth({
      active: false,
      reason: "unreachable",
      nowMs: t0 + 60_000,
    });
    expect(second.pushedNotification).toBe(false);

    dismissDatabaseInactiveBanner();
    expect(getDatabaseHealthAlertState().dismissedBanner).toBe(true);

    // Recovering clears dismissal and resets notification state
    const recovered = reportDatabaseHealth({ active: true, nowMs: t0 + 120_000 });
    expect(recovered.state.status).toBe("active");
    expect(recovered.state.dismissedBanner).toBe(false);

    // Going inactive again immediately re-alerts and re-shows the banner
    const outageAgain = reportDatabaseHealth({
      active: false,
      reason: "unreachable",
      nowMs: t0 + 180_000,
    });
    expect(outageAgain.state.status).toBe("inactive");
    expect(outageAgain.state.dismissedBanner).toBe(false);
    expect(outageAgain.pushedNotification).toBe(true);
  });

  it("renders the inactive banner with Discord link and Connect New Database button", () => {
    const html = renderToStaticMarkup(
      <DatabaseInactiveBannerContent
        reason="unreachable"
        isOnDatabasePage={false}
        onOpenDatabasePage={() => {}}
        onDismiss={() => {}}
      />,
    );

    expect(html).toContain("database-inactive-banner");
    expect(html).toContain("Your database is no longer active");
    expect(html).toContain(DISCORD_DATABASE_INVITE_URL);
    expect(html).toContain("Join Discord for New DB");
    expect(html).toContain("Connect New Database");
    expect(html).toContain("updates and announcements from the admin");
  });

  it("keeps offline fallback and unreachable states quiet on global banners and OPT menu", () => {
    const fallbackState = reportDatabaseHealth({
      active: false,
      reason: "fallback",
      nowMs: 1_700_000_500_000,
    });
    expect(fallbackState.pushedNotification).toBe(false);
    expect(shouldDisplayDatabaseInactiveBanner(fallbackState.state, "/")).toBe(false);
    expect(shouldShowOptDatabaseWarning(fallbackState.state)).toBe(false);

    const unreachableState = {
      status: "inactive" as const,
      reason: "unreachable" as const,
      checkedAt: "2026-12-12T00:00:00.000Z",
      dismissedBanner: false,
    };
    expect(shouldDisplayDatabaseInactiveBanner(unreachableState, "/")).toBe(false);
    expect(shouldShowOptDatabaseWarning(unreachableState)).toBe(false);

    const removedState = {
      status: "inactive" as const,
      reason: "removed" as const,
      checkedAt: "2026-12-12T00:00:00.000Z",
      dismissedBanner: false,
    };
    expect(shouldDisplayDatabaseInactiveBanner(removedState, "/")).toBe(true);
    expect(shouldDisplayDatabaseInactiveBanner(removedState, "/admin")).toBe(false);
    expect(shouldShowOptDatabaseWarning(removedState)).toBe(true);
  });
});
