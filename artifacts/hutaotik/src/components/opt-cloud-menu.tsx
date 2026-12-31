import { memo, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import {
  AlertTriangle,
  BellRing,
  ChevronDown,
  Cloud,
  CloudOff,
  Database,
  ExternalLink,
  Megaphone,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { SiDiscord } from "react-icons/si";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { apiUrl } from "@/lib/api-url";
import {
  deleteLocalCloudBroadcast,
  getUnseenCloudCount,
  loadCloudVault,
  markAllCloudBroadcastsSeen,
  onCloudBroadcastsChanged,
  syncCloudBroadcastsFromServer,
  type CloudBroadcastKind,
  type CloudVaultState,
} from "@/lib/cloud-broadcasts";
import {
  DISCORD_DATABASE_INVITE_URL,
  getDatabaseHealthAlertState,
  onDatabaseHealthChanged,
  reportDatabaseHealth,
  shouldShowOptDatabaseWarning,
  type DatabaseHealthAlertState,
} from "@/lib/database-health-alert";

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString();
}

function accentStripeClass(accent: string): string {
  if (accent === "warning") return "border-l-amber-400/90";
  if (accent === "update") return "border-l-primary/90";
  return "border-l-sky-400/90";
}

function accentDotClass(accent: string): string {
  if (accent === "warning") return "bg-amber-400";
  if (accent === "update") return "bg-primary";
  return "bg-sky-400";
}

export const OptCloudMenu = memo(function OptCloudMenu() {
  const queryClient = useContext(QueryClientContext);
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<CloudBroadcastKind>("update");
  const [vault, setVault] = useState<CloudVaultState>(() => loadCloudVault());
  const [dbHealth, setDbHealth] = useState<DatabaseHealthAlertState>(() =>
    getDatabaseHealthAlertState(),
  );
  const [syncing, setSyncing] = useState(false);

  const runSync = useCallback(async (notify = true) => {
    setSyncing(true);
    try {
      const result = await syncCloudBroadcastsFromServer({ notify });
      setVault(result.vault);
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    setVault(loadCloudVault());
    setDbHealth(getDatabaseHealthAlertState());
    const unsubStorage = onCloudBroadcastsChanged(() => {
      setVault(loadCloudVault());
    });
    const unsubDbHealth = onDatabaseHealthChanged(() => {
      setDbHealth(getDatabaseHealthAlertState());
    });

    void runSync(true);

    const onFocusOrVisible = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void runSync(true);
      }
    };
    const onManualTrigger = () => {
      void runSync(true);
    };

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void runSync(true);
      }
    }, 45_000);

    let eventSource: EventSource | null = null;
    if (typeof EventSource !== "undefined") {
      try {
        eventSource = new EventSource(apiUrl("/api/push-notifications/stream"));
        eventSource.addEventListener("push_event", (event) => {
          try {
            const parsed = JSON.parse((event as MessageEvent).data) as { type?: string };
            if (
              parsed?.type === "cloud_update" ||
              parsed?.type === "cloud_announcement"
            ) {
              void runSync(true);
            } else if (parsed?.type === "database_switched") {
              reportDatabaseHealth({ active: true, reason: null, notify: false });
              void queryClient?.invalidateQueries();
              void runSync(true);
              window.dispatchEvent(new Event("hutaotik:check-update"));
            }
          } catch {
            /* ignore malformed SSE frames */
          }
        });
      } catch {
        eventSource = null;
      }
    }

    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    window.addEventListener("hutaotik:sync-cloud-broadcasts", onManualTrigger);

    return () => {
      unsubStorage();
      unsubDbHealth();
      window.clearInterval(pollTimer);
      eventSource?.close();
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
      window.removeEventListener("hutaotik:sync-cloud-broadcasts", onManualTrigger);
    };
  }, [queryClient, runSync]);

  const updates = useMemo(
    () => vault.items.filter((item) => item.kind === "update"),
    [vault.items],
  );
  const announcements = useMemo(
    () => vault.items.filter((item) => item.kind === "announcement"),
    [vault.items],
  );

  const unseenTotal = useMemo(() => getUnseenCloudCount(vault), [vault]);
  const unseenUpdates = useMemo(
    () => updates.filter((item) => item.seenAt === null).length,
    [updates],
  );
  const unseenAnnouncements = useMemo(
    () => announcements.filter((item) => item.seenAt === null).length,
    [announcements],
  );

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      setOpen(nextOpen);
      if (nextOpen) {
        if (unseenAnnouncements > 0 && unseenUpdates === 0) {
          setActiveTab("announcement");
        } else if (updates.length === 0 && announcements.length > 0) {
          setActiveTab("announcement");
        }
        const updated = markAllCloudBroadcastsSeen();
        setVault(updated);
      }
    },
    [announcements.length, unseenAnnouncements, unseenUpdates, updates.length],
  );

  const handleDelete = useCallback((id: string) => {
    const next = deleteLocalCloudBroadcast(id);
    setVault(next);
  }, []);

  const visibleList = activeTab === "update" ? updates : announcements;
  const isOffline = vault.lastSyncStatus === "offline";
  const isDbInactive = shouldShowOptDatabaseWarning(dbHealth);

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="opt-menu-trigger"
          aria-label={
            isDbInactive
              ? "OPT cloud updates — database inactive"
              : unseenTotal > 0
                ? `OPT cloud updates and announcements (${unseenTotal} new)`
                : "OPT cloud updates and announcements"
          }
          className={`group relative inline-flex h-8 items-center gap-1.5 px-3 rounded-full text-xs font-semibold cursor-pointer border outline-none focus-visible:ring-2 focus-visible:ring-ring whitespace-nowrap shrink-0 transition-colors ${
            isDbInactive
              ? "text-foreground border-amber-500/55 bg-amber-500/12 shadow-[0_4px_14px_rgba(245,158,11,0.18)]"
              : unseenTotal > 0
                ? "text-foreground border-primary/45 bg-primary/12 shadow-[0_4px_14px_hsl(var(--primary)/0.16)]"
                : "text-foreground/90 border-border/80 bg-card/90 hover:bg-secondary/80 shadow-sm"
          }`}
        >
          {isDbInactive ? (
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          ) : (
            <Cloud className="w-3.5 h-3.5 text-primary shrink-0" />
          )}
          <span className="tracking-wide">OPT</span>
          {unseenTotal > 0 ? (
            <span
              data-testid="opt-unread-badge"
              className="inline-flex min-w-[1.1rem] h-[1.1rem] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground tabular-nums"
            >
              {unseenTotal > 9 ? "9+" : unseenTotal}
            </span>
          ) : isDbInactive ? (
            <span className="text-[10px] font-bold text-amber-400">DB</span>
          ) : vault.items.length > 0 ? (
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-emerald-400/90 shrink-0"
            />
          ) : null}
          <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0" />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        sideOffset={8}
        className="w-[21rem] sm:w-[23rem] max-w-[calc(100vw-1.5rem)] rounded-2xl border border-border/85 bg-popover/95 p-0 shadow-[0_20px_48px_-10px_rgba(0,0,0,0.75)] backdrop-blur-xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3.5 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Cloud className="h-3.5 w-3.5 text-primary shrink-0" />
              <p className="text-xs font-bold tracking-tight text-foreground">
                OPT Cloud Inbox
              </p>
            </div>
            <p className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
              {isOffline ? (
                <>
                  <CloudOff className="h-2.5 w-2.5 text-amber-400 shrink-0" />
                  <span>Offline · Saved locally on this device</span>
                </>
              ) : (
                <span>Saved permanently on this device</span>
              )}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={syncing}
            onClick={() => void runSync(false)}
            className="h-7 gap-1 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground shrink-0"
          >
            <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} />
            <span>Sync</span>
          </Button>
        </div>

        {/* Database Inactive Notice inside OPT Inbox */}
        {isDbInactive && (
          <div
            data-testid="opt-db-inactive-notice"
            className="border-b border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 space-y-2"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <div className="min-w-0 space-y-0.5">
                <p className="text-[11px] font-bold text-foreground leading-snug">
                  Database is no longer active
                </p>
                <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                  Join Discord to get the new database link if you want to keep receiving updates from the admin.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <a
                href={DISCORD_DATABASE_INVITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-indigo-400/45 bg-indigo-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-500/30 transition-colors whitespace-nowrap"
              >
                <SiDiscord className="h-3 w-3 shrink-0 text-indigo-300" />
                <span>Join Discord</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  window.location.hash = "#/database";
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:border-primary/50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Database className="h-3 w-3 shrink-0 text-primary" />
                <span>Connect DB</span>
              </button>
            </div>
          </div>
        )}

        {/* Underline Tabs */}
        <div className="grid grid-cols-2 border-b border-border/70 bg-background/35">
          <button
            type="button"
            data-testid="opt-tab-updates"
            onClick={() => setActiveTab("update")}
            className={`relative flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === "update"
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
            <span>Updates</span>
            <span className="text-[10px] font-bold tabular-nums text-muted-foreground">
              ({updates.length})
            </span>
            {activeTab === "update" && (
              <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-primary" />
            )}
          </button>

          <button
            type="button"
            data-testid="opt-tab-announcements"
            onClick={() => setActiveTab("announcement")}
            className={`relative flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === "announcement"
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Megaphone className="h-3.5 w-3.5 text-sky-400 shrink-0" />
            <span>Announcements</span>
            <span className="text-[10px] font-bold tabular-nums text-muted-foreground">
              ({announcements.length})
            </span>
            {activeTab === "announcement" && (
              <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-primary" />
            )}
          </button>
        </div>

        {/* Saved Items List */}
        <div className="max-h-[22rem] overflow-y-auto divide-y divide-border/60">
          {visibleList.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <span className="mx-auto mb-2.5 flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                {activeTab === "update" ? (
                  <Sparkles className="h-4 w-4" />
                ) : (
                  <BellRing className="h-4 w-4" />
                )}
              </span>
              <p className="text-xs font-semibold text-foreground">
                {activeTab === "update"
                  ? "No saved cloud updates"
                  : "No saved announcements"}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                {activeTab === "update"
                  ? "Cloud updates from admin save permanently here so you never lose update instructions even if the database is gone."
                  : "Local announcements from admin save permanently here until you delete them."}
              </p>
            </div>
          ) : (
            visibleList.map((item) => (
              <article
                key={item.id}
                data-testid={`opt-item-${item.kind}`}
                className={`border-l-2 ${accentStripeClass(item.accentType)} px-3.5 py-3 space-y-2 bg-transparent hover:bg-accent/25 transition-colors`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                      <span
                        className={`h-1.5 w-1.5 rounded-full shrink-0 ${accentDotClass(item.accentType)}`}
                      />
                      {item.versionName && (
                        <span className="font-mono font-bold text-primary">
                          {item.versionName.startsWith("v")
                            ? item.versionName
                            : `v${item.versionName}`}
                        </span>
                      )}
                      {item.versionName && <span>·</span>}
                      <span className="tabular-nums">
                        {formatRelativeTime(item.createdAt)}
                      </span>
                      <span>·</span>
                      <span>Saved locally</span>
                    </div>
                    <h4 className="mt-0.5 text-xs font-bold leading-snug text-foreground break-words">
                      {item.title}
                    </h4>
                  </div>
                </div>

                <p className="whitespace-pre-wrap break-words text-[11.5px] leading-relaxed text-foreground/85">
                  {item.message}
                </p>

                <div className="flex flex-col gap-1.5 pt-1">
                  {item.actionUrl && (
                    <a
                      href={item.actionUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-primary/35 bg-primary/10 px-2.5 py-1.5 text-[11px] font-semibold text-primary hover:bg-primary/15 transition-colors"
                    >
                      <ExternalLink className="h-3 w-3 shrink-0" />
                      <span>Open link</span>
                    </a>
                  )}

                  {item.kind === "update" ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="opt-delete-update-btn"
                      onClick={() => handleDelete(item.id)}
                      className="h-auto w-full justify-center gap-1.5 whitespace-normal rounded-lg border-border/80 bg-background/60 px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="h-3 w-3 shrink-0" />
                      <span>Delete this if you&apos;ve updated to the new version</span>
                    </Button>
                  ) : (
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-testid="opt-delete-announcement-btn"
                        onClick={() => handleDelete(item.id)}
                        className="h-7 gap-1 px-2 text-[11px] font-medium text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-3 w-3 shrink-0" />
                        <span>Delete</span>
                      </Button>
                    </div>
                  )}
                </div>
              </article>
            ))
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
