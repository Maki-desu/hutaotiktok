import {
  getCompanionCharacterMeta,
  getCompanionDisplayTitle,
  loadCompanionCharacter,
  type CompanionCharacterId,
} from "./companion-character";
import {
  COMPANION_BRANDING_PACKS,
  resolveEffectiveCompanionBranding,
} from "./companion-branding";
import { loadSimpleModeState, resolveSimpleModeAccentHex } from "./simple-mode";

export function resolveNativeLauncherKey(
  characterId: CompanionCharacterId,
  iconId?: string | null,
): string {
  if (characterId === "off") return "default";
  if (typeof iconId === "string" && iconId.length > 0) {
    const prefix = `${characterId}-icon-`;
    if (iconId.startsWith(prefix)) {
      const rawIndex = iconId.slice(prefix.length);
      if (/^\d+$/.test(rawIndex)) {
        const index = Number(rawIndex);
        const maxIcons = COMPANION_BRANDING_PACKS[characterId]?.icons.length ?? 1;
        if (index >= 2 && index <= maxIcons) {
          return `${characterId}_${index}`;
        }
      }
    }
  }
  return characterId;
}

export const EXTERNAL_IDENTITY_SYNC_STORAGE_KEY =
  "hutaotik-companion-external-identity-sync-v1";
export const DEFAULT_EXTERNAL_IDENTITY_SYNC = true;
export const EXTERNAL_IDENTITY_CHANGED_EVENT =
  "hutaotik:external-identity-changed";

interface NativeLauncherBridge {
  supportsDynamicLauncherIcon?: () => boolean;
  getActiveLauncherCharacter?: () => string;
  setAppLauncherIdentity?: (characterId: string) => boolean;
}

let activeManifestBlobUrl: string | null = null;
let lastAppliedNativeId: string | null = null;

function getNativeLauncherBridge(): NativeLauncherBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as unknown as { AndroidStorageBridge?: NativeLauncherBridge })
    .AndroidStorageBridge;
  if (!bridge || typeof bridge.setAppLauncherIdentity !== "function") return null;
  return bridge;
}

export function supportsNativeLauncherIdentity(): boolean {
  const bridge = getNativeLauncherBridge();
  if (!bridge) return false;
  if (typeof bridge.supportsDynamicLauncherIcon === "function") {
    try {
      return Boolean(bridge.supportsDynamicLauncherIcon());
    } catch {
      return false;
    }
  }
  return true;
}

export function loadExternalIdentitySync(): boolean {
  if (typeof localStorage === "undefined") return DEFAULT_EXTERNAL_IDENTITY_SYNC;
  try {
    const raw = localStorage.getItem(EXTERNAL_IDENTITY_SYNC_STORAGE_KEY);
    if (raw === "false") return false;
    if (raw === "true") return true;
    return DEFAULT_EXTERNAL_IDENTITY_SYNC;
  } catch {
    return DEFAULT_EXTERNAL_IDENTITY_SYNC;
  }
}

export function saveExternalIdentitySync(enabled: boolean): boolean {
  const normalized = Boolean(enabled);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(EXTERNAL_IDENTITY_SYNC_STORAGE_KEY, String(normalized));
    } catch {
      /* ignore storage errors */
    }
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(new CustomEvent(EXTERNAL_IDENTITY_CHANGED_EVENT));
    } catch {
      /* ignore */
    }
  }
  return normalized;
}

export function onExternalIdentityChanged(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  window.addEventListener(EXTERNAL_IDENTITY_CHANGED_EVENT, listener);
  return () => window.removeEventListener(EXTERNAL_IDENTITY_CHANGED_EVENT, listener);
}

function upsertMetaTag(name: string, content: string): void {
  if (typeof document === "undefined" || !document.head) return;
  let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute("name", name);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertLinkTag(
  rel: string,
  href: string,
  extra?: Record<string, string>,
): void {
  if (typeof document === "undefined" || !document.head) return;
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", rel);
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      el.setAttribute(k, v);
    }
  }
}

async function renderRoundedSquareIconPng(iconSrc: string, size = 192): Promise<string | null> {
  if (typeof document === "undefined" || typeof Image === "undefined") return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      if (!iconSrc.startsWith("data:") && !iconSrc.startsWith("blob:")) {
        el.crossOrigin = "anonymous";
      }
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Icon load failed"));
      el.src = iconSrc;
    });

    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const radius = Math.round(size * 0.22);
    ctx.beginPath();
    ctx.moveTo(radius, 0);
    ctx.lineTo(size - radius, 0);
    ctx.quadraticCurveTo(size, 0, size, radius);
    ctx.lineTo(size, size - radius);
    ctx.quadraticCurveTo(size, size, size - radius, size);
    ctx.lineTo(radius, size);
    ctx.quadraticCurveTo(0, size, 0, size - radius);
    ctx.lineTo(0, radius);
    ctx.quadraticCurveTo(0, 0, radius, 0);
    ctx.closePath();
    ctx.clip();

    // Center-crop cover draw
    const iw = img.naturalWidth || img.width || size;
    const ih = img.naturalHeight || img.height || size;
    const scale = Math.max(size / iw, size / ih);
    const drawW = iw * scale;
    const drawH = ih * scale;
    const dx = (size - drawW) / 2;
    const dy = (size - drawH) / 2;
    ctx.drawImage(img, dx, dy, drawW, drawH);

    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

function updateDynamicWebManifest(opts: {
  appName: string;
  themeColor: string;
  backgroundColor: string;
  iconDataUrl: string | null;
}): void {
  if (
    typeof document === "undefined" ||
    typeof Blob === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return;
  }
  const icons = opts.iconDataUrl
    ? [
        {
          src: opts.iconDataUrl,
          sizes: "192x192",
          type: "image/png",
          purpose: "any maskable",
        },
      ]
    : [
        {
          src: "/favicon.svg",
          sizes: "any",
          type: "image/svg+xml",
        },
      ];

  const manifest = {
    name: opts.appName,
    short_name: opts.appName,
    start_url: "./",
    display: "standalone",
    background_color: opts.backgroundColor,
    theme_color: opts.themeColor,
    icons,
  };

  try {
    if (activeManifestBlobUrl) {
      URL.revokeObjectURL(activeManifestBlobUrl);
    }
    const blob = new Blob([JSON.stringify(manifest)], {
      type: "application/manifest+json",
    });
    activeManifestBlobUrl = URL.createObjectURL(blob);
    upsertLinkTag("manifest", activeManifestBlobUrl);
  } catch {
    /* ignore blob URL failures in restricted environments */
  }
}

export interface ExternalIdentitySyncResult {
  appName: string;
  nativeCharacterId: string;
  nativeUpdated: boolean;
}

export async function applyExternalAppIdentity(options?: {
  characterId?: CompanionCharacterId;
  iconSrc?: string | null;
  iconId?: string | null;
  defaultTitle?: string;
  syncEnabled?: boolean;
  applyNativeLauncher?: boolean;
}): Promise<ExternalIdentitySyncResult> {
  const simpleMode = loadSimpleModeState();
  const syncEnabled = simpleMode.enabled
    ? false
    : (options?.syncEnabled ?? loadExternalIdentitySync());
  const characterId = options?.characterId ?? loadCompanionCharacter();
  const defaultTitle = options?.defaultTitle || "Taotik";

  const effectiveCharId: CompanionCharacterId = syncEnabled ? characterId : "off";
  const meta = getCompanionCharacterMeta(effectiveCharId);
  const appName =
    effectiveCharId === "off"
      ? defaultTitle
      : getCompanionDisplayTitle(effectiveCharId, defaultTitle);

  const themeColor = simpleMode.enabled
    ? resolveSimpleModeAccentHex(simpleMode)
    : meta.theme?.accent || "#f97316";
  const backgroundColor = simpleMode.enabled
    ? simpleMode.polarity === "light"
      ? "#ffffff"
      : "#0a0a0a"
    : meta.theme?.background || "#0a0a0a";

  const effectiveBranding =
    effectiveCharId !== "off"
      ? resolveEffectiveCompanionBranding(effectiveCharId, true)
      : null;

  const resolvedIconSrc =
    options?.iconSrc !== undefined
      ? options.iconSrc
      : effectiveBranding?.iconSrc ?? null;

  const resolvedIconId =
    options?.iconId !== undefined
      ? options.iconId
      : effectiveBranding?.iconId ?? null;

  if (typeof document !== "undefined") {
    document.title = appName;
    upsertMetaTag("application-name", appName);
    upsertMetaTag("apple-mobile-web-app-title", appName);
    upsertMetaTag("theme-color", themeColor);
  }

  let pngDataUrl: string | null = null;
  if (syncEnabled && resolvedIconSrc) {
    pngDataUrl = await renderRoundedSquareIconPng(resolvedIconSrc, 192);
    if (pngDataUrl) {
      upsertLinkTag("icon", pngDataUrl, { type: "image/png" });
      upsertLinkTag("apple-touch-icon", pngDataUrl);
    }
  } else {
    upsertLinkTag("icon", "/favicon.svg", { type: "image/svg+xml" });
  }

  updateDynamicWebManifest({
    appName,
    themeColor,
    backgroundColor,
    iconDataUrl: pngDataUrl,
  });

  const nativeTargetId =
    syncEnabled && effectiveCharId !== "off"
      ? resolveNativeLauncherKey(effectiveCharId, resolvedIconId)
      : "default";
  let nativeUpdated = false;
  if (options?.applyNativeLauncher !== false && supportsNativeLauncherIdentity()) {
    const bridge = getNativeLauncherBridge();
    if (bridge?.setAppLauncherIdentity && lastAppliedNativeId !== nativeTargetId) {
      try {
        nativeUpdated = Boolean(bridge.setAppLauncherIdentity(nativeTargetId));
        if (nativeUpdated) {
          lastAppliedNativeId = nativeTargetId;
        }
      } catch {
        nativeUpdated = false;
      }
    }
  }

  return {
    appName,
    nativeCharacterId: nativeTargetId,
    nativeUpdated,
  };
}
