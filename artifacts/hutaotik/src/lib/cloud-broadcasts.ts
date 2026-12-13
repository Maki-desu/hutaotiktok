import { apiUrl } from "@/lib/api-url";
import { notifyLocalCloudBroadcast } from "@/lib/notifications";
import { reportDatabaseHealth } from "@/lib/database-health-alert";
import type { DatabaseInactiveReason } from "@/lib/database-connection";

export type CloudBroadcastKind = "update" | "announcement";
export type CloudBroadcastAccent = "info" | "update" | "warning";

export interface ServerCloudBroadcast {
  id: string;
  kind: CloudBroadcastKind;
  versionName: string | null;
  title: string;
  message: string;
  accentType: CloudBroadcastAccent;
  actionUrl: string | null;
  sendPush: boolean;
  createdAt: string;
}

export interface LocalCloudBroadcast extends ServerCloudBroadcast {
  savedLocallyAt: string;
  seenAt: string | null;
}

export interface CloudVaultState {
  version: 1;
  items: LocalCloudBroadcast[];
  deletedIds: string[];
  notifiedIds: string[];
  lastSyncedAt: string | null;
  lastSyncStatus: "idle" | "online" | "offline";
}

export const CLOUD_VAULT_STORAGE_KEY = "hutaotik_cloud_vault_v1";
const CLOUD_VAULT_CHANGE_EVENT = "hutaotik:cloud-broadcasts-changed";
const MAX_LOCAL_ITEMS = 80;
const MAX_TOMBSTONE_IDS = 400;

function createEmptyVault(): CloudVaultState {
  return {
    version: 1,
    items: [],
    deletedIds: [],
    notifiedIds: [],
    lastSyncedAt: null,
    lastSyncStatus: "idle",
  };
}

function hasLocalStorage(): boolean {
  return typeof window !== "undefined" && typeof localStorage !== "undefined";
}

function sanitizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== "https:" ||
      parsed.username.length > 0 ||
      parsed.password.length > 0
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeServerItem(raw: unknown): ServerCloudBroadcast | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id.trim() : "";
  const title = typeof record.title === "string" ? record.title.trim() : "";
  const message = typeof record.message === "string" ? record.message.trim() : "";
  if (!id || !title || !message) return null;

  const kind: CloudBroadcastKind =
    record.kind === "announcement" ? "announcement" : "update";
  const accentType: CloudBroadcastAccent =
    record.accentType === "info" ||
    record.accentType === "update" ||
    record.accentType === "warning"
      ? record.accentType
      : kind === "update"
        ? "update"
        : "info";

  const createdRaw = typeof record.createdAt === "string" ? record.createdAt : "";
  const createdMs = Date.parse(createdRaw);
  const createdAt = Number.isFinite(createdMs)
    ? new Date(createdMs).toISOString()
    : new Date().toISOString();

  return {
    id,
    kind,
    versionName:
      typeof record.versionName === "string" && record.versionName.trim().length > 0
        ? record.versionName.trim().slice(0, 32)
        : null,
    title: title.slice(0, 120),
    message: message.slice(0, 3000),
    accentType,
    actionUrl: sanitizeHttpsUrl(record.actionUrl),
    sendPush: record.sendPush !== false,
    createdAt,
  };
}

function normalizeLocalItem(raw: unknown): LocalCloudBroadcast | null {
  const base = normalizeServerItem(raw);
  if (!base) return null;
  const record = raw as Record<string, unknown>;
  const savedLocallyAt =
    typeof record.savedLocallyAt === "string" && Number.isFinite(Date.parse(record.savedLocallyAt))
      ? record.savedLocallyAt
      : base.createdAt;
  const seenAt =
    typeof record.seenAt === "string" && Number.isFinite(Date.parse(record.seenAt))
      ? record.seenAt
      : null;

  return {
    ...base,
    savedLocallyAt,
    seenAt,
  };
}

export function loadCloudVault(): CloudVaultState {
  if (!hasLocalStorage()) return createEmptyVault();
  try {
    const raw = localStorage.getItem(CLOUD_VAULT_STORAGE_KEY);
    if (!raw) return createEmptyVault();
    const parsed = JSON.parse(raw) as Partial<CloudVaultState>;
    const deletedIds = Array.isArray(parsed.deletedIds)
      ? Array.from(
          new Set(
            parsed.deletedIds.filter(
              (entry): entry is string => typeof entry === "string" && entry.trim().length > 0,
            ),
          ),
        ).slice(-MAX_TOMBSTONE_IDS)
      : [];
    const deletedSet = new Set(deletedIds);

    const items = Array.isArray(parsed.items)
      ? parsed.items
          .map(normalizeLocalItem)
          .filter(
            (item): item is LocalCloudBroadcast =>
              item !== null && !deletedSet.has(item.id),
          )
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
          .slice(0, MAX_LOCAL_ITEMS)
      : [];

    const notifiedIds = Array.isArray(parsed.notifiedIds)
      ? Array.from(
          new Set(
            parsed.notifiedIds.filter(
              (entry): entry is string => typeof entry === "string" && entry.trim().length > 0,
            ),
          ),
        ).slice(-MAX_TOMBSTONE_IDS)
      : [];

    const lastSyncStatus =
      parsed.lastSyncStatus === "online" || parsed.lastSyncStatus === "offline"
        ? parsed.lastSyncStatus
        : "idle";

    return {
      version: 1,
      items,
      deletedIds,
      notifiedIds,
      lastSyncedAt: typeof parsed.lastSyncedAt === "string" ? parsed.lastSyncedAt : null,
      lastSyncStatus,
    };
  } catch {
    return createEmptyVault();
  }
}

function emitCloudVaultChanged(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(CLOUD_VAULT_CHANGE_EVENT));
  } catch {
    /* ignore */
  }
}

export function saveCloudVault(state: CloudVaultState): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.setItem(CLOUD_VAULT_STORAGE_KEY, JSON.stringify(state));
    emitCloudVaultChanged();
  } catch {
    /* ignore storage quota errors */
  }
}

export function onCloudBroadcastsChanged(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CLOUD_VAULT_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener(CLOUD_VAULT_CHANGE_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CLOUD_VAULT_CHANGE_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Merges incoming cloud items into the permanent local vault.
 * IMPORTANT: Never deletes existing local items if the server returns an empty list
 * (e.g., if the remote database was removed or wiped). Only user-initiated deletions
 * remove items from this device.
 */
export function mergeCloudBroadcastsIntoVault(
  current: CloudVaultState,
  incomingRaw: unknown[],
  nowIso = new Date().toISOString(),
): {
  next: CloudVaultState;
  newlyAdded: LocalCloudBroadcast[];
} {
  const deletedSet = new Set(current.deletedIds);
  const existingById = new Map<string, LocalCloudBroadcast>();
  for (const item of current.items) {
    if (!deletedSet.has(item.id)) {
      existingById.set(item.id, item);
    }
  }

  const newlyAdded: LocalCloudBroadcast[] = [];
  for (const rawEntry of incomingRaw) {
    const normalized = normalizeServerItem(rawEntry);
    if (!normalized) continue;
    if (deletedSet.has(normalized.id)) continue;

    const existing = existingById.get(normalized.id);
    if (existing) {
      existingById.set(normalized.id, {
        ...normalized,
        savedLocallyAt: existing.savedLocallyAt,
        seenAt: existing.seenAt,
      });
    } else {
      const localItem: LocalCloudBroadcast = {
        ...normalized,
        savedLocallyAt: nowIso,
        seenAt: null,
      };
      existingById.set(normalized.id, localItem);
      newlyAdded.push(localItem);
    }
  }

  const mergedItems = Array.from(existingById.values())
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, MAX_LOCAL_ITEMS);

  return {
    next: {
      ...current,
      items: mergedItems,
      lastSyncedAt: nowIso,
      lastSyncStatus: "online",
    },
    newlyAdded,
  };
}

export function deleteLocalCloudBroadcast(id: string): CloudVaultState {
  const trimmed = id.trim();
  const current = loadCloudVault();
  if (!trimmed) return current;

  const nextDeleted = Array.from(new Set([...current.deletedIds, trimmed])).slice(
    -MAX_TOMBSTONE_IDS,
  );
  const nextItems = current.items.filter((item) => item.id !== trimmed);

  const next: CloudVaultState = {
    ...current,
    items: nextItems,
    deletedIds: nextDeleted,
  };
  saveCloudVault(next);
  return next;
}

export function markAllCloudBroadcastsSeen(kind?: CloudBroadcastKind): CloudVaultState {
  const current = loadCloudVault();
  const nowIso = new Date().toISOString();
  let changed = false;
  const nextItems = current.items.map((item) => {
    if (item.seenAt !== null) return item;
    if (kind && item.kind !== kind) return item;
    changed = true;
    return { ...item, seenAt: nowIso };
  });

  if (!changed) return current;
  const next: CloudVaultState = {
    ...current,
    items: nextItems,
  };
  saveCloudVault(next);
  return next;
}

export function getUnseenCloudCount(vault: CloudVaultState = loadCloudVault()): number {
  return vault.items.reduce((count, item) => (item.seenAt === null ? count + 1 : count), 0);
}

let inFlightSync: Promise<{ vault: CloudVaultState; newlyAdded: LocalCloudBroadcast[]; ok: boolean }> | null =
  null;

export async function syncCloudBroadcastsFromServer(options?: {
  notify?: boolean;
}): Promise<{ vault: CloudVaultState; newlyAdded: LocalCloudBroadcast[]; ok: boolean }> {
  if (inFlightSync) return inFlightSync;
  const shouldNotify = options?.notify !== false;

  inFlightSync = (async () => {
    const current = loadCloudVault();
    try {
      const response = await fetch(apiUrl("/api/cloud-broadcasts/feed"), {
        cache: "no-store",
      });
      const contentType = response.headers?.get?.("content-type")?.toLowerCase() ?? "";
      if (!response.ok || (contentType && !contentType.includes("json"))) {
        const offlineState: CloudVaultState = {
          ...current,
          lastSyncStatus: "offline",
        };
        saveCloudVault(offlineState);
        return { vault: offlineState, newlyAdded: [], ok: false };
      }

      const data = (await response.json()) as {
        items?: unknown[];
        databaseActive?: boolean;
        databaseReason?: DatabaseInactiveReason | null;
      };
      if (typeof data?.databaseActive === "boolean") {
        reportDatabaseHealth({
          active: data.databaseActive,
          reason: data.databaseReason ?? null,
          notify: shouldNotify,
        });
      }
      const incoming = Array.isArray(data?.items) ? data.items : [];
      const { next, newlyAdded } = mergeCloudBroadcastsIntoVault(current, incoming);

      const notifiedSet = new Set(next.notifiedIds);
      if (shouldNotify) {
        for (const item of newlyAdded) {
          if (item.sendPush && !notifiedSet.has(item.id)) {
            notifyLocalCloudBroadcast(item);
            notifiedSet.add(item.id);
          }
        }
      } else {
        for (const item of newlyAdded) {
          notifiedSet.add(item.id);
        }
      }

      const finalState: CloudVaultState = {
        ...next,
        notifiedIds: Array.from(notifiedSet).slice(-MAX_TOMBSTONE_IDS),
      };
      saveCloudVault(finalState);
      return { vault: finalState, newlyAdded, ok: true };
    } catch {
      const offlineState: CloudVaultState = {
        ...current,
        lastSyncStatus: "offline",
      };
      saveCloudVault(offlineState);
      return { vault: offlineState, newlyAdded: [], ok: false };
    } finally {
      inFlightSync = null;
    }
  })();

  return inFlightSync;
}

export function triggerCloudBroadcastSync(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("hutaotik:sync-cloud-broadcasts"));
}
