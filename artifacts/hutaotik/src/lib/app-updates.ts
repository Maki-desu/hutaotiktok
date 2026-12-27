import { Capacitor } from "@capacitor/core";
import { apiUrl } from "@/lib/api-url";
import { clampPercent, type DownloadProgressState } from "@/lib/download-progress";

export interface AvailableRelease {
  id: number;
  versionCode: number;
  versionName: string;
  title: string;
  changelog: string;
  downloadUrl: string;
  fileSize: number | null;
  sha256: string | null;
  isMandatory: boolean;
  showOneDayNotice?: boolean;
  minSupportedVersionCode: number | null;
  downloadCount: number;
  createdAt: string;
  downloadAvailable?: boolean;
}

export const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export interface ReleaseExpirationStatus {
  isExpired: boolean;
  remainingMs: number;
  remainingLabel: string;
  noticeText: string;
}

export interface AdminUpdateDevice {
  installId: string;
  username?: string | null;
  versionCode: number;
  recognizedVersionCode: number | null;
  effectiveVersionCode: number;
  versionName: string;
  apkSha256: string | null;
  platform: string;
  deviceModel: string | null;
  androidVersion: string | null;
  lastSeenAt: string;
  onlineNow?: boolean;
  status: "up_to_date" | "outdated";
}

export interface AdminUpdateRequest {
  id: number;
  installId: string;
  currentVersionCode: number;
  currentVersionName: string;
  targetReleaseId: number | null;
  targetVersionCode: number | null;
  targetVersionName: string | null;
  reason: "download_failed" | "download_unavailable" | "expired" | "manual" | string;
  errorMessage: string | null;
  deviceModel: string | null;
  androidVersion: string | null;
  status: "pending" | "resolved" | "dismissed" | string;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AppUpdateProgressEvent {
  status: "downloading" | "verifying" | "installing" | "completed" | "failed" | "permission_required";
  percent: number;
  loadedBytes?: number;
  totalBytes?: number;
  message?: string;
}

interface NativeUpdateBridge {
  installAppUpdate?(url: string, sha256: string): string;
  openExternalUrl?(url: string): boolean;
  getDeviceInfo?(): string;
  getInstalledAppInfo?(): string;
  cancelUpdateNotifications?(): void;
}

declare global {
  interface Window {
    onAppUpdateProgress?: (payload: string) => void;
  }
}

const INSTALL_ID_KEY = "hutaotik_install_id";
const LAST_CHECKIN_KEY = "hutaotik_last_checkin";
const INSTALLED_RELEASE_KEY = "hutaotik_installed_release";
const PENDING_INSTALL_KEY = "hutaotik_pending_update_install";
const CHECKIN_INTERVAL_MS = 6 * 60 * 60 * 1000;

const progressListeners = new Set<(event: AppUpdateProgressEvent) => void>();

export interface NativeInstalledAppInfo {
  versionCode: number;
  versionName: string;
  lastUpdateTime: number;
  apkSha256: string;
}

const NATIVE_INFO_CACHE_TTL_MS = 2_000;
let cachedNativeInfo: NativeInstalledAppInfo | null | undefined;
let cachedNativeInfoAt = 0;

export function resetNativeInstalledAppInfoCache(): void {
  cachedNativeInfo = undefined;
  cachedNativeInfoAt = 0;
}

/** Real installed APK identity from Android PackageManager (null on web / older builds). */
export function getNativeInstalledAppInfo(options?: { refresh?: boolean }): NativeInstalledAppInfo | null {
  if (typeof window === "undefined") return null;
  const now = Date.now();
  if (
    !options?.refresh &&
    cachedNativeInfo !== undefined &&
    cachedNativeInfo !== null &&
    now - cachedNativeInfoAt < NATIVE_INFO_CACHE_TTL_MS
  ) {
    return cachedNativeInfo;
  }
  try {
    const bridge = getNativeUpdateBridge();
    if (typeof bridge?.getInstalledAppInfo !== "function") {
      cachedNativeInfo = undefined;
      cachedNativeInfoAt = 0;
      return null;
    }
    const parsed = JSON.parse(bridge.getInstalledAppInfo()) as Partial<NativeInstalledAppInfo>;
    const versionCode = Number(parsed.versionCode);
    if (!Number.isSafeInteger(versionCode) || versionCode < 1) {
      cachedNativeInfo = undefined;
      cachedNativeInfoAt = 0;
      return null;
    }
    cachedNativeInfo = {
      versionCode,
      versionName: typeof parsed.versionName === "string" ? parsed.versionName.trim() : "",
      lastUpdateTime: typeof parsed.lastUpdateTime === "number" ? parsed.lastUpdateTime : 0,
      apkSha256:
        typeof parsed.apkSha256 === "string" && /^[0-9a-f]{64}$/i.test(parsed.apkSha256)
          ? parsed.apkSha256.toLowerCase()
          : "",
    };
    cachedNativeInfoAt = now;
    return cachedNativeInfo;
  } catch {
    cachedNativeInfo = undefined;
    cachedNativeInfoAt = 0;
    return null;
  }
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore storage errors */
  }
}

/**
 * Release Build number that this exact installed APK corresponds to. Remembered when the
 * installed APK's SHA-256 matched a release, or when the app was updated right after the
 * user started installing that release. Tied to the APK's lastUpdateTime so it resets
 * automatically if a different APK is installed later.
 */
function getRecognizedReleaseCode(native: NativeInstalledAppInfo | null): number {
  const stored = readJson<{ code?: number; lastUpdateTime?: number }>(INSTALLED_RELEASE_KEY);
  if (!stored || !Number.isSafeInteger(stored.code)) return 0;
  if (native && native.lastUpdateTime > 0 && stored.lastUpdateTime !== native.lastUpdateTime) {
    return 0;
  }
  return stored.code ?? 0;
}

function rememberInstalledRelease(code: number, native: NativeInstalledAppInfo | null): void {
  if (!Number.isSafeInteger(code) || code < 1) return;
  if (code <= getRecognizedReleaseCode(native)) return;
  writeJson(INSTALLED_RELEASE_KEY, { code, lastUpdateTime: native?.lastUpdateTime ?? 0 });
}

/** If the app was updated since the user tapped "Download & Install", that release is now installed. */
function resolvePendingInstall(native: NativeInstalledAppInfo | null): void {
  const pending = readJson<{ code?: number; lastUpdateTime?: number }>(PENDING_INSTALL_KEY);
  if (!pending || !native || native.lastUpdateTime <= 0) return;
  if (typeof pending.lastUpdateTime === "number" && native.lastUpdateTime > pending.lastUpdateTime) {
    rememberInstalledRelease(Number(pending.code), native);
    writeJson(PENDING_INSTALL_KEY, null);
  }
}

export function getInstalledAppVersion(): { versionCode: number; versionName: string } {
  const parsedCode = Number.parseInt(import.meta.env.VITE_APP_VERSION_CODE ?? "64", 10);
  const bakedCode = Number.isSafeInteger(parsedCode) && parsedCode > 0 ? parsedCode : 64;
  const bakedName = (import.meta.env.VITE_APP_VERSION_NAME ?? "1.3.5").trim() || "1.3.5";
  const native = getNativeInstalledAppInfo();
  resolvePendingInstall(native);
  const versionCode = Math.max(native?.versionCode ?? bakedCode, getRecognizedReleaseCode(native));
  const versionName = native?.versionName || bakedName;
  return { versionCode, versionName };
}

/**
 * Compares two numeric dotted version names (e.g. "1.3.2" vs "1.3.3", optional leading "v").
 * Returns -1 if a < b, 0 if a === b, 1 if a > b, or null if either string is not a numeric version.
 */
export function compareVersionNames(
  a: string | null | undefined,
  b: string | null | undefined,
): -1 | 0 | 1 | null {
  if (typeof a !== "string" || typeof b !== "string") return null;
  const cleanA = a.trim().replace(/^v/i, "");
  const cleanB = b.trim().replace(/^v/i, "");
  if (!/^\d+(?:\.\d+)*$/.test(cleanA) || !/^\d+(?:\.\d+)*$/.test(cleanB)) {
    return null;
  }
  const partsA = cleanA.split(".").map((segment) => Number.parseInt(segment, 10));
  const partsB = cleanB.split(".").map((segment) => Number.parseInt(segment, 10));
  const maxLen = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < maxLen; i += 1) {
    const segA = partsA[i] ?? 0;
    const segB = partsB[i] ?? 0;
    if (segA < segB) return -1;
    if (segA > segB) return 1;
  }
  return 0;
}

/**
 * True when the given release is already installed: either its Build number is not newer,
 * the installed APK is byte-for-byte the same file (SHA-256 match), or the installed
 * semantic versionName is already equal to or newer than the release versionName.
 */
export function isReleaseAlreadyInstalled(
  release: Pick<AvailableRelease, "versionCode" | "sha256"> & { versionName?: string | null },
  installed: { versionCode: number; versionName?: string | null; apkSha256?: string | null },
): boolean {
  if (!isUpdateNewer(release.versionCode, installed.versionCode)) return true;
  const releaseSha = release.sha256?.trim().toLowerCase() ?? "";
  const installedSha = installed.apkSha256?.trim().toLowerCase() ?? "";
  if (releaseSha.length === 64 && releaseSha === installedSha) return true;
  const versionCmp = compareVersionNames(installed.versionName, release.versionName);
  if (versionCmp !== null && versionCmp >= 0) return true;
  return false;
}

/** Checks a release against this device and remembers matches so future checks stay quiet. */
export function isReleaseInstalledOnDevice(release: AvailableRelease): boolean {
  const native = getNativeInstalledAppInfo();
  const installed = getInstalledAppVersion();
  const result = isReleaseAlreadyInstalled(release, {
    versionCode: installed.versionCode,
    versionName: installed.versionName,
    apkSha256: native?.apkSha256,
  });
  if (result && isUpdateNewer(release.versionCode, installed.versionCode)) {
    rememberInstalledRelease(release.versionCode, native);
  }
  return result;
}

/** Clears any stale "update available" / "update ready" system notifications. */
export function clearUpdateNotifications(): void {
  try {
    getNativeUpdateBridge()?.cancelUpdateNotifications?.();
  } catch {
    /* optional native helper */
  }
}

export function isUpdateNewer(releaseVersionCode: number, installedVersionCode: number): boolean {
  return (
    Number.isSafeInteger(releaseVersionCode) &&
    Number.isSafeInteger(installedVersionCode) &&
    releaseVersionCode > installedVersionCode
  );
}

export function isAvailableRelease(value: unknown): value is AvailableRelease {
  if (typeof value !== "object" || value === null) return false;
  const release = value as Record<string, unknown>;
  const hasValidDownloadUrlField =
    typeof release.downloadUrl === "string" ||
    (release.downloadAvailable === false &&
      (release.downloadUrl === undefined || release.downloadUrl === null));
  return (
    typeof release.versionCode === "number" &&
    Number.isSafeInteger(release.versionCode) &&
    typeof release.versionName === "string" &&
    typeof release.changelog === "string" &&
    hasValidDownloadUrlField &&
    (release.sha256 === null ||
      release.sha256 === undefined ||
      (typeof release.sha256 === "string" && /^[0-9a-f]{64}$/i.test(release.sha256)))
  );
}

export function normalizeAvailableRelease(raw: Record<string, unknown>): AvailableRelease {
  return {
    id: typeof raw.id === "number" && Number.isSafeInteger(raw.id) ? raw.id : 0,
    versionCode: Number(raw.versionCode),
    versionName: String(raw.versionName),
    title: typeof raw.title === "string" ? raw.title : "",
    changelog: String(raw.changelog),
    downloadUrl: typeof raw.downloadUrl === "string" ? raw.downloadUrl : "",
    fileSize: typeof raw.fileSize === "number" ? raw.fileSize : null,
    sha256: typeof raw.sha256 === "string" ? raw.sha256 : null,
    isMandatory: raw.isMandatory === true,
    showOneDayNotice: raw.showOneDayNotice === true,
    minSupportedVersionCode:
      typeof raw.minSupportedVersionCode === "number" ? raw.minSupportedVersionCode : null,
    downloadCount: typeof raw.downloadCount === "number" ? raw.downloadCount : 0,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
    downloadAvailable: typeof raw.downloadAvailable === "boolean" ? raw.downloadAvailable : undefined,
  };
}

export function getReleaseExpirationStatus(
  createdAt: string,
  nowMs = Date.now(),
): ReleaseExpirationStatus {
  const createdAtMs = new Date(createdAt).getTime();
  if (!Number.isFinite(createdAtMs)) {
    return {
      isExpired: true,
      remainingMs: 0,
      remainingLabel: "Expired",
      noticeText: "This update will only last 1 day — Expired",
    };
  }

  const remainingMs = Math.max(0, createdAtMs + ONE_DAY_MS - nowMs);
  if (remainingMs <= 0) {
    return {
      isExpired: true,
      remainingMs: 0,
      remainingLabel: "Expired",
      noticeText: "This update will only last 1 day — Expired",
    };
  }

  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(remainingMs / (60 * 60 * 1000));
  const mins = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
  const remainingLabel =
    hours > 0
      ? `${hours}h ${mins}m remaining`
      : mins > 0
        ? `${mins}m remaining`
        : `${Math.max(1, totalSeconds)}s remaining`;

  return {
    isExpired: false,
    remainingMs,
    remainingLabel,
    noticeText: `This update will only last 1 day — ${remainingLabel}`,
  };
}

export function canRequestNewUpdate(params: {
  hasUpdate: boolean;
  downloadAvailable?: boolean;
  downloadFailed: boolean;
}): boolean {
  return Boolean(params.hasUpdate && (params.downloadFailed || params.downloadAvailable === false));
}

export function resolveReleaseDownloadUrl(downloadUrl: string, baseOverride?: string): URL {
  const serviceBase = baseOverride ?? apiUrl("/");
  const windowOrigin =
    typeof window !== "undefined" &&
    typeof window.location?.origin === "string" &&
    /^https?:\/\//i.test(window.location.origin)
      ? window.location.origin + "/"
      : null;
  const originBase =
    serviceBase && /^https?:\/\//i.test(serviceBase)
      ? serviceBase
      : windowOrigin ?? "https://hutaotiktok-api-2abr.onrender.com/";
  return new URL(downloadUrl, originBase);
}

export function isValidReleaseDownloadUrl(
  downloadUrl: string | null | undefined,
  baseOverride?: string,
): boolean {
  if (typeof downloadUrl !== "string") return false;
  const trimmed = downloadUrl.trim();
  if (!trimmed || /[\u0000-\u0020\u007f]/.test(trimmed) || trimmed.startsWith("//")) {
    return false;
  }
  try {
    let resolved: URL;
    if (trimmed.startsWith("/")) {
      if (trimmed.length <= 1) return false;
      resolved = resolveReleaseDownloadUrl(trimmed, baseOverride);
    } else {
      if (!/^https:\/\//i.test(trimmed)) {
        return false;
      }
      resolved = new URL(trimmed);
    }
    return (
      resolved.protocol === "https:" &&
      !resolved.username &&
      !resolved.password &&
      Boolean(resolved.hostname)
    );
  } catch {
    return false;
  }
}

export function isDirectApkInstallUrl(downloadUrl: string, baseOverride?: string): boolean {
  if (!isValidReleaseDownloadUrl(downloadUrl, baseOverride)) {
    return false;
  }
  try {
    const releaseUrl = resolveReleaseDownloadUrl(downloadUrl, baseOverride);
    if (releaseUrl.protocol !== "https:" || releaseUrl.username || releaseUrl.password) {
      return false;
    }
    const serviceBase = baseOverride ?? apiUrl("/");
    const effectiveBase =
      serviceBase && /^https:\/\//i.test(serviceBase)
        ? serviceBase
        : typeof window !== "undefined" && /^https:\/\//i.test(window.location?.origin ?? "")
          ? window.location.origin + "/"
          : "";
    const isServiceDownload =
      effectiveBase.length > 0 &&
      releaseUrl.origin === new URL(effectiveBase).origin &&
      /^\/api\/app-updates\/\d+\/download$/.test(releaseUrl.pathname);
    const isDirectApk = releaseUrl.pathname.toLowerCase().endsWith(".apk");
    return isServiceDownload || isDirectApk;
  } catch {
    return false;
  }
}

export function getOrCreateInstallId(): string {
  try {
    const existing = localStorage.getItem(INSTALL_ID_KEY);
    if (existing && /^[A-Za-z0-9_-]{8,80}$/.test(existing)) {
      return existing;
    }
    const bytes = new Uint8Array(12);
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    const generated =
      "ht_" +
      Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    localStorage.setItem(INSTALL_ID_KEY, generated);
    return generated;
  } catch {
    return `ht_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function getNativeUpdateBridge(): NativeUpdateBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { AndroidStorageBridge?: NativeUpdateBridge }).AndroidStorageBridge;
}

let inFlightCheckIn: { stamp: string; promise: Promise<void> } | null = null;

export async function sendDeviceCheckIn(options?: { force?: boolean }): Promise<void> {
  const platform = Capacitor.isNativePlatform() ? Capacitor.getPlatform() : "web";
  if (import.meta.env.VITE_APP_MODE === "admin" || platform === "web") return;

  const native = getNativeInstalledAppInfo({ refresh: true });
  const { versionCode, versionName } = getInstalledAppVersion();
  const apkSha256 = native?.apkSha256 ? native.apkSha256 : null;
  const recognizedCode = getRecognizedReleaseCode(native);
  const recognizedVersionCode = recognizedCode > 0 ? recognizedCode : null;
  const cacheStamp = `${versionCode}:${versionName}:${apkSha256 ?? ""}:${recognizedVersionCode ?? 0}`;

  if (inFlightCheckIn) {
    if (inFlightCheckIn.stamp === cacheStamp) {
      return inFlightCheckIn.promise;
    }
    await inFlightCheckIn.promise.catch(() => {});
  }

  if (!options?.force) {
    try {
      const rawLast = localStorage.getItem(LAST_CHECKIN_KEY);
      if (rawLast) {
        const parsed = JSON.parse(rawLast) as { stamp?: string; at?: number };
        if (
          parsed.stamp === cacheStamp &&
          typeof parsed.at === "number" &&
          Date.now() - parsed.at < CHECKIN_INTERVAL_MS
        ) {
          return;
        }
      }
    } catch {
      /* proceed with check-in */
    }
  }

  const run = (async () => {
    let deviceModel: string | null = null;
    let androidVersion: string | null = null;
    try {
      const rawInfo = getNativeUpdateBridge()?.getDeviceInfo?.();
      if (rawInfo) {
        const parsed = JSON.parse(rawInfo) as { model?: string; androidVersion?: string };
        deviceModel = typeof parsed.model === "string" ? parsed.model : null;
        androidVersion = typeof parsed.androidVersion === "string" ? parsed.androidVersion : null;
      }
    } catch {
      /* optional metadata */
    }

    const installId = getOrCreateInstallId();

    const response = await fetch(apiUrl("/api/app-updates/check-in"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        installId,
        versionCode,
        versionName,
        platform,
        deviceModel,
        androidVersion,
        apkSha256,
        recognizedVersionCode,
      }),
    });
    if (response.ok) {
      try {
        localStorage.setItem(LAST_CHECKIN_KEY, JSON.stringify({ stamp: cacheStamp, at: Date.now() }));
      } catch {
        /* ignore storage errors */
      }
    }
  })();

  const tracked = run.finally(() => {
    if (inFlightCheckIn?.promise === tracked) {
      inFlightCheckIn = null;
    }
  });
  inFlightCheckIn = { stamp: cacheStamp, promise: tracked };
  return tracked;
}

export async function requestNewUpdate(payload: {
  release?: Pick<AvailableRelease, "id" | "versionCode" | "versionName"> | null;
  reason: "download_failed" | "download_unavailable" | "expired" | "manual";
  errorMessage?: string | null;
}): Promise<{ ok: boolean; request?: AdminUpdateRequest; error?: string }> {
  const installId = getOrCreateInstallId();
  const installed = getInstalledAppVersion();

  let deviceModel: string | null = null;
  let androidVersion: string | null = null;
  try {
    const rawInfo = getNativeUpdateBridge()?.getDeviceInfo?.();
    if (rawInfo) {
      const parsed = JSON.parse(rawInfo) as { model?: string; androidVersion?: string };
      deviceModel = typeof parsed.model === "string" ? parsed.model : null;
      androidVersion = typeof parsed.androidVersion === "string" ? parsed.androidVersion : null;
    }
  } catch {
    /* optional metadata */
  }

  try {
    const response = await fetch(apiUrl("/api/app-updates/request"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        installId,
        currentVersionCode: installed.versionCode,
        currentVersionName: installed.versionName,
        targetReleaseId: payload.release?.id ?? null,
        targetVersionCode: payload.release?.versionCode ?? null,
        targetVersionName: payload.release?.versionName ?? null,
        reason: payload.reason,
        errorMessage: payload.errorMessage ?? null,
        deviceModel,
        androidVersion,
      }),
    });
    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }
    if (!response.ok) {
      return {
        ok: false,
        error:
          typeof parsed.error === "string"
            ? parsed.error
            : `Could not submit update request (HTTP ${response.status}).`,
      };
    }
    return {
      ok: parsed.ok !== false,
      request: parsed.request as AdminUpdateRequest | undefined,
    };
  } catch (cause) {
    return {
      ok: false,
      error: cause instanceof Error ? cause.message : "Could not submit update request.",
    };
  }
}

async function readJsonResponseSafely(
  response: Response,
): Promise<{ ok: true; data: unknown } | { ok: false }> {
  const contentType = response.headers?.get?.("content-type")?.toLowerCase() ?? "";
  if (contentType && !contentType.includes("json")) {
    return { ok: false };
  }
  if (typeof response.text === "function") {
    const raw = await response.text();
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("<")) {
      return { ok: false };
    }
    try {
      return { ok: true, data: JSON.parse(trimmed) };
    } catch {
      return { ok: false };
    }
  }
  try {
    return { ok: true, data: await response.json() };
  } catch {
    return { ok: false };
  }
}

export async function fetchLatestRelease(): Promise<AvailableRelease | null> {
  const native = getNativeInstalledAppInfo({ refresh: true });
  const { versionCode, versionName } = getInstalledAppVersion();
  const query = new URLSearchParams({
    currentVersionCode: String(versionCode),
    currentVersionName: versionName,
  });
  if (native?.apkSha256) {
    query.set("apkSha256", native.apkSha256);
  }
  const response = await fetch(
    apiUrl(`/api/app-updates/latest?${query.toString()}`),
    { cache: "no-store" },
  );
  if (response.status === 404) return null;
  if (!response.ok) {
    const contentType = response.headers?.get?.("content-type")?.toLowerCase() ?? "";
    if (contentType.includes("html")) return null;
    throw new Error(`Update check failed with HTTP ${response.status}.`);
  }
  const parsed = await readJsonResponseSafely(response);
  if (!parsed.ok) return null;
  const payload: unknown = parsed.data;
  if (!isAvailableRelease(payload)) {
    throw new Error("The update service returned invalid release metadata.");
  }
  const normalized = normalizeAvailableRelease(payload as unknown as Record<string, unknown>);
  if (normalized.downloadAvailable !== false && !isValidReleaseDownloadUrl(normalized.downloadUrl)) {
    throw new Error("The update service returned an unsafe APK download URL.");
  }
  return normalized;
}

export async function fetchReleaseHistory(): Promise<AvailableRelease[]> {
  const response = await fetch(apiUrl("/api/app-updates/history"), { cache: "no-store" });
  if (response.status === 404) return [];
  if (!response.ok) {
    const contentType = response.headers?.get?.("content-type")?.toLowerCase() ?? "";
    if (contentType.includes("html")) return [];
    throw new Error(`Could not load release history (HTTP ${response.status}).`);
  }
  const parsed = await readJsonResponseSafely(response);
  if (!parsed.ok || !parsed.data || typeof parsed.data !== "object") return [];
  const payload = parsed.data as { releases?: unknown[] };
  if (!Array.isArray(payload.releases)) return [];
  return payload.releases
    .filter(isAvailableRelease)
    .map((item) => normalizeAvailableRelease(item as unknown as Record<string, unknown>));
}

export function trackReleaseDownload(releaseId: number): void {
  if (!Number.isSafeInteger(releaseId) || releaseId < 1) return;
  void fetch(apiUrl(`/api/app-updates/${releaseId}/track-download`), {
    method: "POST",
    keepalive: true,
  }).catch(() => {});
}

export function registerAppUpdateProgressListener(
  listener: (event: AppUpdateProgressEvent) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  window.onAppUpdateProgress ??= (rawPayload: string) => {
    try {
      const parsed = JSON.parse(rawPayload) as Partial<AppUpdateProgressEvent>;
      const validStatuses = new Set([
        "downloading",
        "verifying",
        "installing",
        "completed",
        "failed",
        "permission_required",
      ]);
      const status =
        typeof parsed.status === "string" && validStatuses.has(parsed.status)
          ? (parsed.status as AppUpdateProgressEvent["status"])
          : "downloading";
      const event: AppUpdateProgressEvent = {
        status,
        percent: clampPercent(typeof parsed.percent === "number" ? parsed.percent : 0),
        loadedBytes:
          typeof parsed.loadedBytes === "number" && parsed.loadedBytes > 0
            ? parsed.loadedBytes
            : undefined,
        totalBytes:
          typeof parsed.totalBytes === "number" && parsed.totalBytes > 0
            ? parsed.totalBytes
            : undefined,
        message: typeof parsed.message === "string" && parsed.message.trim() ? parsed.message.trim() : undefined,
      };
      progressListeners.forEach((cb) => cb(event));
    } catch {
      /* ignore malformed progress payload */
    }
  };

  progressListeners.add(listener);
  return () => {
    progressListeners.delete(listener);
  };
}

export function toDownloadProgressState(event: AppUpdateProgressEvent): DownloadProgressState {
  const statusText =
    event.message ||
    (event.status === "verifying"
      ? "Verifying APK integrity…"
      : event.status === "installing"
        ? "Opening Android installer…"
        : event.status === "completed"
          ? "Ready to install"
          : "Downloading update APK…");
  return {
    percent: event.percent,
    loadedBytes: event.loadedBytes,
    totalBytes: event.totalBytes,
    status: statusText,
  };
}

export function openReleaseDownloadInBrowser(
  downloadUrl: string,
  baseOverride?: string,
): void {
  if (!isValidReleaseDownloadUrl(downloadUrl, baseOverride)) {
    throw new Error("Invalid or unsafe APK download URL.");
  }
  const resolvedUrl = resolveReleaseDownloadUrl(downloadUrl, baseOverride).toString();
  const storageBridge = getNativeUpdateBridge();
  if (storageBridge?.openExternalUrl) {
    try {
      if (storageBridge.openExternalUrl(resolvedUrl)) return;
    } catch {
      /* fallback */
    }
  }
  const adminBridge =
    typeof window !== "undefined"
      ? (window as Window & { AndroidAdminBridge?: { openExternalUrl?: (u: string) => boolean } })
          .AndroidAdminBridge
      : undefined;
  if (adminBridge?.openExternalUrl) {
    try {
      if (adminBridge.openExternalUrl(resolvedUrl)) return;
    } catch {
      /* fallback */
    }
  }
  const opened = window.open(resolvedUrl, "_blank", "noopener,noreferrer");
  if (!opened) {
    window.location.href = resolvedUrl;
  }
}

export function recordPendingUpdateInstall(
  release: Pick<AvailableRelease, "versionCode">,
): void {
  const nativeInfo = getNativeInstalledAppInfo({ refresh: true });
  if (nativeInfo && nativeInfo.lastUpdateTime > 0) {
    writeJson(PENDING_INSTALL_KEY, {
      code: release.versionCode,
      lastUpdateTime: nativeInfo.lastUpdateTime,
    });
  }
}

export function startAppUpdateInstall(
  release: AvailableRelease,
): "started" | "opened_browser" | "permission_required" | "failed" {
  if (release.downloadAvailable === false || !isValidReleaseDownloadUrl(release.downloadUrl)) {
    return "failed";
  }
  const downloadUrl = resolveReleaseDownloadUrl(release.downloadUrl).toString();
  trackReleaseDownload(release.id);
  recordPendingUpdateInstall(release);

  const bridge = getNativeUpdateBridge();
  if (
    typeof bridge?.installAppUpdate === "function" &&
    isDirectApkInstallUrl(downloadUrl)
  ) {
    try {
      const result = bridge.installAppUpdate(downloadUrl, release.sha256 ?? "");
      if (result === "started" || result === "permission_required") {
        return result;
      }
      return "failed";
    } catch (error) {
      console.error("Native APK update install failed:", error);
      return "failed";
    }
  }

  openReleaseDownloadInBrowser(downloadUrl);
  return "opened_browser";
}
