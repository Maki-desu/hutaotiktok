import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyScrollReveal,
  loadScrollRevealEnabled,
  onScrollRevealChanged,
  resolveScrollRevealDirection,
  saveScrollRevealEnabled,
  SCROLL_REVEAL_FROM_BOTTOM_CLASS,
  SCROLL_REVEAL_FROM_TOP_CLASS,
} from "./scroll-reveal";

const INDEX_CSS_PATH = path.resolve(import.meta.dirname, "../index.css");

describe("scroll-reveal preference and helpers", () => {
  const store = new Map<string, string>();
  const dataset: Record<string, string | undefined> = {};
  const target = new EventTarget();

  beforeEach(() => {
    store.clear();
    for (const key of Object.keys(dataset)) {
      delete dataset[key];
    }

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
    vi.stubGlobal("document", {
      documentElement: { dataset },
    });
    vi.stubGlobal("window", {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to enabled when no preference is stored", () => {
    expect(loadScrollRevealEnabled()).toBe(true);
    applyScrollReveal(loadScrollRevealEnabled());
    expect(dataset.scrollReveal).toBe("on");
  });

  it("persists enabled/disabled state, updates html dataset, and notifies listeners", () => {
    const events: boolean[] = [];
    const unsubscribe = onScrollRevealChanged((enabled) => events.push(enabled));

    saveScrollRevealEnabled(false);
    expect(loadScrollRevealEnabled()).toBe(false);
    expect(dataset.scrollReveal).toBe("off");
    expect(events).toEqual([false]);

    saveScrollRevealEnabled(true);
    expect(loadScrollRevealEnabled()).toBe(true);
    expect(dataset.scrollReveal).toBe("on");
    expect(events).toEqual([false, true]);

    unsubscribe();
  });

  it("resolves bidirectional entry direction based on item position in viewport", () => {
    // Viewport 0..800
    // Entering from bottom while scrolling down
    expect(resolveScrollRevealDirection(740, 820, 0, 800)).toBe("bottom");
    // Entering from top while scrolling up
    expect(resolveScrollRevealDirection(-20, 60, 0, 800)).toBe("top");
    // Inner scroll container 120..520
    expect(resolveScrollRevealDirection(470, 530, 120, 520)).toBe("bottom");
    expect(resolveScrollRevealDirection(100, 160, 120, 520)).toBe("top");
  });
});

describe("scroll-reveal CSS rules", () => {
  const css = readFileSync(INDEX_CSS_PATH, "utf8");

  it("defines compositor-only scale+fade bidirectional keyframes and classes", () => {
    expect(css).toContain("@keyframes scroll-reveal-enter-up");
    expect(css).toContain("@keyframes scroll-reveal-enter-down");
    expect(css).toContain(`.${SCROLL_REVEAL_FROM_BOTTOM_CLASS}`);
    expect(css).toContain(`.${SCROLL_REVEAL_FROM_TOP_CLASS}`);
    expect(css).toContain(':root[data-scroll-reveal="off"]');
  });
});
