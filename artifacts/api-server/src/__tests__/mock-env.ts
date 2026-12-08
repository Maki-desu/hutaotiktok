import { mock } from "node:test";
import * as schema from "@workspace/db/schema";

type Row = Record<string, unknown>;

export interface MulticastCall {
  tokens: string[];
  notification?: { title?: string; body?: string };
  data?: Record<string, string>;
  android?: unknown;
}

const TABLE_NAME_SYMBOL = Symbol.for("drizzle:Name");

function getTableNameSafe(table: unknown): string {
  if (typeof table === "object" && table !== null && TABLE_NAME_SYMBOL in table) {
    return String((table as Record<symbol, unknown>)[TABLE_NAME_SYMBOL]);
  }
  return "unknown";
}

function buildColumnMap(table: Record<string, unknown>): Map<string, string> {
  const map = new Map<string, string>();
  for (const [jsKey, col] of Object.entries(table)) {
    if (typeof col === "object" && col !== null && "name" in col && typeof col.name === "string") {
      map.set(col.name, jsKey);
    }
  }
  return map;
}

const ALL_TABLES: Array<Record<string, unknown>> = [
  schema.appReleasesTable as unknown as Record<string, unknown>,
  schema.appInstallationsTable as unknown as Record<string, unknown>,
  schema.appUpdateRequestsTable as unknown as Record<string, unknown>,
  schema.appUpdateDevicesTable as unknown as Record<string, unknown>,
  schema.customPushNotificationsTable as unknown as Record<string, unknown>,
  schema.announcementsTable as unknown as Record<string, unknown>,
  schema.suggestionsTable as unknown as Record<string, unknown>,
  schema.suggestionVotesTable as unknown as Record<string, unknown>,
  schema.suggestionCommentsTable as unknown as Record<string, unknown>,
  schema.downloadHistoryTable as unknown as Record<string, unknown>,
  schema.adminSettingsTable as unknown as Record<string, unknown>,
  schema.monitoredAccountsTable as unknown as Record<string, unknown>,
  schema.postNotificationsTable as unknown as Record<string, unknown>,
  schema.showcaseVideosTable as unknown as Record<string, unknown>,
];

const TABLE_COLUMN_MAPS = new Map<string, Map<string, string>>();
for (const table of ALL_TABLES) {
  TABLE_COLUMN_MAPS.set(getTableNameSafe(table), buildColumnMap(table));
}

function isSqlObject(val: unknown): val is { queryChunks: unknown[] } {
  return (
    typeof val === "object" &&
    val !== null &&
    "queryChunks" in val &&
    Array.isArray((val as { queryChunks?: unknown }).queryChunks)
  );
}

function isStringChunk(val: unknown): val is { value: string[] } {
  return (
    typeof val === "object" &&
    val !== null &&
    "value" in val &&
    Array.isArray((val as { value?: unknown }).value) &&
    !("encoder" in val) &&
    !("queryChunks" in val)
  );
}

function isColumnChunk(val: unknown): val is { name: string; table: unknown } {
  return (
    typeof val === "object" &&
    val !== null &&
    "name" in val &&
    typeof (val as { name?: unknown }).name === "string" &&
    "table" in val
  );
}

function isParamChunk(val: unknown): val is { value: unknown } {
  return typeof val === "object" && val !== null && "value" in val && "encoder" in val;
}

function collectText(chunks: unknown[]): string {
  const parts: string[] = [];
  for (const chunk of chunks) {
    if (isStringChunk(chunk)) {
      parts.push(chunk.value.join(""));
    } else if (Array.isArray(chunk)) {
      parts.push(collectText(chunk));
    }
  }
  return parts.join("");
}

function collectParams(chunks: unknown[]): unknown[] {
  const params: unknown[] = [];
  for (const chunk of chunks) {
    if (isParamChunk(chunk)) {
      params.push(chunk.value);
    } else if (Array.isArray(chunk)) {
      params.push(...collectParams(chunk));
    } else if (isSqlObject(chunk)) {
      params.push(...collectParams(chunk.queryChunks));
    }
  }
  return params;
}

function toComparable(val: unknown): number | string | boolean | null | undefined {
  if (val instanceof Date) return val.getTime();
  if (typeof val === "number" || typeof val === "string" || typeof val === "boolean") return val;
  return val == null ? null : String(val);
}

function evaluateCondition(cond: unknown, row: Row, colMap: Map<string, string>): boolean {
  if (!cond) return true;
  if (!isSqlObject(cond)) return true;

  const chunks = cond.queryChunks;
  const topLevelStrings = chunks
    .filter(isStringChunk)
    .map((c) => c.value.join(""))
    .filter((s) => s.length > 0);
  const childSqls = chunks.filter(isSqlObject);

  if (topLevelStrings.some((s) => s === " and ") && childSqls.length > 0) {
    return childSqls.every((child) => evaluateCondition(child, row, colMap));
  }
  if (topLevelStrings.some((s) => s === " or ") && childSqls.length > 0) {
    return childSqls.some((child) => evaluateCondition(child, row, colMap));
  }
  if (
    childSqls.length === 1 &&
    !chunks.some(isColumnChunk) &&
    topLevelStrings.every((s) => s === "(" || s === ")")
  ) {
    return evaluateCondition(childSqls[0], row, colMap);
  }

  const col = chunks.find(isColumnChunk);
  if (!col) return true;
  const prop = colMap.get(col.name) ?? col.name;
  const rowVal = row[prop];
  const text = collectText(chunks).toLowerCase();

  if (text.includes("is null")) {
    return rowVal === null || rowVal === undefined;
  }

  const params = collectParams(chunks);
  if (text.includes(" in ")) {
    const flatValues = params.flat();
    return flatValues.includes(rowVal);
  }

  if (params.length === 0) return true;
  const targetVal = params[0];
  const left = toComparable(rowVal);
  const right = toComparable(targetVal);

  if (text.includes("<=")) {
    return left != null && right != null && left <= right;
  }
  if (text.includes(">=")) {
    return left != null && right != null && left >= right;
  }
  if (text.includes(">")) {
    return left != null && right != null && left > right;
  }
  if (text.includes("<")) {
    return left != null && right != null && left < right;
  }
  if (text.includes("=")) {
    return left === right;
  }

  return true;
}

function applyOrdering(rows: Row[], orderByArgs: unknown[], colMap: Map<string, string>): Row[] {
  if (orderByArgs.length === 0) return rows;
  const specs: Array<{ prop: string; desc: boolean }> = [];

  for (const arg of orderByArgs) {
    if (isSqlObject(arg)) {
      const col = arg.queryChunks.find(isColumnChunk);
      if (col) {
        const text = collectText(arg.queryChunks).toLowerCase();
        specs.push({
          prop: colMap.get(col.name) ?? col.name,
          desc: text.includes("desc"),
        });
      }
    } else if (isColumnChunk(arg)) {
      specs.push({
        prop: colMap.get(arg.name) ?? arg.name,
        desc: false,
      });
    }
  }

  if (specs.length === 0) return rows;

  return [...rows].sort((a, b) => {
    for (const spec of specs) {
      const va = toComparable(a[spec.prop]);
      const vb = toComparable(b[spec.prop]);
      if (va === vb) continue;
      if (va == null) return spec.desc ? 1 : -1;
      if (vb == null) return spec.desc ? -1 : 1;
      const cmp = va < vb ? -1 : 1;
      return spec.desc ? -cmp : cmp;
    }
    return 0;
  });
}

function projectRow(
  row: Row,
  projection: Record<string, unknown> | undefined,
  colMap: Map<string, string>,
): Row {
  if (!projection) return { ...row };
  const out: Row = {};
  for (const [key, col] of Object.entries(projection)) {
    if (isColumnChunk(col)) {
      const prop = colMap.get(col.name) ?? key;
      out[key] = row[prop];
    } else {
      out[key] = row[key];
    }
  }
  return out;
}

class MockStore {
  tables = new Map<string, Row[]>();
  sequences = new Map<string, number>();
  executedSql: string[] = [];
  multicastCalls: MulticastCall[] = [];
  shouldThrowOnExecute = false;

  reset(): void {
    this.tables.clear();
    this.sequences.clear();
    this.executedSql = [];
    this.multicastCalls = [];
    this.shouldThrowOnExecute = false;
  }

  getRows(tableName: string): Row[] {
    let rows = this.tables.get(tableName);
    if (!rows) {
      rows = [];
      this.tables.set(tableName, rows);
    }
    return rows;
  }

  nextId(tableName: string): number {
    const next = (this.sequences.get(tableName) ?? 0) + 1;
    this.sequences.set(tableName, next);
    return next;
  }
}

export const mockStore = new MockStore();

function applyDefaults(tableName: string, values: Row): Row {
  const now = new Date();
  const row: Row = { ...values };

  if (tableName !== "app_installations" && tableName !== "app_update_devices" && row.id === undefined) {
    row.id = mockStore.nextId(tableName);
  }
  if (row.createdAt === undefined && tableName !== "download_history") {
    row.createdAt = now;
  }

  if (tableName === "app_releases") {
    row.title ??= "";
    row.downloadUrl ??= null;
    row.fileName ??= null;
    row.fileSize ??= null;
    row.sha256 ??= null;
    row.isMandatory ??= false;
    row.minSupportedVersionCode ??= null;
    row.isActive ??= true;
    row.downloadCount ??= 0;
    row.updatedAt ??= now;
  } else if (tableName === "app_installations") {
    row.platform ??= "android";
    row.deviceModel ??= null;
    row.androidVersion ??= null;
    row.apkSha256 ??= null;
    row.recognizedVersionCode ??= null;
    row.lastSeenAt ??= now;
  } else if (tableName === "app_update_requests") {
    row.installId ??= null;
    row.currentVersionCode ??= null;
    row.currentVersionName ??= null;
    row.targetReleaseId ??= null;
    row.targetVersionCode ??= null;
    row.targetVersionName ??= null;
    row.reason ??= "download_unavailable";
    row.errorMessage ??= null;
    row.deviceModel ??= null;
    row.androidVersion ??= null;
    row.status ??= "pending";
    row.resolvedAt ??= null;
  } else if (tableName === "app_update_devices") {
    row.lastSeenAt ??= now;
  } else if (tableName === "custom_push_notifications") {
    row.accentType ??= "info";
    row.targetRoute ??= "/";
    row.fcmDeliveredCount ??= 0;
    row.fcmDeviceCount ??= 0;
  } else if (tableName === "announcements") {
    row.expiresAt ??= null;
    row.isPermanent ??= false;
    row.isActive ??= true;
  } else if (tableName === "suggestions") {
    row.authorName ??= "Anonymous";
    row.status ??= "reviewing";
    row.upvotes ??= 0;
    row.adminNote ??= null;
    row.reviewedAt ??= null;
    row.archivedAt ??= null;
    row.updatedAt ??= now;
  } else if (tableName === "suggestion_comments") {
    row.authorName ??= "Anonymous";
    row.isAdmin ??= false;
    row.replyTo ??= null;
  } else if (tableName === "download_history") {
    row.downloadedAt ??= now;
  }

  return row;
}

function buildMockDb() {
  return {
    async execute(query: unknown) {
      if (mockStore.shouldThrowOnExecute) {
        throw new Error("Mock execute error");
      }
      if (isSqlObject(query)) {
        mockStore.executedSql.push(collectText(query.queryChunks).trim());
      } else {
        mockStore.executedSql.push(String(query));
      }
      return { rows: [] };
    },

    select(projection?: Record<string, unknown>) {
      return {
        from(table: Record<string, unknown>) {
          const tableName = getTableNameSafe(table);
          const colMap = TABLE_COLUMN_MAPS.get(tableName) ?? buildColumnMap(table);
          let whereCond: unknown = null;
          let orderArgs: unknown[] = [];
          let limitCount: number | null = null;

          const runQuery = (): Row[] => {
            const rows = mockStore.getRows(tableName);
            const filtered = whereCond
              ? rows.filter((r) => evaluateCondition(whereCond, r, colMap))
              : [...rows];

            if (projection && "count" in projection && isSqlObject(projection.count)) {
              const text = collectText(projection.count.queryChunks).toLowerCase();
              if (text.includes("count(")) {
                return [{ count: filtered.length }];
              }
            }

            const ordered = applyOrdering(filtered, orderArgs, colMap);
            const limited = limitCount !== null ? ordered.slice(0, limitCount) : ordered;
            return limited.map((r) => projectRow(r, projection, colMap));
          };

          const builder: Record<string, unknown> = {
            where(cond: unknown) {
              whereCond = cond;
              return builder;
            },
            orderBy(...args: unknown[]) {
              orderArgs = args;
              return builder;
            },
            limit(n: number) {
              limitCount = n;
              return builder;
            },
            then(onFulfilled: (val: Row[]) => unknown, onRejected?: (err: unknown) => unknown) {
              return Promise.resolve().then(runQuery).then(onFulfilled, onRejected);
            },
          };

          return builder;
        },
      };
    },

    insert(table: Record<string, unknown>) {
      const tableName = getTableNameSafe(table);
      const colMap = TABLE_COLUMN_MAPS.get(tableName) ?? buildColumnMap(table);

      return {
        values(rawValues: Row | Row[]) {
          const list = Array.isArray(rawValues) ? rawValues : [rawValues];
          let conflictTarget: unknown = null;
          let conflictSet: Row | null = null;
          let returningProj: Record<string, unknown> | undefined;

          const executeInsert = (): Row[] => {
            const rows = mockStore.getRows(tableName);
            const result: Row[] = [];

            for (const val of list) {
              if (conflictTarget && conflictSet && isColumnChunk(conflictTarget)) {
                const targetProp = colMap.get(conflictTarget.name) ?? conflictTarget.name;
                const existing = rows.find((r) => r[targetProp] === val[targetProp]);
                if (existing) {
                  Object.assign(existing, conflictSet);
                  result.push(projectRow(existing, returningProj, colMap));
                  continue;
                }
              }

              const inserted = applyDefaults(tableName, val);
              rows.push(inserted);
              result.push(projectRow(inserted, returningProj, colMap));
            }
            return result;
          };

          const builder: Record<string, unknown> = {
            onConflictDoUpdate(opts: { target: unknown; set: Row }) {
              conflictTarget = opts.target;
              conflictSet = opts.set;
              return builder;
            },
            onConflictDoNothing() {
              return builder;
            },
            returning(proj?: Record<string, unknown>) {
              returningProj = proj;
              return builder;
            },
            then(onFulfilled: (val: Row[]) => unknown, onRejected?: (err: unknown) => unknown) {
              return Promise.resolve().then(executeInsert).then(onFulfilled, onRejected);
            },
          };

          return builder;
        },
      };
    },

    update(table: Record<string, unknown>) {
      const tableName = getTableNameSafe(table);
      const colMap = TABLE_COLUMN_MAPS.get(tableName) ?? buildColumnMap(table);

      return {
        set(patch: Row) {
          let whereCond: unknown = null;
          let returningProj: Record<string, unknown> | undefined;

          const executeUpdate = (): Row[] => {
            const rows = mockStore.getRows(tableName);
            const updated: Row[] = [];

            for (const row of rows) {
              if (whereCond && !evaluateCondition(whereCond, row, colMap)) {
                continue;
              }
              for (const [k, v] of Object.entries(patch)) {
                if (isSqlObject(v)) {
                  const text = collectText(v.queryChunks);
                  if (text.includes("+ 1")) {
                    row[k] = Number(row[k] ?? 0) + 1;
                  }
                } else if (v !== undefined) {
                  row[k] = v;
                }
              }
              updated.push(projectRow(row, returningProj, colMap));
            }
            return updated;
          };

          const builder: Record<string, unknown> = {
            where(cond: unknown) {
              whereCond = cond;
              return builder;
            },
            returning(proj?: Record<string, unknown>) {
              returningProj = proj;
              return builder;
            },
            then(onFulfilled: (val: Row[]) => unknown, onRejected?: (err: unknown) => unknown) {
              return Promise.resolve().then(executeUpdate).then(onFulfilled, onRejected);
            },
          };

          return builder;
        },
      };
    },

    delete(table: Record<string, unknown>) {
      const tableName = getTableNameSafe(table);
      const colMap = TABLE_COLUMN_MAPS.get(tableName) ?? buildColumnMap(table);
      let whereCond: unknown = null;
      let returningProj: Record<string, unknown> | undefined;

      const executeDelete = (): Row[] => {
        const rows = mockStore.getRows(tableName);
        const kept: Row[] = [];
        const deleted: Row[] = [];

        for (const row of rows) {
          if (whereCond && !evaluateCondition(whereCond, row, colMap)) {
            kept.push(row);
          } else {
            deleted.push(projectRow(row, returningProj, colMap));
          }
        }
        mockStore.tables.set(tableName, kept);
        return deleted;
      };

      const builder: Record<string, unknown> = {
        where(cond: unknown) {
          whereCond = cond;
          return builder;
        },
        returning(proj?: Record<string, unknown>) {
          returningProj = proj;
          return builder;
        },
        then(onFulfilled: (val: Row[]) => unknown, onRejected?: (err: unknown) => unknown) {
          return Promise.resolve().then(executeDelete).then(onFulfilled, onRejected);
        },
      };

      return builder;
    },
  };
}

export const TEST_ADMIN_KEY = "test-admin-key-1234567890";
export const TEST_SESSION_SECRET = "test-session-secret-must-be-at-least-32-chars";

let initializedSut: typeof import("./sut") | null = null;

export async function setupTestEnv() {
  process.env.NODE_ENV = "test";
  process.env.LOG_LEVEL = "silent";
  process.env.DATABASE_URL =
    process.env.DATABASE_URL || "postgres://test:test@127.0.0.1:5432/hutaotik_test";
  process.env.ADMIN_APP_KEY = TEST_ADMIN_KEY;
  process.env.ADMIN_PASSWORD = TEST_ADMIN_KEY;
  process.env.ADMIN_SESSION_SECRET = TEST_SESSION_SECRET;
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
    project_id: "hutaotik-test",
    client_email: "test@hutaotik-test.iam.gserviceaccount.com",
    private_key: "mock-key",
  });

  if (!initializedSut) {
    const mockDb = buildMockDb();
    const mockModule = (mock.module as unknown as (
      specifier: string,
      options: { namedExports: Record<string, unknown> },
    ) => void).bind(mock);

    const mockDbStatus = {
      mode: "fallback" as const,
      source: "none" as const,
      maskedUrl: null,
      host: null,
      databaseName: null,
      connected: false,
      isUsingMockDb: true,
      canUndo: false,
      canRedo: false,
      previousSummary: null,
      redoSummary: null,
      lastAction: "initial" as const,
      lastChangedAt: null,
    };

    mockModule("@workspace/db", {
      namedExports: {
        ...schema,
        db: mockDb,
        pool: {},
        isUsingMockDb: true,
        getActivePool: () => null,
        getActiveDatabaseUrl: () => null,
        checkDatabaseLiveHealth: async () => ({
          active: false,
          reachable: false,
          reason: "fallback",
          checkedAt: new Date().toISOString(),
          errorSummary: "No active external database is currently connected.",
        }),
        getDatabaseConnectionStatus: () => mockDbStatus,
        testDatabaseConnection: async () => ({ ok: false as const, error: "Mock database in tests" }),
        connectDatabaseUrl: async () => ({ ok: true as const, status: mockDbStatus }),
        migrateAndSwitchDatabaseUrl: async () => ({
          ok: true as const,
          status: {
            ...mockDbStatus,
            mode: "connected" as const,
            source: "custom" as const,
            connected: true,
            isUsingMockDb: false,
            host: "db-new.example.com",
            databaseName: "hutaotik_new",
            maskedUrl: "postgresql://user:****@db-new.example.com/hutaotik_new",
          },
          migration: {
            attempted: true,
            status: "migrated" as const,
            sourceReachable: true,
            tablesMigrated: 15,
            totalSourceRows: 12,
            totalRowsCopied: 12,
            durationMs: 25,
            tables: [],
            warning: null,
          },
        }),
        removeDatabaseConnection: async () => mockDbStatus,
        restorePreviousDatabaseConnection: async () => ({
          ok: false as const,
          error: "No previous database connection is available to restore.",
        }),
        redoDatabaseConnection: async () => ({
          ok: false as const,
          error: "No undone database change is available to re-apply.",
        }),
      },
    });

    const mockApps: Array<{ name: string }> = [];
    mockModule("firebase-admin/app", {
      namedExports: {
        cert: (sa: unknown) => sa,
        getApps: () => mockApps,
        initializeApp: (_opts: unknown, name = "[DEFAULT]") => {
          const app = { name };
          mockApps.push(app);
          return app;
        },
      },
    });

    mockModule("firebase-admin/messaging", {
      namedExports: {
        getMessaging: () => ({
          async sendEachForMulticast(payload: MulticastCall) {
            mockStore.multicastCalls.push(payload);
            return {
              successCount: payload.tokens.length,
              failureCount: 0,
              responses: payload.tokens.map(() => ({ success: true })),
            };
          },
        }),
      },
    });

    initializedSut = await import("./sut");
  }

  return initializedSut;
}
