import { integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const appUpdateRequestsTable = pgTable("app_update_requests", {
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

export type AppUpdateRequest = typeof appUpdateRequestsTable.$inferSelect;
export type InsertAppUpdateRequest = typeof appUpdateRequestsTable.$inferInsert;
