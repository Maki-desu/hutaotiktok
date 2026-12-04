export const UI_STYLES = [
  "normal",
  "liquid-glass",
  "soft-glow",
  "minimal",
  "cyber-neon",
  "velvet-matte",
  "frosted-aurora",
] as const;

export type UiStyle = (typeof UI_STYLES)[number];

export interface UiStyleMeta {
  id: UiStyle;
  label: string;
  shortLabel: string;
  tagline: string;
}

export const UI_STYLE_OPTIONS: readonly UiStyleMeta[] = [
  {
    id: "normal",
    label: "Normal — Elevated Dark",
    shortLabel: "Normal",
    tagline: "Balanced modern depth with crisp subtle borders",
  },
  {
    id: "liquid-glass",
    label: "Liquid Glass — iOS Frosted Crystal",
    shortLabel: "Liquid Glass",
    tagline: "Milky frosted glass tiles with high-contrast text",
  },
  {
    id: "soft-glow",
    label: "Soft Glow — Ambient Halo",
    shortLabel: "Soft Glow",
    tagline: "Warm accent aura around cards, menus, and controls",
  },
  {
    id: "minimal",
    label: "Minimal — Clean Matte",
    shortLabel: "Minimal",
    tagline: "Zero-clutter flat surfaces and sharp hairline borders",
  },
  {
    id: "cyber-neon",
    label: "Cyber Neon — Electric Edge",
    shortLabel: "Cyber Neon",
    tagline: "Crisp neon rim lighting and futuristic tech panels",
  },
  {
    id: "velvet-matte",
    label: "Velvet Clay — Soft Tactile",
    shortLabel: "Velvet Clay",
    tagline: "Cushioned soft-bevel cards and recessed input wells",
  },
  {
    id: "frosted-aurora",
    label: "Aurora Prism — Northern Mesh",
    shortLabel: "Aurora Prism",
    tagline: "Silky multi-tone aurora wash with pearlescent rims",
  },
] as const;

export function getUiStyleMeta(style: UiStyle): UiStyleMeta {
  return UI_STYLE_OPTIONS.find((item) => item.id === style) ?? UI_STYLE_OPTIONS[0];
}

const STORAGE_KEY = "hutaotik-ui-style";

export function isUiStyle(value: unknown): value is UiStyle {
  return typeof value === "string" && (UI_STYLES as readonly string[]).includes(value);
}

export function loadUiStyle(): UiStyle {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return UI_STYLES.find((style) => style === stored) ?? "normal";
  } catch {
    return "normal";
  }
}

export function saveUiStyle(style: UiStyle): void {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.uiStyle = style;
  }
  try {
    localStorage.setItem(STORAGE_KEY, style);
  } catch {
    /* ignore storage write errors */
  }
}
