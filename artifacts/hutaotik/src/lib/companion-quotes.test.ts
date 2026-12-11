import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMPANION_CHARACTER_IDS } from "./companion-character";
import {
  CHARACTER_TAP_QUOTES,
  emitMascotReaction,
  loadCompanionReactionsEnabled,
  onCompanionReactionsChanged,
  onMascotReaction,
  pickCompanionQuote,
  saveCompanionReactionsEnabled,
} from "./companion-quotes";

describe("companion-quotes", () => {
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

  it("provides tap quotes for every active companion character (all 26)", () => {
    const activeIds = COMPANION_CHARACTER_IDS.filter((id) => id !== "off");
    expect(activeIds.length).toBeGreaterThanOrEqual(26);
    for (const id of activeIds) {
      expect(CHARACTER_TAP_QUOTES[id]?.length ?? 0).toBeGreaterThanOrEqual(2);
      expect(pickCompanionQuote(id, "tap", 1).length).toBeGreaterThan(5);
      expect(pickCompanionQuote(id, "download_complete", 2).length).toBeGreaterThan(5);
    }
    expect(pickCompanionQuote("off", "tap")).toBe("");
  });

  it("persists reactions on/off toggle and suppresses cheers when muted", () => {
    expect(loadCompanionReactionsEnabled()).toBe(true);
    const toggles: boolean[] = [];
    const unsubToggle = onCompanionReactionsChanged((v) => toggles.push(v));

    const reactions: string[] = [];
    const unsubReaction = onMascotReaction((detail) => reactions.push(detail.trigger));

    emitMascotReaction("download_complete");
    expect(reactions).toEqual(["download_complete"]);

    saveCompanionReactionsEnabled(false);
    expect(loadCompanionReactionsEnabled()).toBe(false);
    expect(toggles).toEqual([false]);

    emitMascotReaction("download_complete");
    expect(reactions).toEqual(["download_complete"]);

    unsubToggle();
    unsubReaction();
  });
});
