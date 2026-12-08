import type pg from "pg";
import { sanitizeDatabaseError } from "./connection-url";

export interface TableMigrationDescriptor {
  readonly tableName: string;
  readonly columns: readonly string[];
  readonly hasSerialId: boolean;
}

/**
 * Static, foreign-key-ordered allowlist of all HutaoTik PostgreSQL tables and
 * their columns. Parent tables (`suggestions`) appear strictly before child
 * tables (`suggestion_votes`, `suggestion_comments`).
 */
export const MIGRATION_TABLES: readonly TableMigrationDescriptor[] = [
  {
    tableName: "admin_settings",
    hasSerialId: true,
    columns: [
      "id",
      "logo_url",
      "banner_url",
      "tiktok_profile_url",
      "tiktok_avatar_url",
      "site_title",
      "footer_text",
      "downloads_enabled",
      "alerts_enabled",
      "history_enabled",
      "showcase_enabled",
      "max_showcase_pins",
      "admin_name",
      "youtube_enabled",
      "facebook_enabled",
      "analyze_enabled",
    ],
  },
  {
    tableName: "announcements",
    hasSerialId: true,
    columns: [
      "id",
      "content",
      "color_type",
      "expires_at",
      "is_permanent",
      "is_active",
      "created_at",
    ],
  },
  {
    tableName: "monitored_accounts",
    hasSerialId: true,
    columns: [
      "id",
      "tiktok_url",
      "username",
      "display_name",
      "bio",
      "avatar_url",
      "notifications_enabled",
      "last_checked_at",
      "last_video_id",
      "last_video_count",
      "created_at",
    ],
  },
  {
    tableName: "post_notifications",
    hasSerialId: true,
    columns: [
      "id",
      "monitored_account_id",
      "username",
      "avatar_url",
      "video_id",
      "video_title",
      "thumbnail",
      "video_url",
      "is_read",
      "created_at",
    ],
  },
  {
    tableName: "download_history",
    hasSerialId: true,
    columns: [
      "id",
      "video_id",
      "title",
      "author",
      "author_username",
      "thumbnail",
      "quality",
      "downloaded_at",
    ],
  },
  {
    tableName: "showcase_videos",
    hasSerialId: true,
    columns: [
      "id",
      "tiktok_url",
      "video_id",
      "title",
      "author_username",
      "author_display_name",
      "author_avatar",
      "thumbnail",
      "play_url",
      "is_pinned",
      "pinned_at",
      "created_at",
    ],
  },
  {
    tableName: "app_releases",
    hasSerialId: true,
    columns: [
      "id",
      "version_code",
      "version_name",
      "title",
      "changelog",
      "download_url",
      "file_name",
      "file_size",
      "sha256",
      "is_mandatory",
      "show_one_day_notice",
      "min_supported_version_code",
      "is_active",
      "download_count",
      "created_at",
      "updated_at",
    ],
  },
  {
    tableName: "app_update_devices",
    hasSerialId: false,
    columns: ["token", "created_at", "last_seen_at"],
  },
  {
    tableName: "app_installations",
    hasSerialId: false,
    columns: [
      "install_id",
      "version_code",
      "version_name",
      "platform",
      "device_model",
      "android_version",
      "apk_sha256",
      "recognized_version_code",
      "last_seen_at",
      "created_at",
    ],
  },
  {
    tableName: "app_update_requests",
    hasSerialId: true,
    columns: [
      "id",
      "install_id",
      "current_version_code",
      "current_version_name",
      "target_release_id",
      "target_version_code",
      "target_version_name",
      "reason",
      "error_message",
      "device_model",
      "android_version",
      "status",
      "created_at",
      "resolved_at",
    ],
  },
  {
    tableName: "suggestions",
    hasSerialId: true,
    columns: [
      "id",
      "author_name",
      "content",
      "image_urls",
      "status",
      "upvotes",
      "admin_note",
      "reviewed_at",
      "archived_at",
      "created_at",
      "updated_at",
    ],
  },
  {
    tableName: "suggestion_votes",
    hasSerialId: true,
    columns: ["id", "suggestion_id", "voter_id", "created_at"],
  },
  {
    tableName: "suggestion_comments",
    hasSerialId: true,
    columns: [
      "id",
      "suggestion_id",
      "author_name",
      "content",
      "is_admin",
      "reply_to",
      "created_at",
    ],
  },
  {
    tableName: "custom_push_notifications",
    hasSerialId: true,
    columns: [
      "id",
      "title",
      "body",
      "accent_type",
      "target_route",
      "fcm_delivered_count",
      "fcm_device_count",
      "created_at",
    ],
  },
  {
    tableName: "cloud_broadcasts",
    hasSerialId: false,
    columns: [
      "id",
      "kind",
      "version_name",
      "title",
      "message",
      "accent_type",
      "action_url",
      "send_push",
      "fcm_delivered_count",
      "fcm_device_count",
      "created_at",
    ],
  },
];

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

const SAFE_IDENTIFIER = /^[a-z_][a-z0-9_]*$/;
const INSERT_BATCH_SIZE = 100;

function quoteIdent(identifier: string): string {
  if (!SAFE_IDENTIFIER.test(identifier)) {
    throw new Error(`Invalid SQL identifier: ${identifier}`);
  }
  return `"${identifier}"`;
}

export interface QueryExecutor {
  query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }>;
}

async function getExistingTableColumns(
  source: QueryExecutor,
  tableName: string,
): Promise<Set<string>> {
  const result = await source.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1`,
    [tableName],
  );
  const cols = new Set<string>();
  for (const row of result.rows) {
    if (typeof row.column_name === "string" && SAFE_IDENTIFIER.test(row.column_name)) {
      cols.add(row.column_name);
    }
  }
  return cols;
}

export async function copyAllTablesBetweenPools(
  sourcePool: pg.Pool,
  targetPool: pg.Pool,
): Promise<DatabaseMigrationReport> {
  const startedAt = Date.now();
  const tableStats: TableMigrationStat[] = [];
  let tablesMigrated = 0;
  let totalSourceRows = 0;
  let totalRowsCopied = 0;

  let sourceClient: pg.PoolClient | null = null;
  let targetClient: pg.PoolClient | null = null;

  try {
    sourceClient = await sourcePool.connect();
    await sourceClient.query("SELECT 1");
  } catch (err) {
    if (sourceClient) {
      sourceClient.release();
    }
    return {
      attempted: true,
      status: "skipped_source_offline",
      sourceReachable: false,
      tablesMigrated: 0,
      totalSourceRows: 0,
      totalRowsCopied: 0,
      durationMs: Math.max(1, Date.now() - startedAt),
      tables: [],
      warning: `Could not read from the previous database (${sanitizeDatabaseError(err)}). Switched all users to the new database with fresh tables.`,
    };
  }

  try {
    targetClient = await targetPool.connect();
    await targetClient.query("BEGIN");

    for (const descriptor of MIGRATION_TABLES) {
      const existingSourceCols = await getExistingTableColumns(
        sourceClient,
        descriptor.tableName,
      );
      if (existingSourceCols.size === 0) {
        tableStats.push({
          table: descriptor.tableName,
          sourceRows: 0,
          copiedRows: 0,
          skipped: true,
        });
        continue;
      }

      // Intersect static allowlist with columns present on the source DB
      const columnsToCopy = descriptor.columns.filter((col) =>
        existingSourceCols.has(col),
      );
      if (columnsToCopy.length === 0) {
        tableStats.push({
          table: descriptor.tableName,
          sourceRows: 0,
          copiedRows: 0,
          skipped: true,
        });
        continue;
      }

      const quotedTable = quoteIdent(descriptor.tableName);
      const quotedCols = columnsToCopy.map(quoteIdent).join(", ");
      const orderClause = descriptor.hasSerialId && columnsToCopy.includes("id")
        ? ` ORDER BY ${quoteIdent("id")} ASC`
        : "";

      const sourceResult = await sourceClient.query(
        `SELECT ${quotedCols} FROM ${quotedTable}${orderClause}`,
      );
      const rows = sourceResult.rows;
      totalSourceRows += rows.length;

      let copiedForTable = 0;
      for (let offset = 0; offset < rows.length; offset += INSERT_BATCH_SIZE) {
        const batch = rows.slice(offset, offset + INSERT_BATCH_SIZE);
        const values: unknown[] = [];
        const tuplePlaceholders: string[] = [];

        for (const row of batch) {
          const placeholders: string[] = [];
          for (const col of columnsToCopy) {
            values.push(row[col] ?? null);
            placeholders.push(`$${values.length}`);
          }
          tuplePlaceholders.push(`(${placeholders.join(", ")})`);
        }

        const insertResult = await targetClient.query(
          `INSERT INTO ${quotedTable} (${quotedCols}) VALUES ${tuplePlaceholders.join(", ")} ON CONFLICT DO NOTHING`,
          values,
        );
        copiedForTable += Math.max(0, insertResult.rowCount ?? 0);
      }

      // Advance serial sequence so future inserts never collide with migrated IDs
      if (descriptor.hasSerialId && rows.length > 0) {
        await targetClient.query(
          `SELECT setval(
             pg_get_serial_sequence($1, 'id'),
             COALESCE((SELECT MAX(id) FROM ${quotedTable}), 1),
             (SELECT COUNT(*) > 0 FROM ${quotedTable})
           )`,
          [descriptor.tableName],
        );
      }

      tablesMigrated += 1;
      totalRowsCopied += copiedForTable;
      tableStats.push({
        table: descriptor.tableName,
        sourceRows: rows.length,
        copiedRows: copiedForTable,
        skipped: false,
      });
    }

    await targetClient.query("COMMIT");

    return {
      attempted: true,
      status: "migrated",
      sourceReachable: true,
      tablesMigrated,
      totalSourceRows,
      totalRowsCopied,
      durationMs: Math.max(1, Date.now() - startedAt),
      tables: tableStats,
      warning: null,
    };
  } catch (err) {
    if (targetClient) {
      await targetClient.query("ROLLBACK").catch(() => {});
    }
    throw err;
  } finally {
    sourceClient.release();
    targetClient?.release();
  }
}
