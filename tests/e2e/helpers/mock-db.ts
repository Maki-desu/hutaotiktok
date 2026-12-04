import { getTableColumns, getTableName, is, SQL } from "drizzle-orm";
import { integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import * as schema from "../../../lib/db/src/schema/index";

export * from "../../../lib/db/src/schema/index";

const existingRequestsTable = (schema as Record<string, unknown>)
  .appUpdateRequestsTable;

export const appUpdateRequestsTable =
  (existingRequestsTable as typeof fallbackAppUpdateRequestsTable | undefined) ??
  pgTable("app_update_requests", {
    id: serial("id").primaryKey(),
    installId: text("install_id"),
    currentVersionCode: integer("current_version_code"),
    currentVersionName: text("current_version_name"),
    targetReleaseId: integer("target_release_id"),
    targetVersionCode: integer("target_version_code"),
    targetVersionName: text("target_version_name"),
    reason: text("reason").notNull().default("download_unavailable"),
    errorMessage: text("error_message"),
    deviceModel: text("device_model"),
    androidVersion: text("android_version"),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at"),
  });

const fallbackAppUpdateRequestsTable = appUpdateRequestsTable;

type Row = Record<string, unknown>;
type TableLike = Parameters<typeof getTableName>[0];

function cloneRow<T extends Row>(row: T): T {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = v instanceof Date ? new Date(v.getTime()) : v;
  }
  return out as T;
}

function getColumnMap(table: TableLike) {
  const cols = getTableColumns(table as Parameters<typeof getTableColumns>[0]);
  const sqlNameToJsKey = new Map<string, string>();
  for (const [jsKey, col] of Object.entries(cols)) {
    sqlNameToJsKey.set((col as { name: string }).name, jsKey);
  }
  return { cols, sqlNameToJsKey };
}

function isColumnObj(node: unknown): node is { name: string; table: TableLike } {
  return (
    typeof node === "object" &&
    node !== null &&
    "name" in node &&
    "table" in node &&
    "columnType" in node
  );
}

function isParamObj(node: unknown): node is { value: unknown } {
  return (
    typeof node === "object" &&
    node !== null &&
    "value" in node &&
    "encoder" in node
  );
}

function isStringChunk(node: unknown): node is { value: string[] } {
  return (
    typeof node === "object" &&
    node !== null &&
    "value" in node &&
    Array.isArray((node as { value?: unknown }).value) &&
    node.constructor?.name === "StringChunk"
  );
}

function normalizeComparable(val: unknown): unknown {
  if (val instanceof Date) return val.getTime();
  return val;
}

function resolveColumnJsKey(col: { name: string; table: TableLike }, fallbackTable: TableLike): string {
  const targetTable = col.table ?? fallbackTable;
  const { sqlNameToJsKey } = getColumnMap(targetTable);
  return sqlNameToJsKey.get(col.name) ?? col.name;
}

function flattenSqlChunks(node: SQL): unknown[] {
  const chunks = node.queryChunks ?? [];
  if (
    chunks.length === 3 &&
    isStringChunk(chunks[0]) &&
    chunks[0].value.join("") === "(" &&
    is(chunks[1], SQL) &&
    isStringChunk(chunks[2]) &&
    chunks[2].value.join("") === ")"
  ) {
    return flattenSqlChunks(chunks[1]);
  }
  return chunks;
}

function splitTopLevelByKeyword(chunks: unknown[], keyword: string): unknown[][] | null {
  const parts: unknown[][] = [];
  let current: unknown[] = [];
  let found = false;

  for (const chunk of chunks) {
    if (isStringChunk(chunk)) {
      const textVal = chunk.value.join("").toLowerCase();
      if (textVal.trim() === keyword) {
        parts.push(current);
        current = [];
        found = true;
        continue;
      }
    }
    current.push(chunk);
  }
  parts.push(current);
  return found ? parts : null;
}

function evaluateSqlPredicate(expr: unknown, row: Row, table: TableLike): boolean {
  if (!expr) return true;
  if (!is(expr, SQL)) return true;

  const chunks = flattenSqlChunks(expr);
  if (chunks.length === 0) return true;

  const orParts = splitTopLevelByKeyword(chunks, "or");
  if (orParts) {
    return orParts.some((part) => evaluateChunks(part, row, table));
  }

  const andParts = splitTopLevelByKeyword(chunks, "and");
  if (andParts) {
    return andParts.every((part) => evaluateChunks(part, row, table));
  }

  return evaluateChunks(chunks, row, table);
}

function evaluateChunks(chunks: unknown[], row: Row, table: TableLike): boolean {
  const meaningful = chunks.filter(
    (c) => !(isStringChunk(c) && c.value.join("") === ""),
  );

  if (meaningful.length === 1 && is(meaningful[0], SQL)) {
    return evaluateSqlPredicate(meaningful[0], row, table);
  }

  const colIndex = meaningful.findIndex((c) => isColumnObj(c));
  if (colIndex === -1) {
    // Handle nested SQL parts inside parens
    if (
      meaningful.length === 3 &&
      isStringChunk(meaningful[0]) &&
      meaningful[0].value.join("").trim() === "(" &&
      is(meaningful[1], SQL) &&
      isStringChunk(meaningful[2]) &&
      meaningful[2].value.join("").trim() === ")"
    ) {
      return evaluateSqlPredicate(meaningful[1], row, table);
    }
    return true;
  }

  const col = meaningful[colIndex] as { name: string; table: TableLike };
  const jsKey = resolveColumnJsKey(col, table);
  const rowVal = row[jsKey];

  const opChunk = meaningful[colIndex + 1];
  const opStr = isStringChunk(opChunk) ? opChunk.value.join("").trim().toLowerCase() : "";

  if (opStr === "is null") {
    return rowVal === null || rowVal === undefined;
  }
  if (opStr === "is not null") {
    return rowVal !== null && rowVal !== undefined;
  }
  if (opStr === "in") {
    const arrNode = meaningful[colIndex + 2];
    const items = Array.isArray(arrNode)
      ? arrNode.map((item) => (isParamObj(item) ? item.value : item))
      : [];
    const normRow = normalizeComparable(rowVal);
    return items.some((item) => normalizeComparable(item) === normRow);
  }

  const paramNode = meaningful[colIndex + 2];
  const paramVal = isParamObj(paramNode) ? paramNode.value : paramNode;
  const lhs = normalizeComparable(rowVal);
  const rhs = normalizeComparable(paramVal);

  switch (opStr) {
    case "=":
      return lhs === rhs;
    case "<>":
    case "!=":
      return lhs !== rhs;
    case ">":
      return lhs !== null && lhs !== undefined && rhs !== null && rhs !== undefined && (lhs as number) > (rhs as number);
    case ">=":
      return lhs !== null && lhs !== undefined && rhs !== null && rhs !== undefined && (lhs as number) >= (rhs as number);
    case "<":
      return lhs !== null && lhs !== undefined && rhs !== null && rhs !== undefined && (lhs as number) < (rhs as number);
    case "<=":
      return lhs !== null && lhs !== undefined && rhs !== null && rhs !== undefined && (lhs as number) <= (rhs as number);
    default:
      return true;
  }
}

function sqlContainsCount(expr: unknown): boolean {
  if (!is(expr, SQL)) return false;
  const text = expr.queryChunks
    .map((c) => (isStringChunk(c) ? c.value.join("") : ""))
    .join("")
    .toLowerCase();
  return text.includes("count(");
}

function evaluateUpdateValue(val: unknown, existingRow: Row, table: TableLike): unknown {
  if (!is(val, SQL)) {
    return val instanceof Date ? new Date(val.getTime()) : val;
  }
  const chunks = flattenSqlChunks(val);
  const col = chunks.find((c) => isColumnObj(c)) as { name: string; table: TableLike } | undefined;
  if (!col) return val;
  const jsKey = resolveColumnJsKey(col, table);
  const base = Number(existingRow[jsKey] ?? 0);
  const textAfter = chunks
    .filter((c) => isStringChunk(c))
    .map((c) => (c as { value: string[] }).value.join(""))
    .join("")
    .trim();
  const match = /^([+-])\s*(\d+)$/.exec(textAfter);
  if (match) {
    const delta = Number(match[2]);
    return match[1] === "+" ? base + delta : base - delta;
  }
  return base;
}

function projectRow(row: Row, fields: Record<string, unknown> | undefined, table: TableLike): Row {
  if (!fields) return cloneRow(row);
  const out: Row = {};
  for (const [alias, target] of Object.entries(fields)) {
    if (isColumnObj(target)) {
      const jsKey = resolveColumnJsKey(target, table);
      out[alias] = row[jsKey] instanceof Date ? new Date((row[jsKey] as Date).getTime()) : (row[jsKey] ?? null);
    } else if (sqlContainsCount(target)) {
      out[alias] = 1;
    } else {
      out[alias] = null;
    }
  }
  return out;
}

class MemoryDbStore {
  private tables = new Map<string, Row[]>();
  private sequences = new Map<string, number>();

  reset(): void {
    this.tables.clear();
    this.sequences.clear();
  }

  getRows(tableName: string): Row[] {
    let rows = this.tables.get(tableName);
    if (!rows) {
      rows = [];
      this.tables.set(tableName, rows);
    }
    return rows;
  }

  nextSeq(tableName: string): number {
    const next = (this.sequences.get(tableName) ?? 0) + 1;
    this.sequences.set(tableName, next);
    return next;
  }

  bumpSeq(tableName: string, idVal: number): void {
    const cur = this.sequences.get(tableName) ?? 0;
    if (idVal > cur) {
      this.sequences.set(tableName, idVal);
    }
  }
}

const store = new MemoryDbStore();

export function resetMockDb(): void {
  store.reset();
}

export function getMockTableRows<T = Row>(table: TableLike): T[] {
  return store.getRows(getTableName(table)).map((r) => cloneRow(r) as T);
}

export function seedMockRow<T extends Row>(table: TableLike, row: Partial<T>): T {
  const tableName = getTableName(table);
  const prepared = applyInsertDefaults(table, row);
  store.getRows(tableName).push(prepared);
  return cloneRow(prepared) as T;
}

function applyInsertDefaults(table: TableLike, input: Row): Row {
  const tableName = getTableName(table);
  const { cols } = getColumnMap(table);
  const row: Row = {};

  for (const [jsKey, col] of Object.entries(cols)) {
    const c = col as {
      columnType?: string;
      dataType?: string;
      hasDefault?: boolean;
      default?: unknown;
      defaultFn?: () => unknown;
    };
    const provided = input[jsKey];
    if (provided !== undefined) {
      if (c.columnType === "PgSerial" && typeof provided === "number") {
        store.bumpSeq(tableName, provided);
      }
      row[jsKey] = provided instanceof Date ? new Date(provided.getTime()) : provided;
      continue;
    }

    if (c.columnType === "PgSerial") {
      row[jsKey] = store.nextSeq(tableName);
    } else if (typeof c.defaultFn === "function") {
      row[jsKey] = c.defaultFn();
    } else if (c.hasDefault) {
      if (c.dataType === "date") {
        row[jsKey] = new Date();
      } else if (c.default !== undefined && !is(c.default, SQL)) {
        row[jsKey] = c.default;
      } else {
        row[jsKey] = null;
      }
    } else {
      row[jsKey] = null;
    }
  }

  return row;
}

function applySorting(rows: Row[], orderByArgs: unknown[], table: TableLike): Row[] {
  if (orderByArgs.length === 0) return rows;
  const copy = [...rows];
  copy.sort((a, b) => {
    for (const arg of orderByArgs) {
      let colObj: { name: string; table: TableLike } | undefined;
      let direction: "asc" | "desc" = "asc";

      if (isColumnObj(arg)) {
        colObj = arg;
      } else if (is(arg, SQL)) {
        const chunks = flattenSqlChunks(arg);
        colObj = chunks.find((c) => isColumnObj(c)) as
          | { name: string; table: TableLike }
          | undefined;
        const textVal = chunks
          .filter((c) => isStringChunk(c))
          .map((c) => (c as { value: string[] }).value.join("").toLowerCase())
          .join(" ");
        if (textVal.includes("desc")) direction = "desc";
      }

      if (!colObj) continue;
      const jsKey = resolveColumnJsKey(colObj, table);
      const va = normalizeComparable(a[jsKey]);
      const vb = normalizeComparable(b[jsKey]);
      if (va === vb) continue;
      if (va === null || va === undefined) return direction === "asc" ? -1 : 1;
      if (vb === null || vb === undefined) return direction === "asc" ? 1 : -1;
      const cmp = (va as number | string) < (vb as number | string) ? -1 : 1;
      return direction === "asc" ? cmp : -cmp;
    }
    return 0;
  });
  return copy;
}

function createSelectBuilder(projection?: Record<string, unknown>) {
  let targetTable: TableLike | null = null;
  let whereExpr: unknown = null;
  let orderByArgs: unknown[] = [];
  let limitCount: number | null = null;

  const executeSelect = async (): Promise<Row[]> => {
    if (!targetTable) return [];
    const tableName = getTableName(targetTable);
    const allRows = store.getRows(tableName);
    const filtered = whereExpr
      ? allRows.filter((row) => evaluateSqlPredicate(whereExpr, row, targetTable!))
      : allRows;

    if (
      projection &&
      Object.values(projection).some((val) => sqlContainsCount(val))
    ) {
      const countRow: Row = {};
      for (const [alias, val] of Object.entries(projection)) {
        if (sqlContainsCount(val)) {
          countRow[alias] = filtered.length;
        } else {
          countRow[alias] = null;
        }
      }
      return [countRow];
    }

    const sorted = applySorting(filtered, orderByArgs, targetTable);
    const sliced = limitCount !== null ? sorted.slice(0, limitCount) : sorted;
    return sliced.map((row) => projectRow(row, projection, targetTable!));
  };

  const builder = {
    from(table: TableLike) {
      targetTable = table;
      return builder;
    },
    where(cond: unknown) {
      whereExpr = cond;
      return builder;
    },
    orderBy(...args: unknown[]) {
      orderByArgs = args;
      return builder;
    },
    limit(n: number) {
      limitCount = n;
      return builder;
    },
    then<TResult1 = Row[], TResult2 = never>(
      onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) {
      return executeSelect().then(onfulfilled, onrejected);
    },
  };

  return builder;
}

function createInsertBuilder(table: TableLike) {
  let pendingValues: Row[] = [];
  let conflictMode: "none" | "nothing" | "update" = "none";
  let conflictTargets: Array<{ name: string; table: TableLike }> = [];
  let conflictSet: Record<string, unknown> = {};
  let returningFields: Record<string, unknown> | undefined;
  let hasReturning = false;

  const executeInsert = async (): Promise<Row[]> => {
    const tableName = getTableName(table);
    const rows = store.getRows(tableName);
    const { cols } = getColumnMap(table);
    const affected: Row[] = [];

    for (const input of pendingValues) {
      let matchedRow: Row | undefined;

      if (conflictMode === "update" && conflictTargets.length > 0) {
        matchedRow = rows.find((existing) =>
          conflictTargets.every((targetCol) => {
            const jsKey = resolveColumnJsKey(targetCol, table);
            return (
              normalizeComparable(existing[jsKey]) ===
              normalizeComparable(input[jsKey])
            );
          }),
        );
      } else if (conflictMode === "nothing") {
        const uniqueKeys = Object.entries(cols)
          .filter(
            ([, c]) =>
              (c as { primary?: boolean; isUnique?: boolean }).primary ||
              (c as { primary?: boolean; isUnique?: boolean }).isUnique,
          )
          .map(([jsKey]) => jsKey);

        if (uniqueKeys.length > 0) {
          matchedRow = rows.find((existing) =>
            uniqueKeys.some(
              (k) =>
                input[k] !== undefined &&
                normalizeComparable(existing[k]) === normalizeComparable(input[k]),
            ),
          );
        }
        if (tableName === "suggestion_votes") {
          matchedRow = rows.find(
            (existing) =>
              existing.suggestionId === input.suggestionId &&
              existing.voterId === input.voterId,
          );
        }
      }

      if (matchedRow) {
        if (conflictMode === "update") {
          for (const [k, v] of Object.entries(conflictSet)) {
            matchedRow[k] = evaluateUpdateValue(v, matchedRow, table);
          }
          affected.push(cloneRow(matchedRow));
        }
        continue;
      }

      const inserted = applyInsertDefaults(table, input);
      rows.push(inserted);
      affected.push(cloneRow(inserted));
    }

    if (!hasReturning) return affected;
    return affected.map((row) => projectRow(row, returningFields, table));
  };

  const builder = {
    values(input: Row | Row[]) {
      pendingValues = Array.isArray(input) ? input : [input];
      return builder;
    },
    onConflictDoNothing() {
      conflictMode = "nothing";
      return builder;
    },
    onConflictDoUpdate(config: {
      target:
        | { name: string; table: TableLike }
        | Array<{ name: string; table: TableLike }>;
      set: Record<string, unknown>;
    }) {
      conflictMode = "update";
      conflictTargets = Array.isArray(config.target)
        ? config.target
        : [config.target];
      conflictSet = config.set;
      return builder;
    },
    returning(fields?: Record<string, unknown>) {
      hasReturning = true;
      returningFields = fields;
      return builder;
    },
    then<TResult1 = Row[], TResult2 = never>(
      onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) {
      return executeInsert().then(onfulfilled, onrejected);
    },
  };

  return builder;
}

function createUpdateBuilder(table: TableLike) {
  let patch: Record<string, unknown> = {};
  let whereExpr: unknown = null;
  let returningFields: Record<string, unknown> | undefined;
  let hasReturning = false;

  const executeUpdate = async (): Promise<Row[]> => {
    const tableName = getTableName(table);
    const rows = store.getRows(tableName);
    const updated: Row[] = [];

    for (const row of rows) {
      if (whereExpr && !evaluateSqlPredicate(whereExpr, row, table)) {
        continue;
      }
      for (const [k, v] of Object.entries(patch)) {
        if (v !== undefined) {
          row[k] = evaluateUpdateValue(v, row, table);
        }
      }
      updated.push(cloneRow(row));
    }

    if (!hasReturning) return updated;
    return updated.map((row) => projectRow(row, returningFields, table));
  };

  const builder = {
    set(values: Record<string, unknown>) {
      patch = values;
      return builder;
    },
    where(cond: unknown) {
      whereExpr = cond;
      return builder;
    },
    returning(fields?: Record<string, unknown>) {
      hasReturning = true;
      returningFields = fields;
      return builder;
    },
    then<TResult1 = Row[], TResult2 = never>(
      onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) {
      return executeUpdate().then(onfulfilled, onrejected);
    },
  };

  return builder;
}

function createDeleteBuilder(table: TableLike) {
  let whereExpr: unknown = null;
  let returningFields: Record<string, unknown> | undefined;
  let hasReturning = false;

  const executeDelete = async (): Promise<Row[]> => {
    const tableName = getTableName(table);
    const rows = store.getRows(tableName);
    const deleted: Row[] = [];
    const kept: Row[] = [];

    for (const row of rows) {
      if (!whereExpr || evaluateSqlPredicate(whereExpr, row, table)) {
        deleted.push(cloneRow(row));
      } else {
        kept.push(row);
      }
    }

    rows.length = 0;
    rows.push(...kept);

    if (!hasReturning) return deleted;
    return deleted.map((row) => projectRow(row, returningFields, table));
  };

  const builder = {
    where(cond: unknown) {
      whereExpr = cond;
      return builder;
    },
    returning(fields?: Record<string, unknown>) {
      hasReturning = true;
      returningFields = fields;
      return builder;
    },
    then<TResult1 = Row[], TResult2 = never>(
      onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) {
      return executeDelete().then(onfulfilled, onrejected);
    },
  };

  return builder;
}

export const db = {
  select(projection?: Record<string, unknown>) {
    return createSelectBuilder(projection);
  },
  insert(table: TableLike) {
    return createInsertBuilder(table);
  },
  update(table: TableLike) {
    return createUpdateBuilder(table);
  },
  delete(table: TableLike) {
    return createDeleteBuilder(table);
  },
  async execute(_query: unknown) {
    return { rows: [] as Row[] };
  },
};

export const pool = {
  async query() {
    return { rows: [] as Row[] };
  },
  async end() {
    return undefined;
  },
};
