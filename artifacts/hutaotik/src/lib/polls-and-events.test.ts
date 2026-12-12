import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildAdminAuthHeaders,
  calculateOptionPercent,
  getOrCreatePollVoterId,
  getPollStatusBadge,
} from "./polls";
import { formatCountdownLabel, isEventBannerActiveNow } from "./event-banner";
import {
  hasCompletedOnboarding,
  markOnboardingCompleted,
  onOnboardingReplayRequested,
  requestOnboardingReplay,
  resetOnboarding,
} from "./onboarding";

describe("polls, scheduled event banner, and onboarding logic", () => {
  const store = new Map<string, string>();
  const target = new EventTarget();

  beforeEach(() => {
    store.clear();
    const storageMock = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => store.clear(),
    };
    vi.stubGlobal("localStorage", storageMock);
    vi.stubGlobal("window", {
      localStorage: storageMock,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("computes poll percentages, voter IDs, and scheduled/live/ended status", () => {
    expect(calculateOptionPercent(3, 4)).toBe(75);
    expect(calculateOptionPercent(0, 0)).toBe(0);

    const id1 = getOrCreatePollVoterId();
    const id2 = getOrCreatePollVoterId();
    expect(id1).toBe(id2);
    expect(id1.startsWith("voter_")).toBe(true);

    const now = Date.parse("2026-12-11T12:00:00.000Z");
    expect(getPollStatusBadge({ isActive: false, startsAt: null, endsAt: null }, now).state).toBe("off");
    expect(
      getPollStatusBadge({ isActive: true, startsAt: "2026-12-12T00:00:00.000Z", endsAt: null }, now).state,
    ).toBe("scheduled");
    expect(
      getPollStatusBadge({ isActive: true, startsAt: null, endsAt: "2026-12-11T11:00:00.000Z" }, now).state,
    ).toBe("ended");
    expect(
      getPollStatusBadge({ isActive: true, startsAt: "2026-12-11T10:00:00.000Z", endsAt: "2026-12-12T00:00:00.000Z" }, now).state,
    ).toBe("live");
  });

  it("handles scheduled countdown formatting and auto-expiry", () => {
    expect(formatCountdownLabel(45_000)).toBe("45s");
    expect(formatCountdownLabel(185_000)).toBe("3m 05s");
    expect(formatCountdownLabel(3_665_000)).toBe("1h 1m 05s");
    expect(formatCountdownLabel(90_000_000)).toBe("1d 1h 0m");

    const now = Date.parse("2026-12-11T12:00:00.000Z");
    const activeBanner = {
      id: "b1",
      enabled: true,
      title: "YouTube fix rolling out in 30m",
      message: "Stay tuned",
      tone: "maintenance" as const,
      startsAt: null,
      endsAt: "2026-12-11T12:30:00.000Z",
      updatedAt: "2026-12-11T11:55:00.000Z",
    };
    expect(isEventBannerActiveNow(activeBanner, now)).toBe(true);
    expect(isEventBannerActiveNow(activeBanner, Date.parse("2026-12-11T12:30:01.000Z"))).toBe(false);
  });

  it("tracks first-time onboarding completion and replay triggers", () => {
    expect(hasCompletedOnboarding()).toBe(false);
    markOnboardingCompleted();
    expect(hasCompletedOnboarding()).toBe(true);

    let replayed = 0;
    const unsub = onOnboardingReplayRequested(() => {
      replayed += 1;
    });
    requestOnboardingReplay();
    expect(replayed).toBe(1);

    resetOnboarding();
    expect(hasCompletedOnboarding()).toBe(false);
    unsub();
  });

  it("builds admin auth headers for both x-admin-token and embedded x-admin-key", () => {
    expect(buildAdminAuthHeaders("tok_abc123", false)).toEqual({
      "x-admin-token": "tok_abc123",
    });
    expect(buildAdminAuthHeaders({ "x-admin-key": "embedded-secret-key" }, true)).toEqual({
      "Content-Type": "application/json",
      "x-admin-key": "embedded-secret-key",
    });
    expect(buildAdminAuthHeaders("", false)).toEqual({});
  });
});
