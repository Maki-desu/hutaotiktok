import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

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

let pool: pg.Pool | null = null;
let db: DrizzleDb;
let isUsingMockDb = false;

if (process.env.DATABASE_URL && !isUnreachableRenderInternalDbUrl(process.env.DATABASE_URL)) {
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  db = drizzle(pool, { schema });
} else {
  isUsingMockDb = true;
  console.warn(
    process.env.DATABASE_URL
      ? "[AI Studio] DATABASE_URL points to a Render-internal host unreachable in this environment — using in-memory mock database."
      : "[AI Studio] DATABASE_URL not set — using in-memory mock database (data will reset on restart).",
  );
  db = createInMemoryMockDb();
}

export { pool, db, isUsingMockDb };
export * from "./schema";
