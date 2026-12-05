import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyTapEffect,
  buildTapBurstParticles,
  DEFAULT_TAP_EFFECT,
  getTapEffectOption,
  isTapEffectId,
  loadTapEffect,
  onTapEffectChanged,
  saveTapEffect,
  TAP_EFFECT_IDS,
  TAP_EFFECT_OPTIONS,
  TAP_EFFECT_STORAGE_KEY,
} from "./tap-effects";

describe("tap-effects", () => {
  const storage = new Map<string, string>();
  const dataset: Record<string, string | undefined> = {};
  const target = new EventTarget();

  beforeEach(() => {
    storage.clear();
    for (const key of Object.keys(dataset)) delete dataset[key];
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    vi.stubGlobal("document", { documentElement: { dataset } });
    vi.stubGlobal("window", {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to ember sparks and validates effect IDs cleanly", () => {
    expect(DEFAULT_TAP_EFFECT).toBe("ember");
    expect(loadTapEffect()).toBe("ember");
    expect(TAP_EFFECT_OPTIONS.map((o) => o.id)).toEqual([...TAP_EFFECT_IDS]);

    storage.set(TAP_EFFECT_STORAGE_KEY, "invalid-fx");
    expect(loadTapEffect()).toBe("ember");
    expect(isTapEffectId("ember")).toBe(true);
    expect(isTapEffectId("azure")).toBe(true);
    expect(isTapEffectId("butterfly")).toBe(true);
    expect(isTapEffectId("sakura")).toBe(true);
    expect(isTapEffectId("sparkles")).toBe(true);
    expect(isTapEffectId("ripple")).toBe(true);
    expect(isTapEffectId("off")).toBe(true);
    expect(isTapEffectId("fireworks-99")).toBe(false);
  });

  it("persists selections, updates root dataset, and broadcasts changes", () => {
    const received: string[] = [];
    const unsubscribe = onTapEffectChanged((id) => received.push(id));

    for (const id of TAP_EFFECT_IDS) {
      const option = saveTapEffect(id);
      expect(option.id).toBe(id);
      expect(dataset.tapEffect).toBe(id);
      expect(loadTapEffect()).toBe(id);
      expect(getTapEffectOption(id).name).toBeTruthy();
    }

    unsubscribe();
    expect(received).toEqual([...TAP_EFFECT_IDS]);
    applyTapEffect("sakura");
    expect(dataset.tapEffect).toBe("sakura");
  });

  it("builds reduced particle budgets in lite mode and zero particles for ripple/off", () => {
    expect(buildTapBurstParticles("off", false)).toEqual([]);
    expect(buildTapBurstParticles("ripple", false)).toEqual([]);

    const emberHigh = buildTapBurstParticles("ember", false, 3);
    const emberLite = buildTapBurstParticles("ember", true, 3);
    expect(emberHigh.length).toBe(7);
    expect(emberLite.length).toBe(4);
    expect(emberHigh.every((p) => p.shape === "spark")).toBe(true);

    const butterflies = buildTapBurstParticles("butterfly", false, 2);
    expect(butterflies.length).toBe(5);
    expect(butterflies.every((p) => p.shape === "butterfly")).toBe(true);

    const sakura = buildTapBurstParticles("sakura", false, 5);
    expect(sakura.length).toBe(7);
    expect(sakura.every((p) => p.shape === "petal")).toBe(true);

    const azureHigh = buildTapBurstParticles("azure", false, 4);
    const azureLite = buildTapBurstParticles("azure", true, 4);
    expect(azureHigh.length).toBe(7);
    expect(azureLite.length).toBe(4);
    expect(azureHigh.every((p) => p.shape === "droplet")).toBe(true);

    const sparkles = buildTapBurstParticles("sparkles", false, 7);
    expect(sparkles.length).toBe(7);
    expect(sparkles.every((p) => p.shape === "star")).toBe(true);
  });

  it("ships GPU-composited tap-only CSS without drag trail rules", () => {
    const css = readFileSync(resolve(import.meta.dirname, "../index.css"), "utf8");
    expect(css).toContain(".tap-fx-layer");
    expect(css).not.toContain(".tap-fx-trail-canvas");
    expect(css).toContain(".tap-fx-ring");
    expect(css).toContain(".tap-fx-burst--azure .tap-fx-ring");
    expect(css).toContain(".tap-fx-particle");
    expect(css).toContain(".tap-fx-particle--droplet");
    expect(css).toContain("@keyframes tap-fx-ring-out");
    expect(css).toContain("@keyframes tap-fx-particle-fly");
  });
});
