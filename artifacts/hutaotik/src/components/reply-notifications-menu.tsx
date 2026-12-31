import { memo, useCallback, useEffect, useState } from "react";
import {
  Bell,
  CheckCheck,
  MessageCircle,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  buildSuggestionDeepLink,
  clearReplyNotifications,
  getUnreadReplyCount,
  loadReplyNotificationStore,
  markAllReplyNotificationsRead,
  markReplyNotificationRead,
  onReplyNotificationsChanged,
  pollReplyNotifications,
  type ReplyNotification,
} from "@/lib/reply-notifications";
import { formatRelativeTime } from "@/lib/suggestions";

const POLL_INTERVAL_MS = 45_000;

function formatBadgeCount(count: number): string {
  if (count > 99) return "99+";
  return String(count);
}

export const SuggestionsUnreadBadge = memo(function SuggestionsUnreadBadge() {
  const [unreadCount, setUnreadCount] = useState(() => getUnreadReplyCount());

  useEffect(() => {
    const sync = () => setUnreadCount(getUnreadReplyCount());
    sync();
    return onReplyNotificationsChanged(sync);
  }, []);

  if (unreadCount <= 0) return null;

  return (
    <span
      data-testid="nav-suggestions-unread-badge"
      aria-label={`${unreadCount} unread ${unreadCount === 1 ? "reply" : "replies"}`}
      className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-primary px-1.5 font-mono text-[10px] font-bold leading-none text-primary-foreground tabular-nums"
    >
      {formatBadgeCount(unreadCount)}
    </span>
  );
});

export const ReplyNotificationsMenu = memo(function ReplyNotificationsMenu({
  onNavigate,
  overBanner = false,
}: {
  onNavigate: (path: string) => void;
  overBanner?: boolean;
}) {
  const [notifications, setNotifications] = useState<ReplyNotification[]>(
    () => loadReplyNotificationStore().notifications,
  );
  const [open, setOpen] = useState(false);

  const syncFromStorage = useCallback(() => {
    setNotifications(loadReplyNotificationStore().notifications);
  }, []);

  useEffect(() => {
    syncFromStorage();
    const unsub = onReplyNotificationsChanged(syncFromStorage);

    const runPoll = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void pollReplyNotifications();
    };

    // Initial check shortly after mount so page hydration stays smooth
    const initialTimer = window.setTimeout(runPoll, 2_500);
    const interval = window.setInterval(runPoll, POLL_INTERVAL_MS);

    const onFocusOrVisible = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        runPoll();
      }
    };

    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);

    return () => {
      unsub();
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [syncFromStorage]);

  const unreadCount = notifications.reduce((acc, item) => acc + (item.read ? 0 : 1), 0);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      void pollReplyNotifications();
    }
  };

  const handleSelectNotification = (notif: ReplyNotification) => {
    markReplyNotificationRead(notif.id);
    setOpen(false);
    onNavigate(buildSuggestionDeepLink(notif.suggestionId, notif.commentId));
  };

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="reply-notifications-trigger"
          aria-label={
            unreadCount > 0
              ? `Reply notifications (${unreadCount} unread)`
              : "Reply notifications"
          }
          className={`group relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border outline-none cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
            overBanner
              ? unreadCount > 0
                ? "border-primary/60 bg-black/60 text-primary backdrop-blur-md hover:bg-black/75"
                : "border-white/25 bg-black/50 text-white backdrop-blur-md hover:border-primary/55 hover:bg-black/65"
              : unreadCount > 0
                ? "border-primary/50 bg-primary/12 text-primary"
                : "border-border bg-card text-foreground hover:bg-secondary"
          }`}
        >
          <Bell className="h-4 w-4 shrink-0" />
          {unreadCount > 0 && (
            <span
              data-testid="reply-notifications-badge"
              className="absolute -right-1.5 -top-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full border border-background bg-primary px-1 font-mono text-[10px] font-bold leading-none text-primary-foreground tabular-nums"
            >
              {formatBadgeCount(unreadCount)}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        sideOffset={8}
        className="w-[20.5rem] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-border/80 bg-popover/95 p-0 shadow-[0_18px_42px_-8px_rgba(0,0,0,0.72)] backdrop-blur-xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-foreground">Replies</span>
            {unreadCount > 0 && (
              <span className="font-mono text-[11px] font-semibold text-primary tabular-nums">
                {unreadCount} new
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => markAllReplyNotificationsRead()}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark read
              </button>
            )}
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={() => clearReplyNotifications()}
                aria-label="Clear reply notifications"
                title="Clear all"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* List */}
        {notifications.length === 0 ? (
          <div className="px-4 py-7 text-center">
            <Bell className="mx-auto h-6 w-6 text-muted-foreground/45" />
            <p className="mt-2 text-xs font-semibold text-foreground">No reply alerts yet</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              Replies to your bug reports, comments, or followed threads will appear here.
            </p>
            <DropdownMenuItem
              onSelect={() => onNavigate("/suggestions")}
              className="mt-3 justify-center rounded-xl border border-border/70 bg-background/60 py-1.5 text-xs font-semibold text-foreground cursor-pointer focus:bg-accent"
            >
              Open Bug Report &amp; Suggestions
            </DropdownMenuItem>
          </div>
        ) : (
          <div className="max-h-[22rem] divide-y divide-border/50 overflow-y-auto p-1">
            {notifications.map((notif) => {
              const isAdminReply =
                notif.kind === "admin_note" || notif.kind === "admin_comment";
              return (
                <DropdownMenuItem
                  key={notif.id}
                  onSelect={() => handleSelectNotification(notif)}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2.5 transition-colors focus:bg-accent/80 ${
                    !notif.read ? "bg-primary/[0.06]" : ""
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                      isAdminReply
                        ? "bg-primary/15 text-primary"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {isAdminReply ? (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    ) : (
                      <MessageCircle className="h-3.5 w-3.5" />
                    )}
                  </span>

                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-foreground">
                        {notif.title}
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5 text-[10px] text-muted-foreground">
                        {!notif.read && (
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 rounded-full bg-primary"
                          />
                        )}
                        <span>{formatRelativeTime(notif.createdAt)}</span>
                      </span>
                    </span>

                    <span className="line-clamp-2 block text-xs leading-snug text-foreground/85">
                      {notif.preview}
                    </span>

                    {notif.threadSnippet && (
                      <span className="line-clamp-1 block text-[11px] text-muted-foreground/80">
                        On: {notif.threadSnippet}
                      </span>
                    )}
                  </span>
                </DropdownMenuItem>
              );
            })}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
