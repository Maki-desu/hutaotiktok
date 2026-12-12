import { apiUrl } from "./api-url";
import { buildAdminAuthHeaders, type AdminAuthInput } from "./polls";

export type EventBannerTone = "maintenance" | "event" | "release";

export interface ScheduledEventBannerData {
  id: string;
  enabled: boolean;
  title: string;
  message: string;
  tone: EventBannerTone;
  startsAt: string | null;
  endsAt: string;
  updatedAt: string;
}

export function isEventBannerActiveNow(
  banner: ScheduledEventBannerData | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!banner || !banner.enabled || !banner.title.trim()) return false;
  const endMs = Date.parse(banner.endsAt);
  if (!Number.isFinite(endMs) || endMs <= nowMs) return false;
  if (banner.startsAt) {
    const startMs = Date.parse(banner.startsAt);
    if (Number.isFinite(startMs) && startMs > nowMs) return false;
  }
  return true;
}

export function formatCountdownLabel(msRemaining: number): string {
  if (!Number.isFinite(msRemaining) || msRemaining <= 0) return "0s";
  const totalSec = Math.floor(msRemaining / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m ${String(secs).padStart(2, "0")}s`;
  if (mins > 0) return `${mins}m ${String(secs).padStart(2, "0")}s`;
  return `${secs}s`;
}

export async function fetchActiveEventBanner(): Promise<ScheduledEventBannerData | null> {
  const res = await fetch(apiUrl("/api/event-banner/active"));
  if (!res.ok) return null;
  const data = (await res.json()) as { banner?: ScheduledEventBannerData | null };
  return data.banner ?? null;
}

export async function fetchAdminEventBanner(
  adminAuth: AdminAuthInput,
): Promise<ScheduledEventBannerData | null> {
  const res = await fetch(apiUrl("/api/admin/event-banner"), {
    headers: buildAdminAuthHeaders(adminAuth, false),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as {
    banner?: ScheduledEventBannerData | null;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || "Could not load scheduled banner.");
  return data.banner ?? null;
}

export async function saveAdminEventBanner(
  adminAuth: AdminAuthInput,
  payload: {
    enabled: boolean;
    title: string;
    message?: string;
    tone: EventBannerTone;
    startsAt?: string | null;
    endsAt: string;
  },
): Promise<ScheduledEventBannerData> {
  const res = await fetch(apiUrl("/api/admin/event-banner"), {
    method: "PUT",
    headers: buildAdminAuthHeaders(adminAuth, true),
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    banner?: ScheduledEventBannerData;
    error?: string;
  };
  if (!res.ok || !data.banner) throw new Error(data.error || "Could not save scheduled banner.");
  return data.banner;
}

export async function deleteAdminEventBanner(adminAuth: AdminAuthInput): Promise<void> {
  const res = await fetch(apiUrl("/api/admin/event-banner"), {
    method: "DELETE",
    headers: buildAdminAuthHeaders(adminAuth, false),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Could not clear scheduled banner.");
  }
}
