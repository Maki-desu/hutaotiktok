import {
  openFloatingAccessibilitySettings,
  requestFloatingBackgroundPopupPermission,
  requestFloatingOverlayPermission,
} from "@/lib/floating-window";
import { requestAppNotificationPermission } from "@/lib/notifications";

export interface AppPermissionsStatus {
  isAndroid: boolean;
  sdkInt: number;
  isXiaomi: boolean;
  notificationsGranted: boolean;
  mediaGranted: boolean;
  overlayGranted: boolean;
  backgroundPopupGranted: boolean;
  accessibilityGranted: boolean;
  accessibilityConnected: boolean;
  batteryUnrestricted: boolean;
  installPackagesGranted: boolean;
}

interface NativePermissionsBridge {
  getAppPermissionsStatus?: () => string;
  requestNotificationPermission?: () => string;
  requestMediaGalleryAccess?: () => boolean;
  hasMediaGalleryAccess?: () => boolean;
  requestBatteryOptimizationExemption?: () => boolean;
  requestInstallUnknownAppsPermission?: () => boolean;
  getFloatingWindowPermissions?: () => string;
  supportsFloatingWindow?: () => boolean;
}

declare global {
  interface Window {
    onAppPermissionsChanged?: () => void;
  }
}

export const PERMISSIONS_PROMPTED_KEY = "taotik-permissions-setup-v1-done";

function getPermissionsBridge(): NativePermissionsBridge | null {
  if (typeof window === "undefined") return null;
  return (
    (window as Window & { AndroidStorageBridge?: NativePermissionsBridge })
      .AndroidStorageBridge ?? null
  );
}

export function isAndroidPermissionsSupported(): boolean {
  const bridge = getPermissionsBridge();
  if (!bridge) return false;
  if (bridge.getAppPermissionsStatus) return true;
  try {
    if (bridge.supportsFloatingWindow?.()) return true;
  } catch {
    /* ignore */
  }
  return Boolean(bridge.requestNotificationPermission || bridge.hasMediaGalleryAccess);
}

export function getAppPermissionsStatus(): AppPermissionsStatus {
  const bridge = getPermissionsBridge();
  if (bridge?.getAppPermissionsStatus) {
    try {
      const raw = bridge.getAppPermissionsStatus();
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AppPermissionsStatus>;
        return {
          isAndroid: Boolean(parsed.isAndroid),
          sdkInt: Number(parsed.sdkInt ?? 0),
          isXiaomi: Boolean(parsed.isXiaomi),
          notificationsGranted: Boolean(parsed.notificationsGranted),
          mediaGranted: Boolean(parsed.mediaGranted),
          overlayGranted: Boolean(parsed.overlayGranted),
          backgroundPopupGranted:
            parsed.backgroundPopupGranted !== undefined
              ? Boolean(parsed.backgroundPopupGranted)
              : true,
          accessibilityGranted: Boolean(parsed.accessibilityGranted),
          accessibilityConnected: Boolean(parsed.accessibilityConnected),
          batteryUnrestricted:
            parsed.batteryUnrestricted !== undefined
              ? Boolean(parsed.batteryUnrestricted)
              : true,
          installPackagesGranted:
            parsed.installPackagesGranted !== undefined
              ? Boolean(parsed.installPackagesGranted)
              : true,
        };
      }
    } catch {
      /* fall through to legacy bridge */
    }
  }

  let overlayGranted = false;
  let accessibilityGranted = false;
  let accessibilityConnected = false;
  let backgroundPopupGranted = true;
  let isXiaomi = false;

  if (bridge?.getFloatingWindowPermissions) {
    try {
      const raw = bridge.getFloatingWindowPermissions();
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        overlayGranted = Boolean(parsed.overlayGranted);
        accessibilityGranted = Boolean(parsed.accessibilityGranted);
        accessibilityConnected = Boolean(parsed.accessibilityConnected);
        backgroundPopupGranted =
          parsed.backgroundPopupGranted !== undefined
            ? Boolean(parsed.backgroundPopupGranted)
            : true;
        isXiaomi = Boolean(parsed.isXiaomi);
      }
    } catch {
      /* ignore */
    }
  }

  const isAndroid = isAndroidPermissionsSupported();
  let mediaGranted = false;
  try {
    mediaGranted = Boolean(bridge?.hasMediaGalleryAccess?.());
  } catch {
    /* ignore */
  }

  const notifGranted =
    !isAndroid &&
    typeof Notification !== "undefined" &&
    Notification.permission === "granted";

  return {
    isAndroid,
    sdkInt: 0,
    isXiaomi,
    notificationsGranted: notifGranted,
    mediaGranted,
    overlayGranted,
    backgroundPopupGranted,
    accessibilityGranted,
    accessibilityConnected,
    batteryUnrestricted: true,
    installPackagesGranted: true,
  };
}

export function hasMissingCoreAndroidPermissions(status: AppPermissionsStatus): boolean {
  if (!status.isAndroid) return false;
  if (!status.notificationsGranted) return true;
  if (!status.mediaGranted) return true;
  if (!status.overlayGranted) return true;
  if (status.isXiaomi && !status.backgroundPopupGranted) return true;
  if (!status.accessibilityGranted) return true;
  return false;
}

export function hasPromptedPermissionsSetup(): boolean {
  if (typeof localStorage === "undefined") return true;
  try {
    return localStorage.getItem(PERMISSIONS_PROMPTED_KEY) === "1";
  } catch {
    return false;
  }
}

export function markPermissionsSetupPrompted(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(PERMISSIONS_PROMPTED_KEY, "1");
  } catch {
    /* ignore */
  }
}

export async function requestNotificationsPerm(): Promise<boolean> {
  const result = await requestAppNotificationPermission();
  return result === "granted";
}

export function requestMediaPerm(): boolean {
  const bridge = getPermissionsBridge();
  if (!bridge?.requestMediaGalleryAccess) return false;
  try {
    return Boolean(bridge.requestMediaGalleryAccess());
  } catch {
    return false;
  }
}

export function requestOverlayPerm(): boolean {
  return requestFloatingOverlayPermission();
}

export function requestBackgroundPopupPerm(): boolean {
  return requestFloatingBackgroundPopupPermission();
}

export function requestAccessibilityPerm(): boolean {
  return openFloatingAccessibilitySettings();
}

export function requestBatteryPerm(): boolean {
  const bridge = getPermissionsBridge();
  if (!bridge?.requestBatteryOptimizationExemption) return false;
  try {
    return Boolean(bridge.requestBatteryOptimizationExemption());
  } catch {
    return false;
  }
}

export function requestInstallAppsPerm(): boolean {
  const bridge = getPermissionsBridge();
  if (!bridge?.requestInstallUnknownAppsPermission) return false;
  try {
    return Boolean(bridge.requestInstallUnknownAppsPermission());
  } catch {
    return false;
  }
}

const permissionListeners = new Set<() => void>();
let nativeCallbackInstalled = false;
let originalNativeCallback: (() => void) | undefined;

function handleNativePermissionEvent(): void {
  originalNativeCallback?.();
  permissionListeners.forEach((fn) => fn());
}

export function subscribeAppPermissionsChanged(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  permissionListeners.add(listener);
  if (!nativeCallbackInstalled) {
    originalNativeCallback = window.onAppPermissionsChanged;
    window.onAppPermissionsChanged = handleNativePermissionEvent;
    nativeCallbackInstalled = true;
  }
  const onFocus = () => listener();
  window.addEventListener("focus", onFocus);
  return () => {
    window.removeEventListener("focus", onFocus);
    permissionListeners.delete(listener);
    if (permissionListeners.size === 0 && nativeCallbackInstalled) {
      window.onAppPermissionsChanged = originalNativeCallback;
      originalNativeCallback = undefined;
      nativeCallbackInstalled = false;
    }
  };
}
