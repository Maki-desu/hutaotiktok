import { memo, useEffect, useState } from "react";
import { AlertTriangle, Database, ExternalLink, X } from "lucide-react";
import { SiDiscord } from "react-icons/si";
import {
  DISCORD_DATABASE_INVITE_URL,
  dismissDatabaseInactiveBanner,
  getDatabaseHealthAlertState,
  onDatabaseHealthChanged,
  type DatabaseHealthAlertState,
} from "@/lib/database-health-alert";
import type { DatabaseInactiveReason } from "@/lib/database-connection";

export interface DatabaseInactiveBannerContentProps {
  reason: DatabaseInactiveReason | null;
  isOnDatabasePage?: boolean;
  onOpenDatabasePage?: () => void;
  onDismiss?: () => void;
}

export function DatabaseInactiveBannerContent({
  reason,
  isOnDatabasePage = false,
  onOpenDatabasePage,
  onDismiss,
}: DatabaseInactiveBannerContentProps) {
  const statusLabel =
    reason === "removed"
      ? "Database disconnected"
      : reason === "fallback"
        ? "No active database"
        : "Database inactive";

  return (
    <section
      role="alert"
      aria-live="polite"
      data-testid="database-inactive-banner"
      className="animate-card-bounce-in relative overflow-hidden rounded-2xl border border-amber-500/45 bg-card p-4 shadow-sm"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-br from-amber-500/12 via-transparent to-indigo-500/8"
      />

      <div className="relative space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-400">
              <AlertTriangle className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-amber-400">
                <span>{statusLabel}</span>
                <span aria-hidden="true" className="text-muted-foreground">·</span>
                <span className="text-muted-foreground">Admin updates paused</span>
              </div>
              <h2 className="text-sm font-bold leading-snug text-foreground">
                Your database is no longer active
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                HutaoTik detected that the current database is no longer available. Join our
                Discord server to get the new database link and reconnect if you want to keep
                receiving updates and announcements from the admin.
              </p>
            </div>
          </div>

          {onDismiss && (
            <button
              type="button"
              data-testid="database-inactive-dismiss-btn"
              onClick={onDismiss}
              aria-label="Dismiss database notice"
              className="flex h-11 w-11 -mr-2 -mt-2 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <a
            href={DISCORD_DATABASE_INVITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="database-inactive-discord-link"
            className="interactive-element inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl border border-indigo-400/45 bg-indigo-500/20 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 whitespace-nowrap"
          >
            <SiDiscord className="h-4 w-4 shrink-0 text-indigo-300" />
            <span>Join Discord for New DB</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-80" />
          </a>

          {!isOnDatabasePage && onOpenDatabasePage && (
            <button
              type="button"
              data-testid="database-inactive-open-settings-btn"
              onClick={onOpenDatabasePage}
              className="inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl border border-border bg-secondary/70 px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:border-primary/50 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 whitespace-nowrap cursor-pointer"
            >
              <Database className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span>Connect New Database</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export const DatabaseInactiveBanner = memo(function DatabaseInactiveBanner({
  currentPath,
  onNavigate,
}: {
  currentPath: string;
  onNavigate: (path: string) => void;
}) {
  const [health, setHealth] = useState<DatabaseHealthAlertState>(() =>
    getDatabaseHealthAlertState(),
  );

  useEffect(() => {
    setHealth(getDatabaseHealthAlertState());
    return onDatabaseHealthChanged(() => {
      setHealth(getDatabaseHealthAlertState());
    });
  }, []);

  if (
    health.status !== "inactive" ||
    health.dismissedBanner ||
    currentPath === "/admin"
  ) {
    return null;
  }

  return (
    <DatabaseInactiveBannerContent
      reason={health.reason}
      isOnDatabasePage={currentPath === "/database"}
      onOpenDatabasePage={() => onNavigate("/database")}
      onDismiss={() => {
        dismissDatabaseInactiveBanner();
      }}
    />
  );
});
