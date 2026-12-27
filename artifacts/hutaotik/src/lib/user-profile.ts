import { apiUrl } from "./api-url";
import { getInstalledAppVersion, getOrCreateInstallId } from "./app-updates";
import { isDesktopPcEdition, isWebEdition } from "./web-edition";

export interface TaotikUserProfile {
  username: string;
  createdAt: string;
  syncedAt?: string;
}

export const USER_PROFILE_STORAGE_KEY = "taotik-user-profile-v1";
export const USER_PROFILE_CHANGED_EVENT = "taotik:user-profile-changed";

export function validateTaotikUsername(raw: string): {
  valid: boolean;
  normalized: string;
  error: string | null;
} {
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return { valid: false, normalized: "", error: "Please enter a username to continue." };
  }
  if (normalized.length < 2) {
    return { valid: false, normalized, error: "Username must be at least 2 characters." };
  }
  if (normalized.length > 24) {
    return { valid: false, normalized: normalized.slice(0, 24), error: "Username must be 24 characters or fewer." };
  }
  if (!/^[a-zA-Z0-9._\- ]+$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: "Use letters, numbers, spaces, dots, underscores, or hyphens.",
    };
  }
  return { valid: true, normalized, error: null };
}

export function loadUserProfile(): TaotikUserProfile | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(USER_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TaotikUserProfile>;
    if (typeof parsed.username !== "string") return null;
    const check = validateTaotikUsername(parsed.username);
    if (!check.valid) return null;
    return {
      username: check.normalized,
      createdAt: typeof parsed.createdAt === "string" ? parsed.createdAt : new Date().toISOString(),
      syncedAt: typeof parsed.syncedAt === "string" ? parsed.syncedAt : undefined,
    };
  } catch {
    return null;
  }
}

export function saveUserProfile(username: string): TaotikUserProfile {
  const check = validateTaotikUsername(username);
  if (!check.valid) {
    throw new Error(check.error || "Invalid username.");
  }
  const existing = loadUserProfile();
  const profile: TaotikUserProfile = {
    username: check.normalized,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    syncedAt: new Date().toISOString(),
  };
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(USER_PROFILE_STORAGE_KEY, JSON.stringify(profile));
    } catch {
      /* ignore */
    }
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(new CustomEvent(USER_PROFILE_CHANGED_EVENT, { detail: profile }));
    } catch {
      /* ignore */
    }
  }
  return profile;
}

export function onUserProfileChanged(
  listener: (profile: TaotikUserProfile | null) => void,
): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  const handler = (event: Event) => {
    const custom = event as CustomEvent<TaotikUserProfile | null>;
    listener(custom.detail ?? loadUserProfile());
  };
  window.addEventListener(USER_PROFILE_CHANGED_EVENT, handler);
  return () => window.removeEventListener(USER_PROFILE_CHANGED_EVENT, handler);
}

export async function syncUserProfileToServer(profile?: TaotikUserProfile | null): Promise<boolean> {
  const active = profile ?? loadUserProfile();
  if (!active) return false;
  try {
    const installId = getOrCreateInstallId();
    const version = getInstalledAppVersion();
    const platform = isDesktopPcEdition() ? "windows" : isWebEdition() ? "web" : "android";
    const res = await fetch(apiUrl("/api/app-updates/check-in"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        installId,
        username: active.username,
        versionCode: version.versionCode || 1,
        versionName: version.versionName || "1.3.5",
        platform,
        deviceModel:
          platform === "web"
            ? "Web Browser"
            : platform === "windows"
              ? "Windows PC"
              : "Android Device",
      }),
    });
    return res.ok || res.status === 204;
  } catch {
    return false;
  }
}
