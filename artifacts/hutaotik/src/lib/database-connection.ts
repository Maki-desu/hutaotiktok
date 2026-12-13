import { apiUrl } from "@/lib/api-url";

export type DatabaseConnectionMode = "connected" | "fallback" | "removed";
export type DatabaseConnectionSource = "env" | "custom" | "none";
export type DatabaseLastAction = "initial" | "connected" | "removed" | "restored" | "redone";
export type DatabaseAuthMode = "env" | "claimed" | "unclaimed";

export interface DatabaseConnectionSummary {
  mode: DatabaseConnectionMode;
  source: DatabaseConnectionSource;
  maskedUrl: string | null;
  host: string | null;
  databaseName: string | null;
}

export type DatabaseInactiveReason = "removed" | "fallback" | "unreachable";

export interface DatabaseStatusResponse extends DatabaseConnectionSummary {
  connected: boolean;
  isUsingMockDb: boolean;
  dbActive?: boolean;
  dbReachable?: boolean;
  dbInactiveReason?: DatabaseInactiveReason | null;
  dbCheckedAt?: string | null;
  dbErrorSummary?: string | null;
  canUndo: boolean;
  canRedo: boolean;
  previousSummary: DatabaseConnectionSummary | null;
  redoSummary: DatabaseConnectionSummary | null;
  lastAction: DatabaseLastAction;
  lastChangedAt: string | null;
  authMode: DatabaseAuthMode;
  authorized: boolean;
  renderPersistenceConfigured?: boolean;
  connectedUsersCount?: number;
}

export interface TableMigrationStat {
  table: string;
  sourceRows: number;
  copiedRows: number;
  skipped: boolean;
}

export type DatabaseMigrationStatus =
  | "migrated"
  | "skipped_requested_fresh"
  | "skipped_source_offline"
  | "skipped_no_source";

export interface DatabaseMigrationReport {
  attempted: boolean;
  status: DatabaseMigrationStatus;
  sourceReachable: boolean;
  tablesMigrated: number;
  totalSourceRows: number;
  totalRowsCopied: number;
  durationMs: number;
  tables: TableMigrationStat[];
  warning: string | null;
}

export type RenderSyncStatus = "synced" | "not_configured" | "failed";

export interface RenderEnvSyncResult {
  status: RenderSyncStatus;
  persisted: boolean;
  message: string;
}

export interface MigrateAndSwitchResponse {
  ok: true;
  status: DatabaseStatusResponse;
  migration: DatabaseMigrationReport;
  renderSync: RenderEnvSyncResult;
  connectedUsersCount?: number;
}

export interface TestDatabaseResponse {
  ok: true;
  latencyMs: number;
  maskedUrl: string;
  host: string;
  databaseName: string;
}

/**
 * Keep the admin session token strictly in JS memory — never in localStorage
 * or sessionStorage.
 */
let memoryDbAdminToken: string | null = null;

export function hasDatabaseAuthToken(): boolean {
  return memoryDbAdminToken !== null;
}

export function setDatabaseAuthToken(token: string | null): void {
  memoryDbAdminToken = token;
}

export function clearDatabaseAuthToken(): void {
  memoryDbAdminToken = null;
}

function getEmbeddedAdminKey(): string | null {
  if (import.meta.env.VITE_APP_MODE !== "admin") return null;
  const key = (import.meta.env.VITE_ADMIN_APP_KEY ?? "").trim();
  return key.length >= 16 ? key : null;
}

function buildAuthHeaders(includeJsonContentType = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJsonContentType) {
    headers["Content-Type"] = "application/json";
  }
  if (memoryDbAdminToken) {
    headers.Authorization = `Bearer ${memoryDbAdminToken}`;
  } else {
    const embeddedKey = getEmbeddedAdminKey();
    if (embeddedKey) {
      headers["x-admin-key"] = embeddedKey;
    }
  }
  return headers;
}

export function normalizeDatabaseLinkInput(rawInput: string): string {
  let cleaned = rawInput.trim().replace(/^["'`]+|["'`]+$/g, "").trim();
  if (/^DATABASE_URL\s*=\s*/i.test(cleaned)) {
    cleaned = cleaned
      .replace(/^DATABASE_URL\s*=\s*/i, "")
      .trim()
      .replace(/^["'`]+|["'`]+$/g, "")
      .trim();
  }
  return cleaned;
}

export function maskDatabaseLinkPreview(rawUrl: string): string {
  try {
    const parsed = new URL(normalizeDatabaseLinkInput(rawUrl));
    const userPart = parsed.username ? `${decodeURIComponent(parsed.username)}:****@` : "";
    const portPart = parsed.port ? `:${parsed.port}` : "";
    const dbPath = parsed.pathname && parsed.pathname !== "/" ? parsed.pathname : "";
    return `${parsed.protocol}//${userPart}${parsed.hostname}${portPart}${dbPath}`;
  } catch {
    return "postgresql://****";
  }
}

export function validateDatabaseLinkInput(rawInput: string): string | null {
  const trimmed = normalizeDatabaseLinkInput(rawInput);
  if (!trimmed) {
    return "Paste a PostgreSQL database link first.";
  }
  if (/[\r\n\t\0\s]/.test(trimmed)) {
    return "Database link cannot contain spaces or line breaks.";
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return "Invalid link format. Example: postgresql://user:password@host:5432/database";
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    return "Only PostgreSQL links starting with postgresql:// or postgres:// are supported.";
  }
  const host = parsed.hostname.toLowerCase();
  if (!host) {
    return "Database link is missing a host name.";
  }
  if (/^dpg-[a-z0-9-]+$/i.test(host) && !host.includes(".")) {
    return "That is a Render internal host. Paste the External Database URL instead.";
  }
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return "Local or internal hosts cannot be used. Paste a publicly reachable PostgreSQL link.";
  }
  return null;
}

export function formatDatabaseHttpError(
  status: number,
  serverError?: string | null,
): string {
  const trimmed = typeof serverError === "string" ? serverError.trim() : "";
  if (trimmed) return trimmed;
  if (status === 404) {
    return "Database Connection API is not available on this server yet (404). Deploy the latest API server update to Render and try again.";
  }
  if (status === 502 || status === 503 || status === 504) {
    return `The API server is waking up or temporarily unavailable (${status}). Wait a few seconds and try again.`;
  }
  if (status === 401) {
    return "Unlock Database Controls with your admin passcode first.";
  }
  return `Server returned an unexpected error (${status}). Please try again.`;
}

async function safeFetch(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    throw new Error(
      "Could not reach the API server. Check your internet connection or wait for the server to wake up.",
    );
  }
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const contentType = res.headers?.get?.("content-type")?.toLowerCase() ?? "";
  let data: { error?: string } & Partial<T> = {};
  if (!contentType || contentType.includes("json")) {
    const raw = await res.text().catch(() => "");
    const trimmed = raw.trim();
    if (trimmed && !trimmed.startsWith("<")) {
      try {
        data = JSON.parse(trimmed) as { error?: string } & Partial<T>;
      } catch {
        data = {};
      }
    }
  }
  if (!res.ok) {
    if (res.status === 401) {
      memoryDbAdminToken = null;
    }
    throw new Error(formatDatabaseHttpError(res.status, data.error));
  }
  if (contentType && !contentType.includes("json")) {
    throw new Error("Could not reach the API server. Running in offline standalone mode.");
  }
  return data as T;
}

export async function fetchDatabaseStatus(options?: {
  fresh?: boolean;
}): Promise<DatabaseStatusResponse> {
  const path = options?.fresh ? "/api/database/status?fresh=1" : "/api/database/status";
  const authHeaders = buildAuthHeaders(false);
  const res = await safeFetch(apiUrl(path), {
    cache: "no-store",
    headers: Object.keys(authHeaders).length > 0 ? authHeaders : undefined,
  });
  return parseJsonResponse<DatabaseStatusResponse>(res);
}

export async function setupDatabaseAdminPasscode(
  passcode: string,
): Promise<{ token: string; authMode: DatabaseAuthMode }> {
  const res = await safeFetch(apiUrl("/api/database/auth/setup"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ passcode }),
  });
  const data = await parseJsonResponse<{ token: string; authMode: DatabaseAuthMode }>(res);
  memoryDbAdminToken = data.token;
  return data;
}

export async function unlockDatabaseAdmin(
  passcode: string,
): Promise<{ token: string; authMode: DatabaseAuthMode }> {
  const res = await safeFetch(apiUrl("/api/database/auth/unlock"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ passcode }),
  });
  const data = await parseJsonResponse<{ token: string; authMode: DatabaseAuthMode }>(res);
  memoryDbAdminToken = data.token;
  return data;
}

export async function testDatabaseLink(url: string): Promise<TestDatabaseResponse> {
  const normalized = normalizeDatabaseLinkInput(url);
  const res = await safeFetch(apiUrl("/api/database/test"), {
    method: "POST",
    headers: buildAuthHeaders(),
    body: JSON.stringify({ url: normalized }),
  });
  return parseJsonResponse<TestDatabaseResponse>(res);
}

export async function connectDatabaseLink(
  url: string,
): Promise<DatabaseStatusResponse> {
  const normalized = normalizeDatabaseLinkInput(url);
  const res = await safeFetch(apiUrl("/api/database/connect"), {
    method: "POST",
    headers: buildAuthHeaders(),
    body: JSON.stringify({ url: normalized, confirmDataLoss: true }),
  });
  const data = await parseJsonResponse<{ status: DatabaseStatusResponse }>(res);
  return data.status;
}

export async function migrateAndSwitchDatabaseLink(
  url: string,
  options?: { migrateData?: boolean; syncToRender?: boolean },
): Promise<MigrateAndSwitchResponse> {
  const normalized = normalizeDatabaseLinkInput(url);
  const migrateData = options?.migrateData !== false;
  const syncToRender = options?.syncToRender !== false;
  const res = await safeFetch(apiUrl("/api/database/migrate-and-switch"), {
    method: "POST",
    headers: buildAuthHeaders(),
    body: JSON.stringify({
      url: normalized,
      migrateData,
      syncToRender,
      confirmDataLoss: !migrateData,
    }),
  });
  return parseJsonResponse<MigrateAndSwitchResponse>(res);
}

export async function removeDatabaseLink(): Promise<DatabaseStatusResponse> {
  const res = await safeFetch(apiUrl("/api/database/remove"), {
    method: "POST",
    headers: buildAuthHeaders(),
    body: JSON.stringify({ confirmDataLoss: true }),
  });
  const data = await parseJsonResponse<{ status: DatabaseStatusResponse }>(res);
  return data.status;
}

export async function restorePreviousDatabase(): Promise<DatabaseStatusResponse> {
  const res = await safeFetch(apiUrl("/api/database/restore"), {
    method: "POST",
    headers: buildAuthHeaders(),
  });
  const data = await parseJsonResponse<{ status: DatabaseStatusResponse }>(res);
  return data.status;
}

export async function redoDatabaseChange(): Promise<DatabaseStatusResponse> {
  const res = await safeFetch(apiUrl("/api/database/redo"), {
    method: "POST",
    headers: buildAuthHeaders(),
  });
  const data = await parseJsonResponse<{ status: DatabaseStatusResponse }>(res);
  return data.status;
}
