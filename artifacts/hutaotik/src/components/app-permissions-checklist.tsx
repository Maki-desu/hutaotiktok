import { useCallback, useEffect, useState } from "react";
import {
  BatteryCharging,
  Bell,
  Check,
  Download,
  Eye,
  FolderOpen,
  Layers,
  ShieldCheck,
  Smartphone,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  getAppPermissionsStatus,
  hasMissingCoreAndroidPermissions,
  hasPromptedPermissionsSetup,
  markPermissionsSetupPrompted,
  requestAccessibilityPerm,
  requestBackgroundPopupPerm,
  requestBatteryPerm,
  requestInstallAppsPerm,
  requestMediaPerm,
  requestNotificationsPerm,
  requestOverlayPerm,
  subscribeAppPermissionsChanged,
  type AppPermissionsStatus,
} from "@/lib/app-permissions";
import { hasCompletedOnboarding } from "@/lib/onboarding";

interface PermissionRow {
  id: string;
  title: string;
  description: string;
  granted: boolean;
  grantedLabel: string;
  actionLabel: string;
  optional?: boolean;
  icon: typeof Bell;
  onRequest: () => void | Promise<void>;
}

export function AppPermissionsChecklist({ compact = false }: { compact?: boolean }) {
  const [status, setStatus] = useState<AppPermissionsStatus>(() =>
    getAppPermissionsStatus(),
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setStatus(getAppPermissionsStatus());
  }, []);

  useEffect(() => {
    return subscribeAppPermissionsChanged(refresh);
  }, [refresh]);

  const runAction = async (id: string, fn: () => void | Promise<void>) => {
    setBusyId(id);
    try {
      await fn();
    } finally {
      window.setTimeout(() => {
        refresh();
        setBusyId(null);
      }, 450);
    }
  };

  const rows: PermissionRow[] = [
    {
      id: "notifications",
      title: "Notifications",
      description: "Download progress, completion alerts, and updates.",
      granted: status.notificationsGranted,
      grantedLabel: "Allowed",
      actionLabel: "Allow",
      icon: Bell,
      onRequest: async () => {
        await requestNotificationsPerm();
      },
    },
    {
      id: "media",
      title: "Photos, Videos & Audio",
      description: "Save files and manage them inside Taotik Downloads.",
      granted: status.mediaGranted,
      grantedLabel: "Allowed",
      actionLabel: "Allow",
      icon: FolderOpen,
      onRequest: () => {
        requestMediaPerm();
      },
    },
    {
      id: "overlay",
      title: "Display over other apps",
      description: "Required so the floating icon can appear over video apps.",
      granted: status.overlayGranted,
      grantedLabel: "Allowed",
      actionLabel: "Allow",
      icon: Layers,
      onRequest: () => {
        requestOverlayPerm();
      },
    },
    ...(status.isXiaomi
      ? [
          {
            id: "bg-popup",
            title: "Background pop-up windows",
            description:
              "Required on Xiaomi/Redmi/POCO so tapping the floating icon opens the download sheet over Facebook, TikTok, and X.",
            granted: status.backgroundPopupGranted,
            grantedLabel: "Allowed",
            actionLabel: "Allow",
            icon: Smartphone,
            onRequest: () => {
              requestBackgroundPopupPerm();
            },
          } satisfies PermissionRow,
        ]
      : []),
    {
      id: "accessibility",
      title: "Screen Detection (Accessibility)",
      description:
        "Shows the floating icon only in supported apps and detects video links on screen.",
      granted: status.accessibilityGranted,
      grantedLabel: status.accessibilityConnected ? "Active" : "Enabled",
      actionLabel: "Enable",
      icon: Eye,
      onRequest: () => {
        requestAccessibilityPerm();
      },
    },
    {
      id: "battery",
      title: "Unrestricted battery",
      description: "Prevents Android from closing downloads or the floating icon.",
      granted: status.batteryUnrestricted,
      grantedLabel: "Unrestricted",
      actionLabel: "Allow",
      optional: true,
      icon: BatteryCharging,
      onRequest: () => {
        requestBatteryPerm();
      },
    },
    {
      id: "install",
      title: "Install app updates",
      description: "Lets Taotik install new APK updates directly.",
      granted: status.installPackagesGranted,
      grantedLabel: "Allowed",
      actionLabel: "Allow",
      optional: true,
      icon: Download,
      onRequest: () => {
        requestInstallAppsPerm();
      },
    },
  ];

  const grantedCount = rows.filter((r) => r.granted).length;

  return (
    <div className={compact ? "space-y-2" : "space-y-2.5"} data-testid="app-permissions-checklist">
      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground px-0.5">
        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-primary" />
          Android Permissions
        </span>
        <span className="font-medium">
          {grantedCount} / {rows.length} ready
        </span>
      </div>

      <div className="space-y-2">
        {rows.map((row) => {
          const Icon = row.icon;
          const isBusy = busyId === row.id;
          return (
            <div
              key={row.id}
              data-testid={`perm-row-${row.id}`}
              className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/70 px-3 py-2.5"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                    row.granted
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-primary/12 text-primary"
                  }`}
                >
                  {row.granted ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Icon className="h-3.5 w-3.5" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground leading-tight">
                    {row.title}
                    {row.optional && (
                      <span className="ml-1.5 text-[10px] font-medium text-muted-foreground">
                        Optional
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-muted-foreground leading-snug">
                    {row.description}
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-testid={`perm-btn-${row.id}`}
                disabled={isBusy}
                onClick={() => runAction(row.id, row.onRequest)}
                className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  row.granted
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-primary text-primary-foreground hover:bg-primary/90"
                }`}
              >
                {row.granted ? row.grantedLabel : isBusy ? "Opening…" : row.actionLabel}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Shown once on first launch for existing Android users (who already completed
 * onboarding before this update) when required permissions are still missing.
 */
export function FirstLaunchPermissionsPrompt() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!hasCompletedOnboarding()) return;
    if (hasPromptedPermissionsSetup()) return;
    const status = getAppPermissionsStatus();
    if (!status.isAndroid) return;
    if (!hasMissingCoreAndroidPermissions(status)) {
      markPermissionsSetupPrompted();
      return;
    }
    const timer = window.setTimeout(() => {
      setOpen(true);
    }, 900);
    return () => window.clearTimeout(timer);
  }, []);

  if (!open) return null;

  const dismiss = () => {
    markPermissionsSetupPrompted();
    setOpen(false);
  };

  return (
    <div
      data-testid="first-launch-permissions-prompt"
      role="dialog"
      aria-modal="true"
      aria-label="Allow Taotik Permissions"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-md rounded-3xl border border-primary/35 bg-background p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-lg font-extrabold font-syne tracking-tight text-foreground flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" />
              Allow Taotik Permissions
            </h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Enable these permissions once so downloads, Floating Window, and app detection work smoothly.
            </p>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Skip permissions"
            className="rounded-lg p-1 text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <AppPermissionsChecklist compact />

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/70">
          <Button
            type="button"
            variant="outline"
            onClick={dismiss}
            className="h-9 rounded-xl text-xs font-semibold cursor-pointer"
          >
            Later
          </Button>
          <Button
            type="button"
            onClick={dismiss}
            className="h-9 px-4 rounded-xl text-xs font-bold cursor-pointer"
          >
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
