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

export interface DatabaseStatusResponse extends DatabaseConnectionSummary {
  connected: boolean;
  isUsingMockDb: boolean;
  canUndo: boolean;
  canRedo: boolean;
  previousSummary: DatabaseConnectionSummary | null;
  redoSummary: DatabaseConnectionSummary | null;
  lastAction: DatabaseLastAction;
  lastChangedAt: string | null;
  authMode: DatabaseAuthMode;
  authorized: boolean;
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

function buildAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (memoryDbAdminToken) {
    headers.Authorization = `Bearer ${memoryDbAdminToken}`;
  }
  return headers;
}

export function maskDatabaseLinkPreview(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    const userPart = parsed.username ? `${decodeURIComponent(parsed.username)}:****@` : "";
    const portPart = parsed.port ? `:${parsed.port}` : "";
    const dbPath = parsed.pathname && parsed.pathname !== "/" ? parsed.pathname : "";
    return `${parsed.protocol}//${userPart}${parsed.hostname}${portPart}${dbPath}`;
  } catch {
    return "postgresql://****";
  }
}

export function validateDatabaseLinkInput(rawInput: string): string | null {
  const trimmed = rawInput.trim();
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

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    if (res.status === 401) {
      memoryDbAdminToken = null;
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function fetchDatabaseStatus(): Promise<DatabaseStatusResponse> {
  const res = await fetch(apiUrl("/api/database/status"), {
    headers: memoryDbAdminToken
      ? { Authorization: `Bearer ${memoryDbAdminToken}` }
      : undefined,
  });
  return parseJsonResponse<DatabaseStatusResponse>(res);
}

export async function setupDatabaseAdminPasscode(
  passcode: string,
): Promise<{ token: string; authMode: DatabaseAuthMode }> {
  const res = await fetch(apiUrl("/api/database/auth/setup"), {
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
  const res = await fetch(apiUrl("/api/database/auth/unlock"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ passcode }),
  });
  const data = await parseJsonResponse<{ token: string; authMode: DatabaseAuthMode }>(res);
  memoryDbAdminToken = data.token;
  return data;
}

export async function testDatabaseLink(url: string): Promise<TestDatabaseResponse> {
  const res = await fetch(apiUrl("/api/database/test"), {
    method: "POST",
    headers: buildAuthHeaders(),
    body: JSON.stringify({ url: url.trim() }),
  });
  return parseJsonResponse<TestDatabaseResponse>(res);
}

export async function connectDatabaseLink(
  url: string,
): Promise<DatabaseStatusResponse> {
  const res = await fetch(apiUrl("/api/database/connect"), {
    method: "POST",
    headers: buildAuthHeaders(),
    body: JSON.stringify({ url: url.trim(), confirmDataLoss: true }),
  });
  const data = await parseJsonResponse<{ status: DatabaseStatusResponse }>(res);
  return data.status;
}

export async function removeDatabaseLink(): Promise<DatabaseStatusResponse> {
  const res = await fetch(apiUrl("/api/database/remove"), {
    method: "POST",
    headers: buildAuthHeaders(),
    body: JSON.stringify({ confirmDataLoss: true }),
  });
  const data = await parseJsonResponse<{ status: DatabaseStatusResponse }>(res);
  return data.status;
}

export async function restorePreviousDatabase(): Promise<DatabaseStatusResponse> {
  const res = await fetch(apiUrl("/api/database/restore"), {
    method: "POST",
    headers: buildAuthHeaders(),
  });
  const data = await parseJsonResponse<{ status: DatabaseStatusResponse }>(res);
  return data.status;
}

export async function redoDatabaseChange(): Promise<DatabaseStatusResponse> {
  const res = await fetch(apiUrl("/api/database/redo"), {
    method: "POST",
    headers: buildAuthHeaders(),
  });
  const data = await parseJsonResponse<{ status: DatabaseStatusResponse }>(res);
  return data.status;
}
