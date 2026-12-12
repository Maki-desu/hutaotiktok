import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Clock, Rocket, Sparkles, X } from "lucide-react";
import {
  fetchActiveEventBanner,
  formatCountdownLabel,
  isEventBannerActiveNow,
  type ScheduledEventBannerData,
} from "@/lib/event-banner";
import { isDesktopPcEdition } from "@/lib/web-edition";

const DISMISSED_BANNER_SESSION_KEY = "hutaotik-dismissed-event-banner-id";

export function ScheduledEventBanner() {
  const [banner, setBanner] = useState<ScheduledEventBannerData | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dismissedId, setDismissedId] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem(DISMISSED_BANNER_SESSION_KEY);
    } catch {
      return null;
    }
  });

  const loadBanner = useCallback(async () => {
    try {
      const active = await fetchActiveEventBanner();
      setBanner(active);
    } catch {
      /* ignore transient fetch errors */
    }
  }, []);

  useEffect(() => {
    void loadBanner();
    const pollId = window.setInterval(() => void loadBanner(), 60_000);
    const onFocus = () => void loadBanner();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(pollId);
      window.removeEventListener("focus", onFocus);
    };
  }, [loadBanner]);

  useEffect(() => {
    if (!banner) return;
    const tickId = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tickId);
  }, [banner]);

  if (!banner || !isEventBannerActiveNow(banner, nowMs) || dismissedId === banner.id) {
    return null;
  }

  const remainingMs = Math.max(0, Date.parse(banner.endsAt) - nowMs);
  if (remainingMs <= 0) return null;

  const toneStyles =
    banner.tone === "maintenance"
      ? {
          wrap: "border-amber-500/40 bg-amber-500/12 text-amber-100",
          badge: "bg-amber-500/20 text-amber-300 border-amber-500/35",
          Icon: AlertTriangle,
          iconClass: "text-amber-400",
        }
      : banner.tone === "release"
        ? {
            wrap: "border-emerald-500/40 bg-emerald-500/12 text-emerald-100",
            badge: "bg-emerald-500/20 text-emerald-300 border-emerald-500/35",
            Icon: Rocket,
            iconClass: "text-emerald-400",
          }
        : {
            wrap: "border-primary/45 bg-primary/14 text-foreground",
            badge: "bg-primary/20 text-primary border-primary/35",
            Icon: Sparkles,
            iconClass: "text-primary",
          };

  const ToneIcon = toneStyles.Icon;

  const handleDismiss = () => {
    setDismissedId(banner.id);
    try {
      window.sessionStorage.setItem(DISMISSED_BANNER_SESSION_KEY, banner.id);
    } catch {
      /* ignore */
    }
  };

  const pcMode = isDesktopPcEdition();

  return (
    <div
      data-testid="scheduled-event-banner"
      role="status"
      className={
        pcMode
          ? "mx-auto w-full max-w-2xl lg:max-w-6xl px-4 lg:px-6 pt-3"
          : "mx-auto w-full max-w-2xl px-4 pt-3"
      }
    >
      <div
        className={`flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 shadow-sm backdrop-blur-md ${toneStyles.wrap}`}
      >
        <ToneIcon className={`w-4 h-4 mt-0.5 shrink-0 ${toneStyles.iconClass}`} />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-extrabold leading-tight">{banner.title}</p>
            <span
              data-testid="scheduled-event-countdown"
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-mono font-bold tabular-nums ${toneStyles.badge}`}
            >
              <Clock className="w-2.5 h-2.5" />
              {formatCountdownLabel(remainingMs)}
            </span>
          </div>
          {banner.message && (
            <p className="text-[11px] opacity-90 leading-snug">{banner.message}</p>
          )}
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss countdown banner"
          className="p-1 rounded-lg opacity-70 hover:opacity-100 transition-opacity cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
