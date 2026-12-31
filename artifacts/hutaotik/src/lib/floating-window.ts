import {
  getCompanionCharacterMeta,
  loadCompanionCharacter,
  loadCompanionThemeSync,
} from "@/lib/companion-character";
import {
  loadCompanionBrandingSync,
  resolveEffectiveCompanionBranding,
} from "@/lib/companion-branding";
import {
  buildShareFastLaneThemePayload,
  detectShareFastLaneTarget,
  type ShareFastLaneTarget,
  type ShareFastLaneThemePayload,
} from "@/lib/share-fast-lane";
import { loadThemeCustomization } from "@/lib/theme-customization";
import { loadSimpleModeState, resolveSimpleModeAccentHex } from "@/lib/simple-mode";

export type FloatingWindowPlatformKind = "android" | "windows" | "web";

export interface FloatingWindowPrefs {
  enabled: boolean;
  autoDetectOnTap: boolean;
  autoHideToEdge: boolean;
  onlyInSupportedApps: boolean;
}

export interface FloatingWindowPermissions {
  overlayGranted: boolean;
  accessibilityGranted: boolean;
  accessibilityConnected?: boolean;
  backgroundPopupGranted?: boolean;
  isXiaomi?: boolean;
  running: boolean;
}

export interface FloatingWindowIconMeta {
  characterId: string;
  characterName: string;
  accent: string;
  iconSrc: string | null;
}

export const FLOATING_WINDOW_STORAGE_KEY = "hutaotik-floating-window-v1";
export const FLOATING_WINDOW_CHANGED_EVENT = "hutaotik:floating-window-changed";
export const FLOATING_WINDOW_PREVIEW_EVENT = "hutaotik:floating-window-preview";

export const DEFAULT_FLOATING_WINDOW_PREFS: FloatingWindowPrefs = {
  enabled: false,
  autoDetectOnTap: true,
  autoHideToEdge: true,
  onlyInSupportedApps: true,
};

interface NativeFloatingWindowBridge {
  supportsFloatingWindow?: () => boolean;
  getFloatingWindowPrefs?: () => string;
  setFloatingWindowPrefs?: (json: string) => void;
  setFloatingWindowTheme?: (json: string) => void;
  getFloatingWindowPermissions?: () => string;
  requestFloatingOverlayPermission?: () => boolean;
  requestFloatingBackgroundPopupPermission?: () => boolean;
  openFloatingAccessibilitySettings?: () => boolean;
  launchFloatingBubbleTest?: (fallbackUrl?: string) => boolean;
}

function getNativeFloatingBridge(): NativeFloatingWindowBridge | null {
  if (typeof window === "undefined") return null;
  return (
    (window as Window & { AndroidStorageBridge?: NativeFloatingWindowBridge })
      .AndroidStorageBridge ?? null
  );
}

export function getFloatingWindowPlatformKind(): FloatingWindowPlatformKind {
  if (typeof window === "undefined") return "web";
  const win = window as Window & { HutaoTikPC?: { platform?: string } };
  if (win.HutaoTikPC?.platform === "win32") return "windows";
  const bridge = getNativeFloatingBridge();
  if (bridge?.supportsFloatingWindow) {
    try {
      if (bridge.supportsFloatingWindow()) return "android";
    } catch {
      /* ignore */
    }
  }
  if (bridge?.setFloatingWindowPrefs || bridge?.getFloatingWindowPermissions) {
    return "android";
  }
  return "web";
}

export function supportsNativeFloatingWindow(): boolean {
  const kind = getFloatingWindowPlatformKind();
  if (kind === "windows") {
    const bridge = getNativeFloatingBridge();
    return Boolean(bridge?.setFloatingWindowPrefs || bridge?.supportsFloatingWindow);
  }
  return kind === "android";
}

export function normalizeFloatingWindowPrefs(
  raw: Partial<FloatingWindowPrefs> | null | undefined,
): FloatingWindowPrefs {
  return {
    enabled:
      typeof raw?.enabled === "boolean"
        ? raw.enabled
        : DEFAULT_FLOATING_WINDOW_PREFS.enabled,
    autoDetectOnTap:
      typeof raw?.autoDetectOnTap === "boolean"
        ? raw.autoDetectOnTap
        : DEFAULT_FLOATING_WINDOW_PREFS.autoDetectOnTap,
    autoHideToEdge:
      typeof raw?.autoHideToEdge === "boolean"
        ? raw.autoHideToEdge
        : DEFAULT_FLOATING_WINDOW_PREFS.autoHideToEdge,
    onlyInSupportedApps:
      typeof raw?.onlyInSupportedApps === "boolean"
        ? raw.onlyInSupportedApps
        : DEFAULT_FLOATING_WINDOW_PREFS.onlyInSupportedApps,
  };
}

export function loadFloatingWindowPrefs(): FloatingWindowPrefs {
  if (typeof localStorage !== "undefined") {
    try {
      const raw = localStorage.getItem(FLOATING_WINDOW_STORAGE_KEY);
      if (raw) {
        return normalizeFloatingWindowPrefs(
          JSON.parse(raw) as Partial<FloatingWindowPrefs>,
        );
      }
    } catch {
      /* fall through to native bridge */
    }
  }

  const bridge = getNativeFloatingBridge();
  if (bridge?.getFloatingWindowPrefs) {
    try {
      const nativeRaw = bridge.getFloatingWindowPrefs();
      if (nativeRaw) {
        return normalizeFloatingWindowPrefs(
          JSON.parse(nativeRaw) as Partial<FloatingWindowPrefs>,
        );
      }
    } catch {
      /* ignore */
    }
  }

  return { ...DEFAULT_FLOATING_WINDOW_PREFS };
}

export function saveFloatingWindowPrefs(
  patch: Partial<FloatingWindowPrefs>,
): FloatingWindowPrefs {
  const next = normalizeFloatingWindowPrefs({
    ...loadFloatingWindowPrefs(),
    ...patch,
  });

  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(FLOATING_WINDOW_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }

  const bridge = getNativeFloatingBridge();
  if (bridge?.setFloatingWindowPrefs) {
    try {
      bridge.setFloatingWindowPrefs(JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }

  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(
        new CustomEvent(FLOATING_WINDOW_CHANGED_EVENT, { detail: next }),
      );
    } catch {
      /* ignore */
    }
  }

  return next;
}

export function onFloatingWindowPrefsChanged(
  listener: (prefs: FloatingWindowPrefs) => void,
): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  const handler = (event: Event) => {
    const custom = event as CustomEvent<FloatingWindowPrefs>;
    listener(normalizeFloatingWindowPrefs(custom.detail ?? loadFloatingWindowPrefs()));
  };
  window.addEventListener(FLOATING_WINDOW_CHANGED_EVENT, handler);
  return () => window.removeEventListener(FLOATING_WINDOW_CHANGED_EVENT, handler);
}

export function getFloatingWindowPermissions(): FloatingWindowPermissions {
  const kind = getFloatingWindowPlatformKind();
  const bridge = getNativeFloatingBridge();
  if (bridge?.getFloatingWindowPermissions) {
    try {
      const raw = bridge.getFloatingWindowPermissions();
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<FloatingWindowPermissions>;
        return {
          overlayGranted: Boolean(parsed.overlayGranted),
          accessibilityGranted: Boolean(parsed.accessibilityGranted),
          accessibilityConnected: Boolean(parsed.accessibilityConnected),
          backgroundPopupGranted:
            parsed.backgroundPopupGranted !== undefined
              ? Boolean(parsed.backgroundPopupGranted)
              : true,
          isXiaomi: Boolean(parsed.isXiaomi),
          running: Boolean(parsed.running),
        };
      }
    } catch {
      /* ignore */
    }
  }

  if (kind === "windows") {
    const prefs = loadFloatingWindowPrefs();
    return {
      overlayGranted: true,
      accessibilityGranted: true,
      accessibilityConnected: true,
      backgroundPopupGranted: true,
      isXiaomi: false,
      running: prefs.enabled,
    };
  }

  return {
    overlayGranted: false,
    accessibilityGranted: false,
    accessibilityConnected: false,
    backgroundPopupGranted: true,
    isXiaomi: false,
    running: false,
  };
}

export function requestFloatingOverlayPermission(): boolean {
  const bridge = getNativeFloatingBridge();
  if (!bridge?.requestFloatingOverlayPermission) return false;
  try {
    return Boolean(bridge.requestFloatingOverlayPermission());
  } catch {
    return false;
  }
}

export function requestFloatingBackgroundPopupPermission(): boolean {
  const bridge = getNativeFloatingBridge();
  if (!bridge?.requestFloatingBackgroundPopupPermission) return false;
  try {
    return Boolean(bridge.requestFloatingBackgroundPopupPermission());
  } catch {
    return false;
  }
}

export function openFloatingAccessibilitySettings(): boolean {
  const bridge = getNativeFloatingBridge();
  if (!bridge?.openFloatingAccessibilitySettings) return false;
  try {
    return Boolean(bridge.openFloatingAccessibilitySettings());
  } catch {
    return false;
  }
}

export function launchFloatingBubbleTest(fallbackUrl?: string): boolean {
  const bridge = getNativeFloatingBridge();
  if (!bridge?.launchFloatingBubbleTest) return false;
  try {
    return Boolean(bridge.launchFloatingBubbleTest(fallbackUrl ?? ""));
  } catch {
    return false;
  }
}

export function buildFloatingWindowThemePayload(): ShareFastLaneThemePayload {
  return buildShareFastLaneThemePayload();
}

export function syncFloatingWindowThemeToNative(): void {
  const bridge = getNativeFloatingBridge();
  if (!bridge?.setFloatingWindowTheme) return;
  try {
    bridge.setFloatingWindowTheme(JSON.stringify(buildFloatingWindowThemePayload()));
  } catch {
    /* ignore */
  }
}

export function syncFloatingWindowPrefsToNative(): void {
  const prefs = loadFloatingWindowPrefs();
  const bridge = getNativeFloatingBridge();
  if (bridge?.setFloatingWindowPrefs) {
    try {
      bridge.setFloatingWindowPrefs(JSON.stringify(prefs));
    } catch {
      /* ignore */
    }
  }
  syncFloatingWindowThemeToNative();
}

export function resolveFloatingWindowIconMeta(): FloatingWindowIconMeta {
  const simpleMode = loadSimpleModeState();
  if (simpleMode.enabled) {
    return {
      characterId: "off",
      characterName: "Taotik",
      accent: resolveSimpleModeAccentHex(simpleMode),
      iconSrc: null,
    };
  }
  const charId = loadCompanionCharacter();
  const meta = getCompanionCharacterMeta(charId);
  const themeSync = loadCompanionThemeSync();
  const brandingSync = loadCompanionBrandingSync();
  const savedTheme = loadThemeCustomization();
  const accent =
    savedTheme?.accent ??
    (themeSync && meta.theme?.accent ? meta.theme.accent : "#f97316");

  if (meta.id === "off") {
    return {
      characterId: "off",
      characterName: "Taotik",
      accent,
      iconSrc: null,
    };
  }

  const effectiveBranding = resolveEffectiveCompanionBranding(
    meta.id,
    brandingSync,
  );
  return {
    characterId: meta.id,
    characterName: meta.name,
    accent,
    iconSrc: effectiveBranding?.iconSrc ?? meta.staticPath ?? null,
  };
}

/**
 * Extracts the first supported video/media URL (X/Twitter, TikTok, Instagram,
 * YouTube, Facebook, Pinterest, Reddit, Threads, TeraBox) from arbitrary text.
 */
export function extractSupportedVideoUrl(rawText: string | null | undefined): ShareFastLaneTarget | null {
  if (!rawText) return null;
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  return detectShareFastLaneTarget(trimmed);
}

export const SUPPORTED_FLOATING_APP_NAMES = [
  "X / Twitter",
  "TikTok",
  "YouTube",
  "Instagram",
  "Facebook",
  "Pinterest",
  "Reddit",
  "Threads",
  "Spotify",
  "TeraBox",
] as const;

const SUPPORTED_TITLE_PATTERNS: RegExp[] = [
  /\byoutube\b/i,
  /\btiktok\b/i,
  /\binstagram\b/i,
  /\bfacebook\b/i,
  /\bpinterest\b/i,
  /\breddit\b/i,
  /\bthreads\b/i,
  /\bspotify\b/i,
  /\bterabox\b/i,
  /\btwitter\b/i,
  /\s\/\s*x\b/i,
  /\bon\s+x\s*[:|-]/i,
  /^\s*x\s*[-–|·]/i,
];

const SUPPORTED_PROCESS_NAMES = new Set(["spotify", "terabox", "dubox"]);

export function isSupportedDesktopWindow(input: {
  processName?: string | null;
  title?: string | null;
  url?: string | null;
}): boolean {
  const proc = (input.processName || "").trim().toLowerCase().replace(/\.exe$/, "");
  const title = (input.title || "").trim();
  const url = (input.url || "").trim();

  if (proc === "taotik" || proc === "hutaotik") return false;
  if (url && extractSupportedVideoUrl(url)) return true;
  if (SUPPORTED_PROCESS_NAMES.has(proc)) return true;
  if (title && SUPPORTED_TITLE_PATTERNS.some((re) => re.test(title))) {
    return true;
  }
  return false;
}

export function dispatchFloatingWindowPreviewToggle(open?: boolean): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(
      new CustomEvent(FLOATING_WINDOW_PREVIEW_EVENT, {
        detail: { open },
      }),
    );
  } catch {
    /* ignore */
  }
}
