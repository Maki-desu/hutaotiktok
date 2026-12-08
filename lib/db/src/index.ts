import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";
import {
  maskDatabaseUrl,
  sanitizeDatabaseError,
  validateDatabaseUrl,
} from "./connection-url";
import { ensureAllDatabaseTables } from "./bootstrap-schema";
import {
  copyAllTablesBetweenPools,
  MIGRATION_TABLES,
  type DatabaseMigrationReport,
  type DatabaseMigrationStatus,
  type TableMigrationDescriptor,
  type TableMigrationStat,
} from "./migrate-data";

const { Pool } = pg;

type DrizzleDb = ReturnType<typeof drizzle<typeof schema>>;
type Row = Record<string, unknown>;

interface ColumnMeta {
  jsKey: string;
  sqlName: string;
  defaultValue?: unknown;
  hasDefault?: boolean;
  dataType?: string;
}

function getTableName(table: unknown): string {
  if (!table || typeof table !== "object") return "unknown";
  const record = table as Record<symbol | string, unknown>;
  for (const sym of Object.getOwnPropertySymbols(record)) {
    const desc = sym.description ?? "";
    if (desc.includes("Name") && typeof record[sym] === "string") {
      return record[sym] as string;
    }
  }
  return "table";
}

function getTableColumns(table: unknown): ColumnMeta[] {
  if (!table || typeof table !== "object") return [];
  const cols: ColumnMeta[] = [];
  for (const [jsKey, value] of Object.entries(table as Record<string, unknown>)) {
    if (value && typeof value === "object" && "name" in value && typeof (value as { name: unknown }).name === "string") {
      const col = value as { name: string; default?: unknown; hasDefault?: boolean; dataType?: string };
      cols.push({
        jsKey,
        sqlName: col.name,
        defaultValue: col.default,
        hasDefault: col.hasDefault,
        dataType: col.dataType,
      });
    }
  }
  return cols;
}

function sqlNameToJsKey(table: unknown, sqlName: string): string {
  for (const col of getTableColumns(table)) {
    if (col.sqlName === sqlName) return col.jsKey;
  }
  return sqlName;
}

function isChunkSql(value: unknown): value is { queryChunks: unknown[] } {
  return Boolean(value && typeof value === "object" && Array.isArray((value as { queryChunks?: unknown }).queryChunks));
}

function isColumn(value: unknown): value is { name: string } {
  return Boolean(value && typeof value === "object" && "name" in value && "table" in value);
}

function isParam(value: unknown): value is { value: unknown } {
  return Boolean(value && typeof value === "object" && "value" in value && "encoder" in value);
}

function chunkText(chunk: unknown): string {
  if (chunk && typeof chunk === "object" && "value" in chunk && Array.isArray((chunk as { value: unknown }).value)) {
    return (chunk as { value: string[] }).value.join("");
  }
  return "";
}

function evaluateCondition(row: Row, condition: unknown, table: unknown): boolean {
  if (!condition || !isChunkSql(condition)) return true;
  const chunks = condition.queryChunks;

  // Check for compound AND / OR wrapped in parens
  const joinedStrings = chunks.map(chunkText).join(" ").toLowerCase();
  const nestedSqls = chunks.filter(isChunkSql);
  if (nestedSqls.length >= 2) {
    if (joinedStrings.includes(" or ")) {
      return nestedSqls.some((sub) => evaluateCondition(row, sub, table));
    }
    if (joinedStrings.includes(" and ")) {
      return nestedSqls.every((sub) => evaluateCondition(row, sub, table));
    }
  }
  if (nestedSqls.length === 1 && !chunks.some(isColumn)) {
    return evaluateCondition(row, nestedSqls[0], table);
  }

  const col = chunks.find(isColumn);
  if (!col) return true;
  const key = sqlNameToJsKey(table, col.name);
  const actual = row[key];

  if (joinedStrings.includes("is not null")) {
    return actual !== null && actual !== undefined;
  }
  if (joinedStrings.includes("is null")) {
    return actual === null || actual === undefined;
  }

  const collectAllParams = (items: unknown[]): unknown[] => {
    const out: unknown[] = [];
    for (const item of items) {
      if (isParam(item)) {
        out.push(item.value);
      } else if (Array.isArray(item)) {
        out.push(...collectAllParams(item));
      } else if (isChunkSql(item)) {
        out.push(...collectAllParams(item.queryChunks));
      }
    }
    return out;
  };

  if (joinedStrings.includes(" in ")) {
    const values = collectAllParams(chunks).flat();
    return values.includes(actual);
  }

  const param = chunks.find(isParam);
  const expected = param ? param.value : undefined;
  if (expected === undefined) return true;

  const actualVal = actual instanceof Date ? actual.getTime() : actual;
  const expectedVal = expected instanceof Date ? expected.getTime() : expected;

  if (joinedStrings.includes("<=")) {
    return typeof actualVal === "number" && typeof expectedVal === "number" && actualVal <= expectedVal;
  }
  if (joinedStrings.includes(">=")) {
    return typeof actualVal === "number" && typeof expectedVal === "number" && actualVal >= expectedVal;
  }
  if (joinedStrings.includes("<")) {
    return typeof actualVal === "number" && typeof expectedVal === "number" && actualVal < expectedVal;
  }
  if (joinedStrings.includes(">")) {
    return typeof actualVal === "number" && typeof expectedVal === "number" && actualVal > expectedVal;
  }
  if (joinedStrings.includes("!=")) {
    return actualVal !== expectedVal;
  }
  if (joinedStrings.includes("=")) {
    return actualVal === expectedVal;
  }
  return true;
}

function projectRows(rows: Row[], shape: Record<string, unknown> | undefined, table: unknown): Row[] {
  if (!shape) return rows.map((r) => ({ ...r }));
  const entries = Object.entries(shape);
  const hasCountAggregate = entries.some(([k, v]) => {
    if (k === "count") return true;
    if (isChunkSql(v)) {
      const txt = v.queryChunks.map(chunkText).join("").toLowerCase();
      return txt.includes("count(");
    }
    return false;
  });
  if (hasCountAggregate) {
    const aggRow: Row = {};
    for (const [k] of entries) {
      aggRow[k] = rows.length;
    }
    return [aggRow];
  }
  return rows.map((row) => {
    const out: Row = {};
    for (const [alias, target] of entries) {
      if (isColumn(target)) {
        const jsKey = sqlNameToJsKey(table, target.name);
        out[alias] = row[jsKey];
      } else {
        out[alias] = row[alias];
      }
    }
    return out;
  });
}

function applyOrdering(rows: Row[], orderSpecs: unknown[], table: unknown): Row[] {
  if (!orderSpecs.length) return rows;
  const copy = [...rows];
  copy.sort((a, b) => {
    for (const spec of orderSpecs) {
      let colName: string | null = null;
      let descending = false;
      if (isColumn(spec)) {
        colName = spec.name;
      } else if (isChunkSql(spec)) {
        const col = spec.queryChunks.find(isColumn);
        if (col) colName = col.name;
        const txt = spec.queryChunks.map(chunkText).join(" ").toLowerCase();
        if (txt.includes("desc")) descending = true;
      }
      if (!colName) continue;
      const key = sqlNameToJsKey(table, colName);
      const av = a[key] instanceof Date ? (a[key] as Date).getTime() : a[key];
      const bv = b[key] instanceof Date ? (b[key] as Date).getTime() : b[key];
      if (av === bv) continue;
      if (av == null) return descending ? 1 : -1;
      if (bv == null) return descending ? -1 : 1;
      const cmp = av < bv ? -1 : 1;
      return descending ? -cmp : cmp;
    }
    return 0;
  });
  return copy;
}

export function createInMemoryMockDb(): DrizzleDb {
  const tables = new Map<string, Row[]>();
  const sequences = new Map<string, number>();

  const getRows = (table: unknown): Row[] => {
    const name = getTableName(table);
    let list = tables.get(name);
    if (!list) {
      list = [];
      tables.set(name, list);
    }
    return list;
  };

  const nextId = (table: unknown): number => {
    const name = getTableName(table);
    const id = (sequences.get(name) ?? 0) + 1;
    sequences.set(name, id);
    return id;
  };

  const materializeRow = (table: unknown, input: Row): Row => {
    const row: Row = {};
    for (const col of getTableColumns(table)) {
      if (input[col.jsKey] !== undefined) {
        row[col.jsKey] = input[col.jsKey];
      } else if (col.jsKey === "id") {
        row[col.jsKey] = nextId(table);
      } else if (col.defaultValue !== undefined) {
        row[col.jsKey] = col.defaultValue;
      } else if (col.hasDefault && col.dataType === "date") {
        row[col.jsKey] = new Date();
      } else if (col.jsKey === "createdAt" || col.jsKey === "updatedAt") {
        row[col.jsKey] = new Date();
      } else {
        row[col.jsKey] = null;
      }
    }
    for (const [k, v] of Object.entries(input)) {
      if (!(k in row)) row[k] = v;
    }
    if (row.id === undefined || row.id === null) {
      row.id = nextId(table);
    }
    return row;
  };

  const mockDb = {
    select(shape?: Record<string, unknown>) {
      let targetTable: unknown;
      let whereCond: unknown;
      let orderSpecs: unknown[] = [];
      let limitVal: number | undefined;
      let offsetVal = 0;

      const exec = (): Row[] => {
        let rows = getRows(targetTable).filter((r) => evaluateCondition(r, whereCond, targetTable));
        rows = applyOrdering(rows, orderSpecs, targetTable);
        if (offsetVal > 0) rows = rows.slice(offsetVal);
        if (limitVal !== undefined) rows = rows.slice(0, limitVal);
        return projectRows(rows, shape, targetTable);
      };

      const builder = {
        from(table: unknown) {
          targetTable = table;
          return builder;
        },
        where(cond: unknown) {
          whereCond = cond;
          return builder;
        },
        orderBy(...specs: unknown[]) {
          orderSpecs = specs;
          return builder;
        },
        limit(n: number) {
          limitVal = n;
          return builder;
        },
        offset(n: number) {
          offsetVal = n;
          return builder;
        },
        then(resolve: (value: Row[]) => unknown, reject?: (err: unknown) => unknown) {
          return Promise.resolve().then(exec).then(resolve, reject);
        },
      };
      return builder;
    },

    insert(table: unknown) {
      let pendingValues: Row[] = [];
      let returningShape: Record<string, unknown> | undefined;
      let hasReturning = false;
      let executed = false;
      let conflictMode: "none" | "nothing" | "update" = "none";
      let conflictTargetCol: string | null = null;
      let conflictSet: Row | undefined;

      const exec = (): Row[] => {
        if (executed) return [];
        executed = true;
        const rows = getRows(table);
        const inserted: Row[] = [];
        for (const item of pendingValues) {
          if (conflictMode !== "none" && conflictTargetCol) {
            const matchIdx = rows.findIndex((r) => r[conflictTargetCol!] === item[conflictTargetCol!]);
            if (matchIdx >= 0) {
              if (conflictMode === "update" && conflictSet) {
                rows[matchIdx] = { ...rows[matchIdx], ...conflictSet };
                inserted.push(rows[matchIdx]);
              }
              continue;
            }
          }
          const created = materializeRow(table, item);
          rows.push(created);
          inserted.push(created);
        }
        return hasReturning ? projectRows(inserted, returningShape, table) : inserted;
      };

      const builder = {
        values(vals: Row | Row[]) {
          pendingValues = Array.isArray(vals) ? vals : [vals];
          return builder;
        },
        onConflictDoNothing() {
          conflictMode = "nothing";
          return builder;
        },
        onConflictDoUpdate(opts?: { target?: unknown; set?: Row }) {
          conflictMode = "update";
          if (opts?.target && isColumn(opts.target)) {
            conflictTargetCol = sqlNameToJsKey(table, opts.target.name);
          }
          conflictSet = opts?.set;
          return builder;
        },
        returning(shape?: Record<string, unknown>) {
          hasReturning = true;
          returningShape = shape;
          return builder;
        },
        then(resolve: (value: Row[]) => unknown, reject?: (err: unknown) => unknown) {
          return Promise.resolve().then(exec).then(resolve, reject);
        },
      };
      return builder;
    },

    update(table: unknown) {
      let patch: Row = {};
      let whereCond: unknown;
      let returningShape: Record<string, unknown> | undefined;
      let hasReturning = false;
      let executed = false;

      const exec = (): Row[] => {
        if (executed) return [];
        executed = true;
        const rows = getRows(table);
        const updated: Row[] = [];
        for (let i = 0; i < rows.length; i++) {
          if (evaluateCondition(rows[i], whereCond, table)) {
            rows[i] = { ...rows[i], ...patch };
            updated.push(rows[i]);
          }
        }
        return hasReturning ? projectRows(updated, returningShape, table) : updated;
      };

      const builder = {
        set(vals: Row) {
          patch = vals;
          return builder;
        },
        where(cond: unknown) {
          whereCond = cond;
          return builder;
        },
        returning(shape?: Record<string, unknown>) {
          hasReturning = true;
          returningShape = shape;
          return builder;
        },
        then(resolve: (value: Row[]) => unknown, reject?: (err: unknown) => unknown) {
          return Promise.resolve().then(exec).then(resolve, reject);
        },
      };
      return builder;
    },

    delete(table: unknown) {
      let whereCond: unknown;
      let returningShape: Record<string, unknown> | undefined;
      let hasReturning = false;
      let executed = false;

      const exec = (): Row[] => {
        if (executed) return [];
        executed = true;
        const rows = getRows(table);
        const removed: Row[] = [];
        const kept: Row[] = [];
        for (const r of rows) {
          if (evaluateCondition(r, whereCond, table)) {
            removed.push(r);
          } else {
            kept.push(r);
          }
        }
        tables.set(getTableName(table), kept);
        return hasReturning ? projectRows(removed, returningShape, table) : removed;
      };

      const builder = {
        where(cond: unknown) {
          whereCond = cond;
          return builder;
        },
        returning(shape?: Record<string, unknown>) {
          hasReturning = true;
          returningShape = shape;
          return builder;
        },
        then(resolve: (value: Row[]) => unknown, reject?: (err: unknown) => unknown) {
          return Promise.resolve().then(exec).then(resolve, reject);
        },
      };
      return builder;
    },

    async execute() {
      return { rows: [] };
    },
  };

  return mockDb as unknown as DrizzleDb;
}

function isUnreachableRenderInternalDbUrl(rawUrl: string): boolean {
  if (process.env.RENDER === "true" || Boolean(process.env.RENDER_SERVICE_ID)) {
    return false;
  }
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    // Render private internal DB hostnames (e.g. dpg-xxxx-a) have no TLD/dots
    // and only resolve inside Render's private network.
    return /^dpg-[a-z0-9-]+$/i.test(host) && !host.includes(".");
  } catch {
    return false;
  }
}

export type DatabaseConnectionMode = "connected" | "fallback" | "removed";
export type DatabaseConnectionSource = "env" | "custom" | "none";
export type DatabaseLastAction = "initial" | "connected" | "removed" | "restored" | "redone";

export interface DatabaseConnectionSummary {
  mode: DatabaseConnectionMode;
  source: DatabaseConnectionSource;
  maskedUrl: string | null;
  host: string | null;
  databaseName: string | null;
}

export type DatabaseInactiveReason = "removed" | "fallback" | "unreachable";

export interface DatabaseLiveHealth {
  active: boolean;
  reachable: boolean;
  reason: DatabaseInactiveReason | null;
  checkedAt: string;
  errorSummary: string | null;
}

export interface DatabaseConnectionStatus extends DatabaseConnectionSummary {
  connected: boolean;
  isUsingMockDb: boolean;
  canUndo: boolean;
  canRedo: boolean;
  previousSummary: DatabaseConnectionSummary | null;
  redoSummary: DatabaseConnectionSummary | null;
  lastAction: DatabaseLastAction;
  lastChangedAt: string | null;
}

interface DatabaseSnapshot extends DatabaseConnectionSummary {
  connectionUrl: string | null;
  mockDbInstance: DrizzleDb | null;
}

function buildPgPoolConfig(connectionUrl: string, useSsl: boolean): pg.PoolConfig {
  return {
    connectionString: connectionUrl,
    connectionTimeoutMillis: 15000,
    idleTimeoutMillis: 30000,
    max: 10,
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  };
}

function createManagedPool(config: pg.PoolConfig): pg.Pool {
  const created = new Pool(config);
  // Prevent unhandled EventEmitter errors if an idle cloud PostgreSQL socket drops
  created.on("error", (err) => {
    console.warn("[db] Idle PostgreSQL client error:", sanitizeDatabaseError(err));
  });
  return created;
}

function toSummary(snapshot: DatabaseSnapshot | null): DatabaseConnectionSummary | null {
  if (!snapshot) return null;
  return {
    mode: snapshot.mode,
    source: snapshot.source,
    maskedUrl: snapshot.maskedUrl,
    host: snapshot.host,
    databaseName: snapshot.databaseName,
  };
}

let pool: pg.Pool | null = null;
let activeDb: DrizzleDb;
let isUsingMockDb = false;

let currentSnapshot: DatabaseSnapshot;
let undoSnapshot: DatabaseSnapshot | null = null;
let redoSnapshot: DatabaseSnapshot | null = null;
let lastAction: DatabaseLastAction = "initial";
let lastChangedAt: string | null = null;

function createInitialSnapshot(): DatabaseSnapshot {
  const envUrl = process.env.DATABASE_URL?.trim();
  if (envUrl && !isUnreachableRenderInternalDbUrl(envUrl)) {
    const parsedMeta = (() => {
      try {
        const u = new URL(envUrl);
        return {
          maskedUrl: maskDatabaseUrl(envUrl),
          host: u.hostname,
          databaseName: u.pathname.replace(/^\/+/, "").split("/")[0] || "postgres",
          useSsl: (u.searchParams.get("sslmode") ?? "").toLowerCase() !== "disable",
        };
      } catch {
        return {
          maskedUrl: maskDatabaseUrl(envUrl),
          host: null,
          databaseName: null,
          useSsl: true,
        };
      }
    })();

    pool = createManagedPool(buildPgPoolConfig(envUrl, parsedMeta.useSsl));
    activeDb = drizzle(pool, { schema });
    isUsingMockDb = false;
    void ensureAllDatabaseTables(pool).catch((err) => {
      console.warn("[db] Could not auto-bootstrap tables on startup:", sanitizeDatabaseError(err));
    });
    return {
      mode: "connected",
      source: "env",
      connectionUrl: envUrl,
      maskedUrl: parsedMeta.maskedUrl,
      host: parsedMeta.host,
      databaseName: parsedMeta.databaseName,
      mockDbInstance: null,
    };
  }

  isUsingMockDb = true;
  console.warn(
    envUrl
      ? "[AI Studio] DATABASE_URL points to a Render-internal host unreachable in this environment — using in-memory mock database."
      : "[AI Studio] DATABASE_URL not set — using in-memory mock database (data will reset on restart).",
  );
  const initialMock = createInMemoryMockDb();
  activeDb = initialMock;
  return {
    mode: "fallback",
    source: "none",
    connectionUrl: null,
    maskedUrl: null,
    host: null,
    databaseName: null,
    mockDbInstance: initialMock,
  };
}

currentSnapshot = createInitialSnapshot();

async function closePoolQuietly(targetPool: pg.Pool | null): Promise<void> {
  if (!targetPool) return;
  try {
    await targetPool.end();
  } catch {
    /* ignore pool teardown errors */
  }
}

function isSslUnsupportedError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? "");
  return /does not support ssl/i.test(message);
}

async function createVerifiedPool(
  connectionUrl: string,
  useSsl: boolean,
  explicitSslMode: string,
): Promise<pg.Pool> {
  let candidate = createManagedPool(buildPgPoolConfig(connectionUrl, useSsl));
  try {
    await candidate.query("SELECT 1");
    return candidate;
  } catch (err) {
    await closePoolQuietly(candidate);
    if (useSsl && !explicitSslMode && isSslUnsupportedError(err)) {
      candidate = createManagedPool(buildPgPoolConfig(connectionUrl, false));
      try {
        await candidate.query("SELECT 1");
        return candidate;
      } catch (retryErr) {
        await closePoolQuietly(candidate);
        throw retryErr;
      }
    }
    throw err;
  }
}

export async function testDatabaseConnection(
  rawUrl: string,
): Promise<{
  ok: true;
  latencyMs: number;
  maskedUrl: string;
  host: string;
  databaseName: string;
} | { ok: false; error: string }> {
  const validated = validateDatabaseUrl(rawUrl);
  if (!validated.ok) {
    return validated;
  }

  const explicitSslMode = (() => {
    try {
      return (new URL(validated.parsed.normalizedUrl).searchParams.get("sslmode") ?? "").toLowerCase();
    } catch {
      return "";
    }
  })();

  const startedAt = Date.now();
  let probePool: pg.Pool | null = null;
  try {
    probePool = await createVerifiedPool(
      validated.parsed.normalizedUrl,
      validated.parsed.useSsl,
      explicitSslMode,
    );
    const latencyMs = Math.max(1, Date.now() - startedAt);
    return {
      ok: true,
      latencyMs,
      maskedUrl: validated.parsed.maskedUrl,
      host: validated.parsed.host,
      databaseName: validated.parsed.databaseName,
    };
  } catch (err) {
    return { ok: false, error: sanitizeDatabaseError(err) };
  } finally {
    await closePoolQuietly(probePool);
  }
}

async function applySnapshot(target: DatabaseSnapshot): Promise<{ ok: true } | { ok: false; error: string }> {
  if (target.connectionUrl) {
    const sslMode = (() => {
      try {
        return (new URL(target.connectionUrl).searchParams.get("sslmode") ?? "").toLowerCase();
      } catch {
        return "";
      }
    })();
    let nextPool: pg.Pool;
    try {
      nextPool = await createVerifiedPool(
        target.connectionUrl,
        sslMode !== "disable",
        sslMode,
      );
      await ensureAllDatabaseTables(nextPool);
    } catch (err) {
      return { ok: false, error: sanitizeDatabaseError(err) };
    }
    const previousPool = pool;
    pool = nextPool;
    activeDb = drizzle(nextPool, { schema });
    isUsingMockDb = false;
    await closePoolQuietly(previousPool);
    return { ok: true };
  }

  const previousPool = pool;
  pool = null;
  const mockInstance = target.mockDbInstance ?? createInMemoryMockDb();
  target.mockDbInstance = mockInstance;
  activeDb = mockInstance;
  isUsingMockDb = true;
  await closePoolQuietly(previousPool);
  return { ok: true };
}

export async function connectDatabaseUrl(
  rawUrl: string,
): Promise<{ ok: true; status: DatabaseConnectionStatus } | { ok: false; error: string }> {
  const validated = validateDatabaseUrl(rawUrl);
  if (!validated.ok) {
    return validated;
  }

  const nextSnapshot: DatabaseSnapshot = {
    mode: "connected",
    source: "custom",
    connectionUrl: validated.parsed.normalizedUrl,
    maskedUrl: validated.parsed.maskedUrl,
    host: validated.parsed.host,
    databaseName: validated.parsed.databaseName,
    mockDbInstance: null,
  };

  const applied = await applySnapshot(nextSnapshot);
  if (!applied.ok) {
    return applied;
  }

  undoSnapshot = currentSnapshot;
  redoSnapshot = null;
  currentSnapshot = nextSnapshot;
  lastAction = "connected";
  lastChangedAt = new Date().toISOString();
  invalidateDatabaseHealthCache();

  return { ok: true, status: getDatabaseConnectionStatus() };
}

export interface MigrateAndSwitchOptions {
  migrateData?: boolean;
}

export async function migrateAndSwitchDatabaseUrl(
  rawUrl: string,
  options?: MigrateAndSwitchOptions,
): Promise<
  | {
      ok: true;
      status: DatabaseConnectionStatus;
      migration: DatabaseMigrationReport;
    }
  | { ok: false; error: string }
> {
  const validated = validateDatabaseUrl(rawUrl);
  if (!validated.ok) {
    return validated;
  }

  if (
    currentSnapshot.mode === "connected" &&
    currentSnapshot.connectionUrl &&
    currentSnapshot.connectionUrl === validated.parsed.normalizedUrl
  ) {
    return {
      ok: false,
      error: "That PostgreSQL link is already the active database.",
    };
  }

  const sslMode = (() => {
    try {
      return (new URL(validated.parsed.normalizedUrl).searchParams.get("sslmode") ?? "").toLowerCase();
    } catch {
      return "";
    }
  })();

  let nextPool: pg.Pool | null = null;
  try {
    nextPool = await createVerifiedPool(
      validated.parsed.normalizedUrl,
      sslMode !== "disable",
      sslMode,
    );
    await ensureAllDatabaseTables(nextPool);
  } catch (err) {
    await closePoolQuietly(nextPool);
    return { ok: false, error: sanitizeDatabaseError(err) };
  }

  const shouldMigrate = options?.migrateData !== false;
  let migration: DatabaseMigrationReport;

  if (!shouldMigrate) {
    migration = {
      attempted: false,
      status: "skipped_requested_fresh",
      sourceReachable: currentSnapshot.mode === "connected" && pool !== null,
      tablesMigrated: 0,
      totalSourceRows: 0,
      totalRowsCopied: 0,
      durationMs: 0,
      tables: [],
      warning: null,
    };
  } else if (currentSnapshot.mode === "connected" && pool) {
    try {
      migration = await copyAllTablesBetweenPools(pool, nextPool);
    } catch (err) {
      await closePoolQuietly(nextPool);
      return {
        ok: false,
        error: `Could not copy existing data to the new database (your current database is untouched): ${sanitizeDatabaseError(err)}`,
      };
    }
  } else {
    migration = {
      attempted: false,
      status: "skipped_no_source",
      sourceReachable: false,
      tablesMigrated: 0,
      totalSourceRows: 0,
      totalRowsCopied: 0,
      durationMs: 0,
      tables: [],
      warning:
        "No active previous PostgreSQL database was connected. Switched all users to the new database with freshly initialized tables.",
    };
  }

  const nextSnapshot: DatabaseSnapshot = {
    mode: "connected",
    source: "custom",
    connectionUrl: validated.parsed.normalizedUrl,
    maskedUrl: validated.parsed.maskedUrl,
    host: validated.parsed.host,
    databaseName: validated.parsed.databaseName,
    mockDbInstance: null,
  };

  const previousPool = pool;
  pool = nextPool;
  activeDb = drizzle(nextPool, { schema });
  isUsingMockDb = false;

  undoSnapshot = currentSnapshot;
  redoSnapshot = null;
  currentSnapshot = nextSnapshot;
  lastAction = "connected";
  lastChangedAt = new Date().toISOString();
  invalidateDatabaseHealthCache();

  await closePoolQuietly(previousPool);

  return {
    ok: true,
    status: getDatabaseConnectionStatus(),
    migration,
  };
}

export function getActiveDatabaseUrl(): string | null {
  return currentSnapshot.mode === "connected" ? currentSnapshot.connectionUrl : null;
}

export async function removeDatabaseConnection(): Promise<DatabaseConnectionStatus> {
  const emptyFallback = createInMemoryMockDb();
  const nextSnapshot: DatabaseSnapshot = {
    mode: "removed",
    source: "none",
    connectionUrl: null,
    maskedUrl: null,
    host: null,
    databaseName: null,
    mockDbInstance: emptyFallback,
  };

  await applySnapshot(nextSnapshot);

  undoSnapshot = currentSnapshot;
  redoSnapshot = null;
  currentSnapshot = nextSnapshot;
  lastAction = "removed";
  lastChangedAt = new Date().toISOString();
  invalidateDatabaseHealthCache();

  return getDatabaseConnectionStatus();
}

export async function restorePreviousDatabaseConnection(): Promise<
  { ok: true; status: DatabaseConnectionStatus } | { ok: false; error: string }
> {
  if (!undoSnapshot) {
    return { ok: false, error: "No previous database connection is available to restore." };
  }

  const target = undoSnapshot;
  const applied = await applySnapshot(target);
  if (!applied.ok) {
    return applied;
  }

  redoSnapshot = currentSnapshot;
  currentSnapshot = target;
  undoSnapshot = null;
  lastAction = "restored";
  lastChangedAt = new Date().toISOString();
  invalidateDatabaseHealthCache();

  return { ok: true, status: getDatabaseConnectionStatus() };
}

export async function redoDatabaseConnection(): Promise<
  { ok: true; status: DatabaseConnectionStatus } | { ok: false; error: string }
> {
  if (!redoSnapshot) {
    return { ok: false, error: "No undone database change is available to re-apply." };
  }

  const target = redoSnapshot;
  const applied = await applySnapshot(target);
  if (!applied.ok) {
    return applied;
  }

  undoSnapshot = currentSnapshot;
  currentSnapshot = target;
  redoSnapshot = null;
  lastAction = "redone";
  lastChangedAt = new Date().toISOString();
  invalidateDatabaseHealthCache();

  return { ok: true, status: getDatabaseConnectionStatus() };
}

const LIVE_HEALTH_CACHE_TTL_MS = 20_000;
const LIVE_HEALTH_PROBE_TIMEOUT_MS = 5_000;

let cachedLiveHealth: { value: DatabaseLiveHealth; expiresAt: number } | null = null;
let inFlightLiveHealth: Promise<DatabaseLiveHealth> | null = null;

export function invalidateDatabaseHealthCache(): void {
  cachedLiveHealth = null;
}

export async function checkDatabaseLiveHealth(options?: {
  force?: boolean;
}): Promise<DatabaseLiveHealth> {
  const now = Date.now();
  const checkedAt = new Date(now).toISOString();

  if (currentSnapshot.mode === "removed") {
    return {
      active: false,
      reachable: false,
      reason: "removed",
      checkedAt,
      errorSummary: "The active database connection has been removed.",
    };
  }

  if (currentSnapshot.mode === "fallback" || !pool) {
    return {
      active: false,
      reachable: false,
      reason: "fallback",
      checkedAt,
      errorSummary: "No active external database is currently connected.",
    };
  }

  if (!options?.force && cachedLiveHealth && cachedLiveHealth.expiresAt > now) {
    return cachedLiveHealth.value;
  }

  if (inFlightLiveHealth) {
    return inFlightLiveHealth;
  }

  const activePool = pool;
  inFlightLiveHealth = (async (): Promise<DatabaseLiveHealth> => {
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        activePool.query("SELECT 1"),
        new Promise<never>((_resolve, reject) => {
          timeoutHandle = setTimeout(() => {
            reject(new Error("Database health check timed out."));
          }, LIVE_HEALTH_PROBE_TIMEOUT_MS);
        }),
      ]);
      const okResult: DatabaseLiveHealth = {
        active: true,
        reachable: true,
        reason: null,
        checkedAt: new Date().toISOString(),
        errorSummary: null,
      };
      cachedLiveHealth = {
        value: okResult,
        expiresAt: Date.now() + LIVE_HEALTH_CACHE_TTL_MS,
      };
      return okResult;
    } catch (err) {
      const failResult: DatabaseLiveHealth = {
        active: false,
        reachable: false,
        reason: "unreachable",
        checkedAt: new Date().toISOString(),
        errorSummary: sanitizeDatabaseError(err),
      };
      cachedLiveHealth = {
        value: failResult,
        expiresAt: Date.now() + LIVE_HEALTH_CACHE_TTL_MS,
      };
      return failResult;
    } finally {
      if (timeoutHandle !== null) {
        clearTimeout(timeoutHandle);
      }
      inFlightLiveHealth = null;
    }
  })();

  return inFlightLiveHealth;
}

export function getActivePool(): pg.Pool | null {
  return pool;
}

export function getDatabaseConnectionStatus(): DatabaseConnectionStatus {
  return {
    mode: currentSnapshot.mode,
    source: currentSnapshot.source,
    maskedUrl: currentSnapshot.maskedUrl,
    host: currentSnapshot.host,
    databaseName: currentSnapshot.databaseName,
    connected: currentSnapshot.mode === "connected",
    isUsingMockDb,
    canUndo: undoSnapshot !== null,
    canRedo: redoSnapshot !== null,
    previousSummary: toSummary(undoSnapshot),
    redoSummary: toSummary(redoSnapshot),
    lastAction,
    lastChangedAt,
  };
}

/**
 * Live proxy that always delegates every Drizzle operation to the active
 * database instance so hot-swapping or restoring a DB takes effect immediately
 * across every route without restarting the server.
 */
const db: DrizzleDb = new Proxy({} as DrizzleDb, {
  get(_target, prop, receiver) {
    const value = Reflect.get(activeDb as object, prop, receiver);
    return typeof value === "function" ? value.bind(activeDb) : value;
  },
});

export {
  pool,
  db,
  isUsingMockDb,
  maskDatabaseUrl,
  sanitizeDatabaseError,
  validateDatabaseUrl,
  copyAllTablesBetweenPools,
  MIGRATION_TABLES,
};
export type {
  DatabaseMigrationReport,
  DatabaseMigrationStatus,
  TableMigrationDescriptor,
  TableMigrationStat,
};
export * from "./schema";

