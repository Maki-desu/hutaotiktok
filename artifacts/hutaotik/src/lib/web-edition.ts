import { Capacitor } from "@capacitor/core";
import type { WebAdMode, WebSponsorAd } from "@workspace/api-client-react";
import { isValidReleaseDownloadUrl, resolveReleaseDownloadUrl, type AvailableRelease } from "@/lib/app-updates";

export const RENDER_WEB_ORIGIN = "https://hutaotiktok-api-2abr.onrender.com";
export const WEB_AD_MIN_ALLOWED_SECONDS = 10;
export const WEB_AD_MAX_ALLOWED_SECONDS = 30;

let webEditionTestOverride: boolean | null = null;
let desktopPcTestOverride: boolean | null = null;

export function setWebEditionOverrideForTests(value: boolean | null): void {
  webEditionTestOverride = value;
}

export function setDesktopPcEditionOverrideForTests(value: boolean | null): void {
  desktopPcTestOverride = value;
}

export interface HutaoTikPCBridge {
  platform?: string;
  version?: string;
  openDownloadsFolder?: () => void;
  openTaoMotionWindow?: () => void;
}

export function getHutaoTikPCBridge(): HutaoTikPCBridge | null {
  if (typeof window === "undefined") return null;
  const win = window as Window & { HutaoTikPC?: HutaoTikPCBridge };
  return win.HutaoTikPC ?? null;
}

/**
 * True when running inside the HutaoTik PC Windows Electron app (`hutaotikpc`),
 * built with `VITE_APP_EDITION="pc"`, or previewed with `?edition=pc`.
 */
export function isDesktopPcEdition(): boolean {
  if (desktopPcTestOverride !== null) {
    return desktopPcTestOverride;
  }
  if (getHutaoTikPCBridge()) {
    return true;
  }
  if (typeof window !== "undefined") {
    try {
      const params = new URLSearchParams(window.location?.search ?? "");
      if (params.get("edition") === "pc") return true;
      if (params.get("edition") === "mobile") return false;
    } catch {
      /* ignore */
    }
  }
  if (import.meta.env.VITE_APP_EDITION === "pc") {
    return true;
  }
  return false;
}

export function canOpenPcDownloadsFolder(): boolean {
  return typeof getHutaoTikPCBridge()?.openDownloadsFolder === "function";
}

export function openPcDownloadsFolder(): boolean {
  const fn = getHutaoTikPCBridge()?.openDownloadsFolder;
  if (typeof fn !== "function") return false;
  try {
    fn();
    return true;
  } catch {
    return false;
  }
}

export function buildTaoMotionWindowUrl(currentHref?: string): string {
  const fallback = "#/taomotion?window=1";
  const href =
    currentHref ?? (typeof window !== "undefined" ? window.location?.href ?? "" : "");
  if (!href) return fallback;
  try {
    const parsed = new URL(href);
    parsed.hash = "#/taomotion?window=1";
    return parsed.toString();
  } catch {
    return fallback;
  }
}

export function openTaoMotionStudioWindow(): "electron" | "popup" | "inline" {
  const pcBridge = getHutaoTikPCBridge();
  if (typeof pcBridge?.openTaoMotionWindow === "function") {
    try {
      pcBridge.openTaoMotionWindow();
      return "electron";
    } catch {
      /* fall through to browser window */
    }
  }

  if (typeof window === "undefined") return "inline";

  if (isNativeAndroidApp() && !isDesktopPcEdition()) {
    window.location.hash = "#/taomotion";
    return "inline";
  }

  const targetUrl = buildTaoMotionWindowUrl(window.location.href);
  try {
    const popup = window.open(
      targetUrl,
      "taomotion_studio",
      "popup=yes,width=980,height=700,resizable=yes,scrollbars=yes",
    );
    if (popup && !popup.closed) {
      try {
        popup.focus();
      } catch {
        /* ignore */
      }
      return "popup";
    }
  } catch {
    /* popup blocked or restricted */
  }

  window.location.hash = "#/taomotion";
  return "inline";
}

export function isNativeAndroidApp(): boolean {
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    /* ignore */
  }
  if (typeof window !== "undefined") {
    const win = window as Window & {
      AndroidStorageBridge?: unknown;
      AndroidAdminBridge?: unknown;
    };
    if (win.AndroidStorageBridge || win.AndroidAdminBridge) {
      return true;
    }
  }
  return false;
}

export function isAdminAppMode(): boolean {
  return import.meta.env.VITE_APP_MODE === "admin";
}

/**
 * True when HutaoTik is running as the Render / browser Web Edition.
 * Always false inside the native Android APK and HutaoTik PC (where TaoTools is enabled and ads are never shown).
 */
export function isWebEdition(): boolean {
  if (webEditionTestOverride !== null) {
    return webEditionTestOverride;
  }
  if (isAdminAppMode()) return false;
  if (isNativeAndroidApp()) return false;
  if (isDesktopPcEdition()) return false;
  if (typeof window !== "undefined") {
    const win = window as Window & { __HUTAOTIK_WEB_EDITION__?: boolean };
    if (win.__HUTAOTIK_WEB_EDITION__ === true) {
      return true;
    }
    const host = window.location?.hostname?.toLowerCase() ?? "";
    if (host === "hutaotiktok-api-2abr.onrender.com" || host.endsWith(".onrender.com")) {
      return true;
    }
    try {
      const params = new URLSearchParams(window.location?.search ?? "");
      if (params.get("edition") === "web") return true;
      if (params.get("edition") === "app") return false;
    } catch {
      /* ignore */
    }
  }
  if (import.meta.env.VITE_APP_MODE === "web") return true;
  return false;
}

export function clampWebAdDuration(value: number | undefined | null, fallback = 15): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return Math.max(WEB_AD_MIN_ALLOWED_SECONDS, Math.min(WEB_AD_MAX_ALLOWED_SECONDS, fallback));
  }
  return Math.max(
    WEB_AD_MIN_ALLOWED_SECONDS,
    Math.min(WEB_AD_MAX_ALLOWED_SECONDS, Math.round(value)),
  );
}

export function sanitizeWebUrl(
  raw: string | null | undefined,
  options?: { allowRelativeUploads?: boolean },
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u0020\u007f]/.test(trimmed) || trimmed.startsWith("//")) {
    return null;
  }
  if (options?.allowRelativeUploads && trimmed.startsWith("/api/uploads/")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      parsed.username ||
      parsed.password ||
      !parsed.hostname
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export interface ResolvedAppDownloadTarget {
  url: string | null;
  versionName: string | null;
  source: "admin_override" | "latest_release" | "unavailable";
}

export function resolveWebAppDownloadTarget(params: {
  customDownloadUrl?: string | null;
  latestRelease?: AvailableRelease | null;
}): ResolvedAppDownloadTarget {
  const customUrl = sanitizeWebUrl(params.customDownloadUrl);
  if (customUrl) {
    return {
      url: customUrl,
      versionName: params.latestRelease?.versionName ?? null,
      source: "admin_override",
    };
  }

  const rel = params.latestRelease;
  if (
    rel &&
    rel.downloadAvailable !== false &&
    rel.downloadUrl &&
    isValidReleaseDownloadUrl(rel.downloadUrl)
  ) {
    return {
      url: resolveReleaseDownloadUrl(rel.downloadUrl).toString(),
      versionName: rel.versionName || null,
      source: "latest_release",
    };
  }

  return {
    url: null,
    versionName: rel?.versionName ?? null,
    source: "unavailable",
  };
}

export interface WebAdConfig {
  minSeconds?: number;
  maxSeconds?: number;
  adNetworkUrl?: string | null;
  adMode?: WebAdMode;
  sponsorAds?: WebSponsorAd[];
}

export type SelectedWebAd =
  | {
      kind: "sponsor";
      ad: WebSponsorAd;
      durationSeconds: number;
    }
  | {
      kind: "network";
      embedUrl: string;
      durationSeconds: number;
    }
  | {
      kind: "app_promo";
      durationSeconds: number;
    };

export function pickRandomAdDuration(
  minSeconds: number | undefined,
  maxSeconds: number | undefined,
  randomFn: () => number = Math.random,
): number {
  const min = clampWebAdDuration(minSeconds, WEB_AD_MIN_ALLOWED_SECONDS);
  const max = Math.max(min, clampWebAdDuration(maxSeconds, WEB_AD_MAX_ALLOWED_SECONDS));
  if (min === max) return min;
  const span = max - min + 1;
  return min + Math.floor(Math.max(0, Math.min(0.999999, randomFn())) * span);
}

export function pickWebDownloadAdSlot(
  config: WebAdConfig,
  rotationIndex: number,
  randomFn: () => number = Math.random,
): SelectedWebAd {
  const mode: WebAdMode =
    config.adMode === "sponsors" || config.adMode === "network" ? config.adMode : "both";
  const activeSponsors = (config.sponsorAds ?? []).filter(
    (item) =>
      item.enabled !== false &&
      Boolean(item.title?.trim()) &&
      Boolean(sanitizeWebUrl(item.mediaUrl, { allowRelativeUploads: true })),
  );
  const safeNetworkUrl = sanitizeWebUrl(config.adNetworkUrl);
  const defaultDuration = pickRandomAdDuration(config.minSeconds, config.maxSeconds, randomFn);

  const pool: SelectedWebAd[] = [];
  if (mode === "both" || mode === "sponsors") {
    for (const ad of activeSponsors) {
      pool.push({
        kind: "sponsor",
        ad,
        durationSeconds:
          typeof ad.durationSeconds === "number" && Number.isFinite(ad.durationSeconds)
            ? clampWebAdDuration(ad.durationSeconds, defaultDuration)
            : defaultDuration,
      });
    }
  }
  if ((mode === "both" || mode === "network") && safeNetworkUrl) {
    pool.push({
      kind: "network",
      embedUrl: safeNetworkUrl,
      durationSeconds: defaultDuration,
    });
  }

  if (pool.length === 0) {
    return {
      kind: "app_promo",
      durationSeconds: defaultDuration,
    };
  }

  const safeIndex = Math.abs(Math.floor(rotationIndex)) % pool.length;
  return pool[safeIndex];
}

export class WebAdGateCancelledError extends Error {
  constructor(message = "Download cancelled before the ad finished.") {
    super(message);
    this.name = "WebAdGateCancelledError";
  }
}

export type WebAdGateResult = "approved" | "executed" | "cancelled";

export interface WebDownloadAdRequest {
  filename: string;
  fileSizeBytes?: number;
  /** Optional callback invoked when the 10-30s countdown completes (and reusable via manual Save button). */
  onExecuteSave?: () => Promise<void> | void;
}

export type WebAdGateHandler = (request: WebDownloadAdRequest) => Promise<WebAdGateResult>;

let activeAdGateHandler: WebAdGateHandler | null = null;

export function registerWebAdGateHandler(handler: WebAdGateHandler | null): () => void {
  activeAdGateHandler = handler;
  return () => {
    if (activeAdGateHandler === handler) {
      activeAdGateHandler = null;
    }
  };
}

/**
 * Gates a file download behind the 10-30s Web Edition ad modal.
 * Returns:
 * - "approved": non-Web Edition or no modal registered; caller should execute save normally.
 * - "executed": Web Edition ad finished and modal already ran onExecuteSave.
 * - "cancelled": user cancelled during the ad countdown; caller must abort without saving.
 */
export async function requestWebDownloadAdGate(
  request: WebDownloadAdRequest,
): Promise<WebAdGateResult> {
  if (!isWebEdition()) return "approved";
  if (!activeAdGateHandler) return "approved";
  return activeAdGateHandler(request);
}
