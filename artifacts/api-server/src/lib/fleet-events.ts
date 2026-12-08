import crypto from "node:crypto";

export type FleetEventType =
  | "device_checkin"
  | "update_request"
  | "update_request_updated"
  | "release_changed"
  | "release_download"
  | "cloud_broadcast"
  | "database_switched";

export interface FleetEventPayload {
  id: string;
  type: FleetEventType;
  label: string;
  detail: string | null;
  at: string;
}

type FleetEventListener = (event: FleetEventPayload) => void;

const MAX_RECENT_ACTIVITY = 40;
const listeners = new Set<FleetEventListener>();
const recentActivity: FleetEventPayload[] = [];

const EVENT_LABELS: Record<FleetEventType, string> = {
  device_checkin: "Device check-in",
  update_request: "Update help request",
  update_request_updated: "Update request updated",
  release_changed: "App release updated",
  release_download: "APK download",
  cloud_broadcast: "Cloud broadcast sent",
  database_switched: "Database switched for all users",
};

export function getFleetSubscriberCount(): number {
  return listeners.size;
}

export function getRecentFleetActivity(limit = 30): FleetEventPayload[] {
  const safeLimit = Math.max(1, Math.min(limit, MAX_RECENT_ACTIVITY));
  return recentActivity.slice(0, safeLimit);
}

export function subscribeFleetEvents(listener: FleetEventListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitFleetEvent(type: FleetEventType, detail?: string | null): void {
  const trimmedDetail =
    typeof detail === "string" && detail.trim().length > 0
      ? detail.trim().slice(0, 140)
      : null;

  const payload: FleetEventPayload = {
    id: `${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
    type,
    label: EVENT_LABELS[type] ?? "Fleet activity",
    detail: trimmedDetail,
    at: new Date().toISOString(),
  };

  recentActivity.unshift(payload);
  if (recentActivity.length > MAX_RECENT_ACTIVITY) {
    recentActivity.length = MAX_RECENT_ACTIVITY;
  }

  for (const listener of Array.from(listeners)) {
    try {
      listener(payload);
    } catch {
      /* ignore listener errors so one broken stream never impacts others */
    }
  }
}
