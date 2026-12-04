export const PERFORMANCE_MODES = ["auto", "high", "lite"] as const;

export type PerformanceMode = (typeof PERFORMANCE_MODES)[number];

export interface VisualEffectsPreferences {
  performanceMode: PerformanceMode;
  pressSheen: boolean;
  ambientGlow: boolean;
}

const STORAGE_KEY = "hutaotik-visual-effects-v1";
const CHANGE_EVENT = "hutaotik:visual-effects-changed";

const DEFAULT_PREFERENCES: VisualEffectsPreferences = {
  performanceMode: "auto",
  pressSheen: true,
  ambientGlow: true,
};

export function detectLowEndDevice(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  try {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      return true;
    }
    const nav = navigator as Navigator & { deviceMemory?: number };
    if (typeof nav.deviceMemory === "number" && nav.deviceMemory > 0 && nav.deviceMemory <= 4) {
      return true;
    }
    if (
      typeof nav.hardwareConcurrency === "number" &&
      nav.hardwareConcurrency > 0 &&
      nav.hardwareConcurrency <= 4
    ) {
      return true;
    }
  } catch {
    /* ignore restricted navigator properties */
  }
  return false;
}

export function resolveEffectivePerformance(mode: PerformanceMode): "high" | "lite" {
  if (mode === "lite") return "lite";
  if (mode === "high") return "high";
  return detectLowEndDevice() ? "lite" : "high";
}

export function loadVisualEffects(): VisualEffectsPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return { ...DEFAULT_PREFERENCES };
    }
    const candidate = parsed as Partial<VisualEffectsPreferences>;
    const performanceMode = PERFORMANCE_MODES.includes(candidate.performanceMode as PerformanceMode)
      ? (candidate.performanceMode as PerformanceMode)
      : DEFAULT_PREFERENCES.performanceMode;
    return {
      performanceMode,
      pressSheen:
        typeof candidate.pressSheen === "boolean"
          ? candidate.pressSheen
          : DEFAULT_PREFERENCES.pressSheen,
      ambientGlow:
        typeof candidate.ambientGlow === "boolean"
          ? candidate.ambientGlow
          : DEFAULT_PREFERENCES.ambientGlow,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function applyVisualEffects(prefs: VisualEffectsPreferences): void {
  if (typeof document === "undefined" || !document.documentElement) return;
  const root = document.documentElement;
  const effective = resolveEffectivePerformance(prefs.performanceMode);
  root.dataset.performanceMode = prefs.performanceMode;
  root.dataset.effectivePerformance = effective;
  root.dataset.pressSheen = prefs.pressSheen && effective !== "lite" ? "on" : "off";
  root.dataset.ambientGlow = prefs.ambientGlow ? "on" : "off";
}

export function saveVisualEffects(prefs: VisualEffectsPreferences): VisualEffectsPreferences {
  const normalized: VisualEffectsPreferences = {
    performanceMode: PERFORMANCE_MODES.includes(prefs.performanceMode)
      ? prefs.performanceMode
      : "auto",
    pressSheen: Boolean(prefs.pressSheen),
    ambientGlow: Boolean(prefs.ambientGlow),
  };
  applyVisualEffects(normalized);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    /* ignore storage quota errors */
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(
      new CustomEvent<VisualEffectsPreferences>(CHANGE_EVENT, { detail: normalized }),
    );
  }
  return normalized;
}

export function onVisualEffectsChanged(
  listener: (prefs: VisualEffectsPreferences) => void,
): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  const handler = (event: Event) => {
    if (event instanceof CustomEvent && event.detail) {
      listener(event.detail as VisualEffectsPreferences);
    } else {
      listener(loadVisualEffects());
    }
  };
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
}

const SHEEN_TARGET_SELECTOR =
  "button, [role='button'], [role='combobox'], [role='menuitem'], [role='option'], summary, .interactive-card";
const SHEEN_ACTIVE_CLASS = "tap-sheen-active";

let interactivePolishInstalled = false;

/**
 * Lightweight event-delegated tactile press sheen.
 * Runs only on pointerdown (zero continuous mousemove listeners, zero DOM allocations).
 */
export function installInteractivePolish(): void {
  if (interactivePolishInstalled) return;
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof document.addEventListener !== "function"
  ) {
    return;
  }
  interactivePolishInstalled = true;

  const timers = new WeakMap<HTMLElement, number>();

  document.addEventListener(
    "pointerdown",
    (event: PointerEvent) => {
      const root = document.documentElement;
      if (!root || root.dataset.pressSheen === "off" || root.dataset.effectivePerformance === "lite") {
        return;
      }
      const target =
        event.target instanceof Element ? event.target.closest(SHEEN_TARGET_SELECTOR) : null;
      if (!(target instanceof HTMLElement)) return;
      if (target.matches(":disabled, [aria-disabled='true']")) return;

      const rect = target.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const relX = Math.round(((event.clientX - rect.left) / rect.width) * 100);
      const relY = Math.round(((event.clientY - rect.top) / rect.height) * 100);
      target.style.setProperty("--tap-x", `${relX}%`);
      target.style.setProperty("--tap-y", `${relY}%`);

      const prev = timers.get(target);
      if (prev !== undefined) window.clearTimeout(prev);

      target.classList.remove(SHEEN_ACTIVE_CLASS);
      target.classList.add(SHEEN_ACTIVE_CLASS);

      timers.set(
        target,
        window.setTimeout(() => {
          target.classList.remove(SHEEN_ACTIVE_CLASS);
          timers.delete(target);
        }, 420),
      );
    },
    { passive: true, capture: true },
  );
}
