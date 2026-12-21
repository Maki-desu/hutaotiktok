import { useEffect, useState } from "react";
import { apiUrl } from "./api-url";
import { buildAdminAuthHeaders, type AdminAuthInput } from "./polls";

export type SnowIntensity = "gentle" | "normal" | "heavy";

export interface SeasonalThemeConfig {
  christmasEnabled: boolean;
  snowIntensity: SnowIntensity;
  updatedAt: string | null;
}

export interface EffectiveSeasonalTheme {
  christmasEnabled: boolean;
  snowIntensity: SnowIntensity;
  snowHiddenByUser: boolean;
  festiveActive: boolean;
  snowActive: boolean;
  updatedAt: string | null;
}

export const SEASONAL_THEME_CACHE_KEY = "hutaotik-seasonal-theme-cache-v1";
export const SEASONAL_SNOW_HIDDEN_KEY = "hutaotik-seasonal-snow-hidden-v1";
export const SEASONAL_THEME_CHANGED_EVENT = "hutaotik:seasonal-theme-changed";

export const DEFAULT_SEASONAL_THEME_CONFIG: SeasonalThemeConfig = {
  christmasEnabled: false,
  snowIntensity: "normal",
  updatedAt: null,
};

const POLL_INTERVAL_MS = 60_000;

export function normalizeSnowIntensity(raw: unknown): SnowIntensity {
  if (typeof raw === "string") {
    const lower = raw.trim().toLowerCase();
    if (lower === "gentle" || lower === "normal" || lower === "heavy") {
      return lower;
    }
  }
  return "normal";
}

export function normalizeSeasonalThemeConfig(
  raw: unknown,
): SeasonalThemeConfig {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_SEASONAL_THEME_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const updatedAt =
    typeof obj.updatedAt === "string" && Number.isFinite(Date.parse(obj.updatedAt))
      ? new Date(Date.parse(obj.updatedAt)).toISOString()
      : null;
  return {
    christmasEnabled: obj.christmasEnabled === true,
    snowIntensity: normalizeSnowIntensity(obj.snowIntensity),
    updatedAt,
  };
}

export function deriveEffectiveSeasonalTheme(
  config: SeasonalThemeConfig,
  snowHiddenByUser: boolean,
): EffectiveSeasonalTheme {
  const festiveActive = config.christmasEnabled === true;
  const hidden = snowHiddenByUser === true;
  return {
    christmasEnabled: festiveActive,
    snowIntensity: normalizeSnowIntensity(config.snowIntensity),
    snowHiddenByUser: hidden,
    festiveActive,
    snowActive: festiveActive && !hidden,
    updatedAt: config.updatedAt ?? null,
  };
}

export function loadCachedSeasonalTheme(): SeasonalThemeConfig {
  if (typeof localStorage === "undefined") {
    return { ...DEFAULT_SEASONAL_THEME_CONFIG };
  }
  try {
    const raw = localStorage.getItem(SEASONAL_THEME_CACHE_KEY);
    if (!raw) return { ...DEFAULT_SEASONAL_THEME_CONFIG };
    return normalizeSeasonalThemeConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SEASONAL_THEME_CONFIG };
  }
}

export function saveCachedSeasonalTheme(
  config: SeasonalThemeConfig,
): SeasonalThemeConfig {
  const normalized = normalizeSeasonalThemeConfig(config);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(SEASONAL_THEME_CACHE_KEY, JSON.stringify(normalized));
    } catch {
      /* ignore restricted storage */
    }
  }
  emitSeasonalThemeChanged();
  return normalized;
}

export function loadSnowHiddenByUser(): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(SEASONAL_SNOW_HIDDEN_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveSnowHiddenByUser(hidden: boolean): boolean {
  const next = hidden === true;
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(SEASONAL_SNOW_HIDDEN_KEY, next ? "true" : "false");
    } catch {
      /* ignore restricted storage */
    }
  }
  emitSeasonalThemeChanged();
  return next;
}

export function getEffectiveSeasonalTheme(): EffectiveSeasonalTheme {
  return deriveEffectiveSeasonalTheme(
    loadCachedSeasonalTheme(),
    loadSnowHiddenByUser(),
  );
}

function emitSeasonalThemeChanged(): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") {
    return;
  }
  try {
    window.dispatchEvent(
      new CustomEvent(SEASONAL_THEME_CHANGED_EVENT, {
        detail: getEffectiveSeasonalTheme(),
      }),
    );
  } catch {
    /* ignore */
  }
}

export function onSeasonalThemeChanged(
  listener: (state: EffectiveSeasonalTheme) => void,
): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  const handler = (event: Event) => {
    const custom = event as CustomEvent<EffectiveSeasonalTheme>;
    listener(custom.detail ?? getEffectiveSeasonalTheme());
  };
  const storageHandler = (event: StorageEvent) => {
    if (
      event.key === SEASONAL_THEME_CACHE_KEY ||
      event.key === SEASONAL_SNOW_HIDDEN_KEY
    ) {
      listener(getEffectiveSeasonalTheme());
    }
  };
  window.addEventListener(SEASONAL_THEME_CHANGED_EVENT, handler);
  window.addEventListener("storage", storageHandler);
  return () => {
    window.removeEventListener(SEASONAL_THEME_CHANGED_EVENT, handler);
    window.removeEventListener("storage", storageHandler);
  };
}

let inFlightFetch: Promise<SeasonalThemeConfig | null> | null = null;

export async function fetchActiveSeasonalTheme(): Promise<SeasonalThemeConfig | null> {
  if (inFlightFetch) return inFlightFetch;
  inFlightFetch = (async () => {
    try {
      const res = await fetch(apiUrl("/api/seasonal-theme/active"), {
        cache: "no-store",
      });
      if (!res.ok) return null;
      const data = await res.json();
      const normalized = normalizeSeasonalThemeConfig(data);
      const prev = loadCachedSeasonalTheme();
      const changed =
        prev.christmasEnabled !== normalized.christmasEnabled ||
        prev.snowIntensity !== normalized.snowIntensity ||
        prev.updatedAt !== normalized.updatedAt;
      if (changed) {
        saveCachedSeasonalTheme(normalized);
      }
      return normalized;
    } catch {
      return null;
    } finally {
      inFlightFetch = null;
    }
  })();
  return inFlightFetch;
}

export async function fetchAdminSeasonalTheme(
  adminAuth: AdminAuthInput,
): Promise<SeasonalThemeConfig> {
  const res = await fetch(apiUrl("/api/admin/seasonal-theme"), {
    headers: buildAdminAuthHeaders(adminAuth, false),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as {
    config?: unknown;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || "Could not load seasonal theme.");
  }
  return normalizeSeasonalThemeConfig(data.config);
}

export async function saveAdminSeasonalTheme(
  adminAuth: AdminAuthInput,
  payload: {
    christmasEnabled: boolean;
    snowIntensity: SnowIntensity;
  },
): Promise<SeasonalThemeConfig> {
  const res = await fetch(apiUrl("/api/admin/seasonal-theme"), {
    method: "PUT",
    headers: buildAdminAuthHeaders(adminAuth, true),
    body: JSON.stringify({
      christmasEnabled: payload.christmasEnabled === true,
      snowIntensity: normalizeSnowIntensity(payload.snowIntensity),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    config?: unknown;
    error?: string;
  };
  if (!res.ok || !data.config) {
    throw new Error(data.error || "Could not save seasonal theme.");
  }
  return saveCachedSeasonalTheme(normalizeSeasonalThemeConfig(data.config));
}

export function useSeasonalTheme(options?: { poll?: boolean }): EffectiveSeasonalTheme {
  const shouldPoll = options?.poll !== false;
  const [state, setState] = useState<EffectiveSeasonalTheme>(() =>
    getEffectiveSeasonalTheme(),
  );

  useEffect(() => {
    setState(getEffectiveSeasonalTheme());
    const unsub = onSeasonalThemeChanged((next) => {
      setState(next);
    });

    if (!shouldPoll) {
      return unsub;
    }

    void fetchActiveSeasonalTheme();

    const handleFocus = () => {
      void fetchActiveSeasonalTheme();
    };
    const handleVisibility = () => {
      if (typeof document !== "undefined" && !document.hidden) {
        void fetchActiveSeasonalTheme();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    const intervalId = window.setInterval(() => {
      if (!document.hidden) {
        void fetchActiveSeasonalTheme();
      }
    }, POLL_INTERVAL_MS);

    return () => {
      unsub();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(intervalId);
    };
  }, [shouldPoll]);

  return state;
}
