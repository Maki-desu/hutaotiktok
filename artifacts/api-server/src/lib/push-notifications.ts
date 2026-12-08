import { inArray } from "drizzle-orm";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { db, appUpdateDevicesTable } from "@workspace/db";
import { logger } from "./logger";

export type PushResult =
  | { status: "sent"; deviceCount: number; deliveredCount: number }
  | { status: "partial" | "failed"; deviceCount: number; deliveredCount: number }
  | { status: "not_configured"; deviceCount: number; deliveredCount: 0 }
  | { status: "skipped"; deviceCount: number; deliveredCount: 0 };

export interface UserPushStreamEvent {
  type:
    | "connected"
    | "custom_push"
    | "announcement"
    | "app_update"
    | "cloud_update"
    | "cloud_announcement"
    | "database_switched";
  id?: number;
  broadcastId?: string;
  versionCode?: number;
  timestamp: string;
}

type UserPushListener = (event: UserPushStreamEvent) => void;
const userPushListeners = new Set<UserPushListener>();

export function getUserPushSubscriberCount(): number {
  return userPushListeners.size;
}

export function subscribeUserPushEvents(listener: UserPushListener): () => void {
  userPushListeners.add(listener);
  return () => {
    userPushListeners.delete(listener);
  };
}

export function emitUserPushEvent(
  event: Omit<UserPushStreamEvent, "timestamp">,
): void {
  const payload: UserPushStreamEvent = {
    ...event,
    timestamp: new Date().toISOString(),
  };
  for (const listener of userPushListeners) {
    try {
      listener(payload);
    } catch {
      /* ignore individual closed socket errors */
    }
  }
}

async function sendMulticastToRegisteredDevices(payload: {
  title: string;
  body: string;
  channelId: string;
  data: Record<string, string>;
  contextLabel: string;
}): Promise<PushResult> {
  let deviceCount = 0;
  let deliveredCount = 0;

  try {
    const tokens = await db
      .select({ token: appUpdateDevicesTable.token })
      .from(appUpdateDevicesTable);
    deviceCount = tokens.length;

    const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!serviceAccountJson) {
      return { status: "not_configured", deviceCount, deliveredCount: 0 };
    }
    if (deviceCount === 0) {
      return { status: "sent", deviceCount: 0, deliveredCount: 0 };
    }

    const serviceAccount = JSON.parse(serviceAccountJson);
    const app =
      getApps().find((existingApp) => existingApp.name === "hutaotik-app-updates") ??
      initializeApp(
        { credential: cert(serviceAccount) },
        "hutaotik-app-updates",
      );
    const messaging = getMessaging(app);
    const invalidTokens: string[] = [];

    for (let index = 0; index < tokens.length; index += 500) {
      const batch = tokens.slice(index, index + 500);
      const result = await messaging.sendEachForMulticast({
        tokens: batch.map(({ token }) => token),
        notification: {
          title: payload.title,
          body: payload.body,
        },
        data: payload.data,
        android: {
          notification: { channelId: payload.channelId },
        },
      });
      deliveredCount += result.successCount;

      const failedCodes = result.responses.flatMap((response) =>
        response.success ? [] : [response.error?.code ?? "unknown"],
      );
      if (failedCodes.length > 0) {
        logger.warn({ failedCodes }, `Some Hutaotik ${payload.contextLabel} push alerts were rejected.`);
      }

      result.responses.forEach((response, responseIndex) => {
        if (
          !response.success &&
          (response.error?.code === "messaging/registration-token-not-registered" ||
            response.error?.code === "messaging/invalid-registration-token")
        ) {
          invalidTokens.push(batch[responseIndex].token);
        }
      });
    }

    if (invalidTokens.length > 0) {
      await db
        .delete(appUpdateDevicesTable)
        .where(inArray(appUpdateDevicesTable.token, invalidTokens));
    }

    return {
      status: deliveredCount === deviceCount ? "sent" : deliveredCount > 0 ? "partial" : "failed",
      deviceCount,
      deliveredCount,
    };
  } catch (error) {
    logger.error({ err: error }, `Could not send Hutaotik ${payload.contextLabel} push notifications.`);
    return {
      status: deliveredCount > 0 ? "partial" : "failed",
      deviceCount,
      deliveredCount,
    };
  }
}

export async function notifyAppUpdateDevices(
  versionCode: number,
  versionName: string,
  title?: string,
): Promise<PushResult> {
  emitUserPushEvent({ type: "app_update", versionCode });
  const notificationTitle = title?.trim()
    ? `HutaoTik ${versionName} — ${title.trim()}`
    : "HutaoTik update available";

  return sendMulticastToRegisteredDevices({
    title: notificationTitle,
    body: `Version ${versionName} is ready to install.`,
    channelId: "hutaotik_updates",
    data: {
      type: "app_update",
      versionCode: String(versionCode),
    },
    contextLabel: "update",
  });
}

export async function notifyAnnouncementDevices(
  announcementId: number,
  colorType: string,
  content: string,
): Promise<PushResult> {
  emitUserPushEvent({ type: "announcement", id: announcementId });
  const heading =
    colorType === "warning"
      ? "HutaoTik Notice"
      : colorType === "update"
        ? "HutaoTik Update News"
        : "HutaoTik Announcement";
  const body = content.trim().slice(0, 220);

  return sendMulticastToRegisteredDevices({
    title: heading,
    body: body || "Tap to read the latest announcement in HutaoTik.",
    channelId: "hutaotik_announcements",
    data: {
      type: "announcement",
      announcementId: String(announcementId),
      colorType,
    },
    contextLabel: "announcement",
  });
}

export async function notifyCustomPushDevices(
  pushId: number,
  title: string,
  body: string,
  accentType: string,
  targetRoute: string,
): Promise<PushResult> {
  emitUserPushEvent({ type: "custom_push", id: pushId });
  return sendMulticastToRegisteredDevices({
    title: title.trim().slice(0, 100) || "HutaoTik Alert",
    body: body.trim().slice(0, 240),
    channelId: "hutaotik_custom_push",
    data: {
      type: "custom_push",
      pushId: String(pushId),
      accentType,
      route: targetRoute,
    },
    contextLabel: "custom push",
  });
}

export async function notifyCloudBroadcastDevices(params: {
  id: string;
  kind: "update" | "announcement";
  versionName?: string | null;
  title: string;
  message: string;
  accentType: string;
  actionUrl?: string | null;
}): Promise<PushResult> {
  emitUserPushEvent({
    type: params.kind === "update" ? "cloud_update" : "cloud_announcement",
    broadcastId: params.id,
  });

  const heading =
    params.kind === "update"
      ? params.versionName?.trim()
        ? `HutaoTik ${params.versionName.trim()} — ${params.title.trim()}`
        : params.title.trim() || "HutaoTik Cloud Update"
      : params.title.trim() || "HutaoTik Announcement";

  const body = params.message.trim().slice(0, 240);

  return sendMulticastToRegisteredDevices({
    title: heading.slice(0, 120),
    body: body || "Open OPT in HutaoTik to view this message.",
    channelId:
      params.kind === "update" ? "hutaotik_updates" : "hutaotik_announcements",
    data: {
      type: params.kind === "update" ? "cloud_update" : "cloud_announcement",
      broadcastId: params.id,
      kind: params.kind,
      accentType: params.accentType,
      ...(params.versionName ? { versionName: params.versionName } : {}),
      ...(params.actionUrl ? { actionUrl: params.actionUrl } : {}),
    },
    contextLabel: params.kind === "update" ? "cloud update" : "cloud announcement",
  });
}
