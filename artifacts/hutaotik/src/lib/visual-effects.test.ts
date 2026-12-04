import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyVisualEffects,
  loadVisualEffects,
  onVisualEffectsChanged,
  resolveEffectivePerformance,
  saveVisualEffects,
} from "./visual-effects";
import { UI_STYLES, UI_STYLE_OPTIONS, isUiStyle, loadUiStyle, saveUiStyle } from "./ui-style";
import { DROPDOWN_ANIMATIONS, DROPDOWN_ANIMATION_OPTIONS } from "./dropdown-animations";
import { SCREEN_TRANSITIONS, SCREEN_TRANSITION_OPTIONS } from "./screen-transitions";

describe("visual effects, UI styles & animation registries", () => {
  const storage = new Map<string, string>();
  const dataset: Record<string, string | undefined> = {};
  const target = new EventTarget();
  let lowEnd = false;

  beforeEach(() => {
    storage.clear();
    for (const key of Object.keys(dataset)) delete dataset[key];
    lowEnd = false;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    vi.stubGlobal("document", { documentElement: { dataset } });
    vi.stubGlobal("navigator", {
      get hardwareConcurrency() {
        return lowEnd ? 2 : 8;
      },
      get deviceMemory() {
        return lowEnd ? 2 : 8;
      },
    });
    vi.stubGlobal("window", {
      matchMedia: () => ({ matches: false }),
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to auto performance with sheen and ambient glow enabled", () => {
    expect(loadVisualEffects()).toEqual({
      performanceMode: "auto",
      pressSheen: true,
      ambientGlow: true,
    });
  });

  it("auto mode resolves to lite on low-end devices and disables tap sheen", () => {
    lowEnd = true;
    expect(resolveEffectivePerformance("auto")).toBe("lite");
    applyVisualEffects(loadVisualEffects());
    expect(dataset.effectivePerformance).toBe("lite");
    expect(dataset.pressSheen).toBe("off");

    lowEnd = false;
    expect(resolveEffectivePerformance("auto")).toBe("high");
    expect(resolveEffectivePerformance("lite")).toBe("lite");
    expect(resolveEffectivePerformance("high")).toBe("high");
  });

  it("persists preferences, updates root dataset and notifies listeners", () => {
    const received: string[] = [];
    const unsub = onVisualEffectsChanged((prefs) => received.push(prefs.performanceMode));

    saveVisualEffects({ performanceMode: "lite", pressSheen: true, ambientGlow: false });
    expect(dataset.performanceMode).toBe("lite");
    expect(dataset.effectivePerformance).toBe("lite");
    expect(dataset.ambientGlow).toBe("off");
    expect(loadVisualEffects()).toEqual({
      performanceMode: "lite",
      pressSheen: true,
      ambientGlow: false,
    });

    saveVisualEffects({ performanceMode: "high", pressSheen: true, ambientGlow: true });
    expect(dataset.pressSheen).toBe("on");
    unsub();
    expect(received).toEqual(["lite", "high"]);
  });

  it("recovers from corrupted stored preferences", () => {
    storage.set("hutaotik-visual-effects-v1", "{not json");
    expect(loadVisualEffects().performanceMode).toBe("auto");
    storage.set("hutaotik-visual-effects-v1", JSON.stringify({ performanceMode: "turbo", pressSheen: "yes" }));
    expect(loadVisualEffects()).toEqual({ performanceMode: "auto", pressSheen: true, ambientGlow: true });
  });

  it("exposes metadata for every UI style, dropdown animation and screen transition", () => {
    expect(UI_STYLE_OPTIONS.map((o) => o.id).sort()).toEqual([...UI_STYLES].sort());
    expect(DROPDOWN_ANIMATION_OPTIONS.map((o) => o.id).sort()).toEqual([...DROPDOWN_ANIMATIONS].sort());
    expect(SCREEN_TRANSITION_OPTIONS.map((o) => o.id).sort()).toEqual([...SCREEN_TRANSITIONS].sort());

    for (const style of UI_STYLES) {
      expect(isUiStyle(style)).toBe(true);
      saveUiStyle(style);
      expect(dataset.uiStyle).toBe(style);
      expect(loadUiStyle()).toBe(style);
    }
    expect(isUiStyle("glassmorphism-9000")).toBe(false);
  });

  it("ships CSS rules for every style, animation, transition and low-end override", () => {
    const css = readFileSync(resolve(import.meta.dirname, "../index.css"), "utf8");

    for (const style of UI_STYLES.filter((s) => s !== "normal")) {
      expect(css).toContain(`[data-ui-style="${style}"]`);
    }
    for (const anim of DROPDOWN_ANIMATIONS) {
      expect(css).toContain(`[data-dropdown-animation="${anim}"]`);
    }
    for (const transition of SCREEN_TRANSITIONS.filter((t) => t !== "none")) {
      expect(css).toContain(`.screen-transition--${transition}`);
    }
    expect(css).toContain('[data-effective-performance="lite"]');
    expect(css).toContain(".tap-sheen-active");

    // Liquid Glass orbs must stay cheap: no per-orb filter:blur() GPU shader or idle drift invalidating backdrop-filter.
    const orbBlock = css.match(/\.liquid-glass-orb\s*\{[^}]*\}/);
    expect(orbBlock?.[0] ?? "").not.toMatch(/filter:\s*blur/);
    expect(css).not.toMatch(/liquid-orb-drift-/);

    // High-Quality mode must avoid scroll-blocking background-attachment:fixed and full-screen luminosity blend readbacks.
    expect(css).not.toMatch(/background-attachment:\s*fixed/);
    expect(css).not.toMatch(/mix-blend-mode:\s*luminosity/);

    // Dropdown keyframes must not use filter (it disables backdrop-filter on Chromium).
    const smoothIn = css.match(/@keyframes dropdown-smooth-in\s*\{[\s\S]*?\n\}/);
    expect(smoothIn?.[0] ?? "").not.toMatch(/filter:/);
  });
});
