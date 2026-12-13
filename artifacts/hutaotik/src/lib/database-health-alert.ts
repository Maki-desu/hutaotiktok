import {
  fetchDatabaseStatus,
  type DatabaseInactiveReason,
  type DatabaseStatusResponse,
} from "@/lib/database-connection";
import { notifyDatabaseInactive } from "@/lib/notifications";

export const DISCORD_DATABASE_INVITE_URL = "https://discord.gg/wu6ndP3Qgf";
export const DB_INACTIVE_ALERT_STORAGE_KEY = "hutaotik_db_inactive_alert_v1";

const DB_HEALTH_CHANGE_EVENT = "hutaotik:db-health-changed";
const PUSH_COOLDOWN_MS = 12 * 60 * 60 * 1000;

export type DatabaseHealthStateKind = "unknown" | "active" | "inactive";

export interface DatabaseHealthAlertState {
  status: DatabaseHealthStateKind;
  reason: DatabaseInactiveReason | null;
  checkedAt: string | null;
  dismissedBanner: boolean;
}

interface PersistedAlertMeta {
  lastPushAt: number | null;
  dismissed: boolean;
  lastStatus: DatabaseHealthStateKind;
}

function hasLocalStorage(): boolean {
  return typeof window !== "undefined" && typeof localStorage !== "undefined";
}

function readPersistedMeta(): PersistedAlertMeta {
  if (!hasLocalStorage()) {
    return { lastPushAt: null, dismissed: false, lastStatus: "unknown" };
  }
  try {
    const raw = localStorage.getItem(DB_INACTIVE_ALERT_STORAGE_KEY);
    if (!raw) return { lastPushAt: null, dismissed: false, lastStatus: "unknown" };
    const parsed = JSON.parse(raw) as Partial<PersistedAlertMeta>;
    const lastStatus: DatabaseHealthStateKind =
      parsed.lastStatus === "active" || parsed.lastStatus === "inactive"
        ? parsed.lastStatus
        : "unknown";
    return {
      lastPushAt:
        typeof parsed.lastPushAt === "number" && Number.isFinite(parsed.lastPushAt)
          ? parsed.lastPushAt
          : null,
      dismissed: parsed.dismissed === true,
      lastStatus,
    };
  } catch {
    return { lastPushAt: null, dismissed: false, lastStatus: "unknown" };
  }
}

function writePersistedMeta(meta: PersistedAlertMeta): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.setItem(DB_INACTIVE_ALERT_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    /* ignore quota errors */
  }
}

let currentState: DatabaseHealthAlertState = {
  status: "unknown",
  reason: null,
  checkedAt: null,
  dismissedBanner: readPersistedMeta().dismissed,
};

function emitChange(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(DB_HEALTH_CHANGE_EVENT));
  } catch {
    /* ignore */
  }
}

export function getDatabaseHealthAlertState(): DatabaseHealthAlertState {
  return currentState;
}

export function onDatabaseHealthChanged(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(DB_HEALTH_CHANGE_EVENT, listener);
  return () => {
    window.removeEventListener(DB_HEALTH_CHANGE_EVENT, listener);
  };
}

export function dismissDatabaseInactiveBanner(): DatabaseHealthAlertState {
  const meta = readPersistedMeta();
  writePersistedMeta({ ...meta, dismissed: true });
  currentState = { ...currentState, dismissedBanner: true };
  emitChange();
  return currentState;
}

export function evaluateStatusResponseActive(status: DatabaseStatusResponse): {
  active: boolean;
  reason: DatabaseInactiveReason | null;
} {
  if (typeof status.dbActive === "boolean") {
    return {
      active: status.dbActive,
      reason: status.dbActive ? null : (status.dbInactiveReason ?? (status.mode === "removed" ? "removed" : status.mode === "fallback" ? "fallback" : "unreachable")),
    };
  }
  if (status.connected && status.mode === "connected") {
    return { active: true, reason: null };
  }
  return {
    active: false,
    reason: status.mode === "removed" ? "removed" : status.mode === "fallback" ? "fallback" : "unreachable",
  };
}

/**
 * Quiet offline/fallback gate: when no live database server is connected
 * (standalone, offline, or fallback mode), suppress intrusive global warning banners.
 */
export function shouldDisplayDatabaseInactiveBanner(
  state: DatabaseHealthAlertState,
  currentPath: string,
): boolean {
  if (
    state.status !== "inactive" ||
    state.dismissedBanner ||
    currentPath === "/admin"
  ) {
    return false;
  }
  // Quiet offline fallback: never show global warning banners when no live database is configured or reachable.
  if (state.reason === "fallback" || state.reason === "unreachable" || state.reason === null) {
    return false;
  }
  return true;
}

/**
 * Quiet OPT menu warning gate: keep the OPT trigger neutral in offline/fallback mode.
 */
export function shouldShowOptDatabaseWarning(
  state: DatabaseHealthAlertState,
): boolean {
  if (state.status !== "inactive") return false;
  return state.reason === "removed";
}

export function reportDatabaseHealth(input: {
  active: boolean;
  reason?: DatabaseInactiveReason | null;
  notify?: boolean;
  nowMs?: number;
}): { state: DatabaseHealthAlertState; pushedNotification: boolean } {
  const nowMs = input.nowMs ?? Date.now();
  const checkedAt = new Date(nowMs).toISOString();
  const prevMeta = readPersistedMeta();

  if (input.active) {
    const nextMeta: PersistedAlertMeta = {
      lastPushAt: null,
      dismissed: false,
      lastStatus: "active",
    };
    writePersistedMeta(nextMeta);
    currentState = {
      status: "active",
      reason: null,
      checkedAt,
      dismissedBanner: false,
    };
    emitChange();
    return { state: currentState, pushedNotification: false };
  }

  const transitionedFromActive = prevMeta.lastStatus === "active";
  const dismissedBanner = transitionedFromActive ? false : prevMeta.dismissed;
  const isQuietFallback = input.reason === "fallback";
  const shouldNotify = input.notify !== false && !isQuietFallback;
  const cooldownExpired =
    prevMeta.lastPushAt === null || nowMs - prevMeta.lastPushAt >= PUSH_COOLDOWN_MS;

  let pushedNotification = false;
  let nextLastPushAt = prevMeta.lastPushAt;

  if (shouldNotify && (transitionedFromActive || cooldownExpired)) {
    pushedNotification = notifyDatabaseInactive(input.reason ?? null);
    if (pushedNotification) {
      nextLastPushAt = nowMs;
    }
  }

  writePersistedMeta({
    lastPushAt: nextLastPushAt,
    dismissed: dismissedBanner,
    lastStatus: "inactive",
  });

  currentState = {
    status: "inactive",
    reason: input.reason ?? "unreachable",
    checkedAt,
    dismissedBanner,
  };
  emitChange();
  return { state: currentState, pushedNotification };
}

let inFlightCheck: Promise<DatabaseHealthAlertState> | null = null;

export async function checkDatabaseHealthStatus(options?: {
  force?: boolean;
  notify?: boolean;
}): Promise<DatabaseHealthAlertState> {
  if (inFlightCheck && !options?.force) return inFlightCheck;

  inFlightCheck = (async () => {
    try {
      const status = await fetchDatabaseStatus({ fresh: options?.force });
      const evaluated = evaluateStatusResponseActive(status);
      const { state } = reportDatabaseHealth({
        active: evaluated.active,
        reason: evaluated.reason,
        notify: options?.notify,
      });
      return state;
    } catch {
      // Transient network error or API cold-start: keep current state without false alarms.
      return currentState;
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

export function resetDatabaseHealthAlertForTests(): void {
  if (hasLocalStorage()) {
    try {
      localStorage.removeItem(DB_INACTIVE_ALERT_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
  currentState = {
    status: "unknown",
    reason: null,
    checkedAt: null,
    dismissedBanner: false,
  };
}
