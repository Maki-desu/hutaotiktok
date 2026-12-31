import { useEffect, useState } from "react";
import { applyBounceAnimation, loadBounceAnimationEnabled } from "@/lib/bounce-animation";
import { applyFontStyle, loadFontStyle } from "@/lib/font-style";
import { applyScrollReveal, loadScrollRevealEnabled } from "@/lib/scroll-reveal";
import {
  applyThemeCustomization,
  loadThemeCustomization,
} from "@/lib/theme-customization";
import { loadUiStyle, saveUiStyle } from "@/lib/ui-style";
import { applyVisualEffects, loadVisualEffects } from "@/lib/visual-effects";
import {
  loadDropdownAnimation,
  loadDropdownSpeed,
  saveDropdownAnimation,
  saveDropdownSpeed,
} from "@/lib/dropdown-animations";

export type SimpleModePolarity = "dark" | "light";

export interface SimpleModeState {
  enabled: boolean;
  polarity: SimpleModePolarity;
  /** "monochrome" for pure Black & White / White & Black, or a #rrggbb accent color. */
  accent: string;
}

export interface SimpleModeAccentPreset {
  id: string;
  label: string;
  value: string;
  /** Visual swatch color on dark and light polarities */
  swatchDark: string;
  swatchLight: string;
}

export const SIMPLE_MODE_STORAGE_KEY = "taotik-simple-mode-v1";
export const SIMPLE_MODE_CHANGED_EVENT = "taotik:simple-mode-changed";

export const DEFAULT_SIMPLE_MODE_STATE: SimpleModeState = {
  enabled: false,
  polarity: "dark",
  accent: "monochrome",
};

export const SIMPLE_MODE_ACCENT_PRESETS: readonly SimpleModeAccentPreset[] = [
  {
    id: "monochrome",
    label: "Mono",
    value: "monochrome",
    swatchDark: "#fafafa",
    swatchLight: "#09090b",
  },
  {
    id: "blue",
    label: "Blue",
    value: "#2563eb",
    swatchDark: "#3b82f6",
    swatchLight: "#2563eb",
  },
  {
    id: "emerald",
    label: "Green",
    value: "#059669",
    swatchDark: "#10b981",
    swatchLight: "#059669",
  },
  {
    id: "rose",
    label: "Rose",
    value: "#e11d48",
    swatchDark: "#f43f5e",
    swatchLight: "#e11d48",
  },
  {
    id: "amber",
    label: "Amber",
    value: "#d97706",
    swatchDark: "#f59e0b",
    swatchLight: "#d97706",
  },
  {
    id: "violet",
    label: "Violet",
    value: "#7c3aed",
    swatchDark: "#8b5cf6",
    swatchLight: "#7c3aed",
  },
] as const;

const SIMPLE_MODE_CSS_KEYS = [
  "--background",
  "--foreground",
  "--card",
  "--card-foreground",
  "--card-border",
  "--popover",
  "--popover-foreground",
  "--popover-border",
  "--primary",
  "--primary-foreground",
  "--secondary",
  "--secondary-foreground",
  "--muted",
  "--muted-foreground",
  "--accent",
  "--accent-foreground",
  "--border",
  "--input",
  "--ring",
  "--sidebar",
  "--sidebar-foreground",
  "--sidebar-border",
  "--sidebar-primary",
  "--sidebar-primary-foreground",
  "--sidebar-accent",
  "--sidebar-accent-foreground",
  "--sidebar-ring",
  "--chart-1",
  "--app-surface-gradient",
  "--theme-gradient-end",
  "--destructive",
  "--destructive-foreground",
] as const;

function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

function hexToHslTuple(hex: string): { h: number; s: number; l: number; value: string } {
  const red = parseInt(hex.slice(1, 3), 16) / 255;
  const green = parseInt(hex.slice(3, 5), 16) / 255;
  const blue = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  let hue = 0;

  if (delta !== 0) {
    if (max === red) hue = ((green - blue) / delta) % 6;
    else if (max === green) hue = (blue - red) / delta + 2;
    else hue = (red - green) / delta + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }

  const lightness = (max + min) / 2;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
  const h = Math.round(hue);
  const s = Math.round(saturation * 100);
  const l = Math.round(lightness * 100);
  return { h, s, l, value: `${h} ${s}% ${l}%` };
}

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const [r, g, b] = channels.map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function normalizeSimpleModeState(
  raw: Partial<SimpleModeState> | null | undefined,
): SimpleModeState {
  const enabled = typeof raw?.enabled === "boolean" ? raw.enabled : false;
  const polarity: SimpleModePolarity = raw?.polarity === "light" ? "light" : "dark";
  const accentRaw = typeof raw?.accent === "string" ? raw.accent.trim().toLowerCase() : "";
  const accent = isHexColor(accentRaw) ? accentRaw : "monochrome";
  return { enabled, polarity, accent };
}

export function resolveSimpleModeAccentHex(state: SimpleModeState): string {
  if (isHexColor(state.accent)) {
    return state.accent;
  }
  return state.polarity === "light" ? "#09090b" : "#fafafa";
}

export function resolveSimpleModeTokens(state: SimpleModeState): Record<string, string> {
  const isLight = state.polarity === "light";

  let primary: string;
  let primaryForeground: string;
  if (state.accent === "monochrome" || !isHexColor(state.accent)) {
    primary = isLight ? "240 10% 6%" : "0 0% 98%";
    primaryForeground = isLight ? "0 0% 98%" : "240 10% 6%";
  } else {
    const hsl = hexToHslTuple(state.accent);
    // Lift very dark custom colors slightly in dark mode so buttons & links stay readable.
    const adjustedL =
      !isLight && hsl.l < 42 ? 56 : isLight && hsl.l > 68 ? 40 : hsl.l;
    primary = `${hsl.h} ${hsl.s}% ${adjustedL}%`;
    const effectiveLum = relativeLuminance(state.accent);
    primaryForeground =
      !isLight && adjustedL >= 62
        ? "240 10% 6%"
        : effectiveLum > 0.36
          ? "240 10% 6%"
          : "0 0% 98%";
  }

  if (isLight) {
    return {
      "--background": "0 0% 100%",
      "--foreground": "240 10% 6%",
      "--card": "0 0% 98.5%",
      "--card-foreground": "240 10% 6%",
      "--card-border": "240 6% 88%",
      "--popover": "0 0% 100%",
      "--popover-foreground": "240 10% 6%",
      "--popover-border": "240 6% 86%",
      "--primary": primary,
      "--primary-foreground": primaryForeground,
      "--secondary": "240 5% 94%",
      "--secondary-foreground": "240 8% 12%",
      "--muted": "240 5% 95%",
      "--muted-foreground": "240 4% 38%",
      "--accent": "240 5% 92%",
      "--accent-foreground": "240 10% 6%",
      "--border": "240 6% 86%",
      "--input": "240 6% 82%",
      "--ring": primary,
      "--sidebar": "0 0% 98.5%",
      "--sidebar-foreground": "240 10% 6%",
      "--sidebar-border": "240 6% 88%",
      "--sidebar-primary": primary,
      "--sidebar-primary-foreground": primaryForeground,
      "--sidebar-accent": "240 5% 93%",
      "--sidebar-accent-foreground": "240 10% 6%",
      "--sidebar-ring": primary,
      "--chart-1": primary,
      "--destructive": "0 72% 46%",
      "--destructive-foreground": "0 0% 98%",
    };
  }

  return {
    "--background": "0 0% 4%",
    "--foreground": "0 0% 96%",
    "--card": "0 0% 7.5%",
    "--card-foreground": "0 0% 96%",
    "--card-border": "0 0% 17%",
    "--popover": "0 0% 7.5%",
    "--popover-foreground": "0 0% 96%",
    "--popover-border": "0 0% 18%",
    "--primary": primary,
    "--primary-foreground": primaryForeground,
    "--secondary": "0 0% 12%",
    "--secondary-foreground": "0 0% 94%",
    "--muted": "0 0% 11%",
    "--muted-foreground": "0 0% 64%",
    "--accent": "0 0% 14%",
    "--accent-foreground": "0 0% 96%",
    "--border": "0 0% 18%",
    "--input": "0 0% 21%",
    "--ring": primary,
    "--sidebar": "0 0% 5.5%",
    "--sidebar-foreground": "0 0% 96%",
    "--sidebar-border": "0 0% 16%",
    "--sidebar-primary": primary,
    "--sidebar-primary-foreground": primaryForeground,
    "--sidebar-accent": "0 0% 12%",
    "--sidebar-accent-foreground": "0 0% 96%",
    "--sidebar-ring": primary,
    "--chart-1": primary,
    "--destructive": "0 72% 58%",
    "--destructive-foreground": "0 0% 98%",
  };
}

export function loadSimpleModeState(): SimpleModeState {
  if (typeof localStorage === "undefined") {
    return { ...DEFAULT_SIMPLE_MODE_STATE };
  }
  try {
    const raw = localStorage.getItem(SIMPLE_MODE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SIMPLE_MODE_STATE };
    return normalizeSimpleModeState(JSON.parse(raw) as Partial<SimpleModeState>);
  } catch {
    return { ...DEFAULT_SIMPLE_MODE_STATE };
  }
}

export function applySimpleMode(
  state: SimpleModeState,
  options?: { restoreCustomOnDisable?: boolean },
): void {
  if (typeof document === "undefined" || !document.documentElement) return;
  const root = document.documentElement;
  const normalized = normalizeSimpleModeState(state);

  if (normalized.enabled) {
    root.dataset.simpleMode = "on";
    root.dataset.simplePolarity = normalized.polarity;
    root.dataset.themeTone = normalized.polarity;
    root.dataset.uiStyle = "minimal";
    root.dataset.bounceAnimation = "off";
    root.dataset.scrollReveal = "off";
    root.dataset.ambientGlow = "off";
    root.dataset.pressSheen = "off";
    root.dataset.dropdownAnimation = "none";

    if (normalized.polarity === "light") {
      root.classList.add("light");
      root.classList.remove("dark");
      root.style.colorScheme = "light";
    } else {
      root.classList.add("dark");
      root.classList.remove("light");
      root.style.colorScheme = "dark";
    }

    root.classList.remove("theme-transition");
    root.style.removeProperty("--app-surface-gradient");
    root.style.removeProperty("--theme-gradient-end");

    const tokens = resolveSimpleModeTokens(normalized);
    for (const [key, value] of Object.entries(tokens)) {
      root.style.setProperty(key, value);
    }
    return;
  }

  const wasSimpleMode = root.dataset.simpleMode === "on";
  delete root.dataset.simpleMode;
  delete root.dataset.simplePolarity;
  root.classList.add("dark");
  root.classList.remove("light");
  root.style.colorScheme = "dark";

  for (const key of SIMPLE_MODE_CSS_KEYS) {
    root.style.removeProperty(key);
  }
  delete root.dataset.themeTone;

  if (wasSimpleMode || options?.restoreCustomOnDisable) {
    try {
      const savedTheme = loadThemeCustomization();
      if (savedTheme) {
        applyThemeCustomization(savedTheme);
        root.classList.remove("theme-transition");
      }
      saveUiStyle(loadUiStyle());
      applyFontStyle(loadFontStyle());
      applyBounceAnimation(loadBounceAnimationEnabled());
      applyScrollReveal(loadScrollRevealEnabled());
      applyVisualEffects(loadVisualEffects());
      saveDropdownAnimation(loadDropdownAnimation());
      saveDropdownSpeed(loadDropdownSpeed());
    } catch {
      /* ignore restore failures in constrained environments */
    }
  }
}

export function saveSimpleModeState(patch: Partial<SimpleModeState>): SimpleModeState {
  const next = normalizeSimpleModeState({
    ...loadSimpleModeState(),
    ...patch,
  });

  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(SIMPLE_MODE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore restricted storage */
    }
  }

  applySimpleMode(next, { restoreCustomOnDisable: patch.enabled === false });

  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(new CustomEvent(SIMPLE_MODE_CHANGED_EVENT, { detail: next }));
    } catch {
      /* ignore */
    }
  }

  return next;
}

export function onSimpleModeChanged(listener: (state: SimpleModeState) => void): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  const handler = (event: Event) => {
    const custom = event as CustomEvent<SimpleModeState>;
    listener(normalizeSimpleModeState(custom.detail ?? loadSimpleModeState()));
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === SIMPLE_MODE_STORAGE_KEY) {
      const next = loadSimpleModeState();
      applySimpleMode(next, { restoreCustomOnDisable: !next.enabled });
      listener(next);
    }
  };
  window.addEventListener(SIMPLE_MODE_CHANGED_EVENT, handler);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(SIMPLE_MODE_CHANGED_EVENT, handler);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSimpleMode(): SimpleModeState {
  const [state, setState] = useState<SimpleModeState>(() => loadSimpleModeState());

  useEffect(() => {
    return onSimpleModeChanged(setState);
  }, []);

  return state;
}

export function getSimpleModeAccentLabel(accent: string): string {
  const normalized = accent.trim().toLowerCase();
  if (normalized === "monochrome" || !isHexColor(normalized)) return "Mono";
  const preset = SIMPLE_MODE_ACCENT_PRESETS.find((p) => p.value.toLowerCase() === normalized);
  return preset ? preset.label : normalized.toUpperCase();
}
