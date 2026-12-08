import { boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const cloudBroadcastsTable = pgTable("cloud_broadcasts", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(), // "update" | "announcement"
  versionName: text("version_name"),
  title: text("title").notNull(),
  message: text("message").notNull(),
  accentType: text("accent_type").notNull().default("update"), // "info" | "update" | "warning"
  actionUrl: text("action_url"),
  sendPush: boolean("send_push").notNull().default(true),
  fcmDeliveredCount: integer("fcm_delivered_count").notNull().default(0),
  fcmDeviceCount: integer("fcm_device_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type CloudBroadcast = typeof cloudBroadcastsTable.$inferSelect;
export type InsertCloudBroadcast = typeof cloudBroadcastsTable.$inferInsert;
