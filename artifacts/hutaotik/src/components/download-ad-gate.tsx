import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  useGetPublicSettings,
  getGetPublicSettingsQueryKey,
} from "@workspace/api-client-react";
import {
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiUrl } from "@/lib/api-url";
import {
  isWebEdition,
  pickWebDownloadAdSlot,
  registerWebAdGateHandler,
  sanitizeWebUrl,
  type SelectedWebAd,
  type WebAdGateResult,
  type WebDownloadAdRequest,
} from "@/lib/web-edition";
import { useResolvedWebAppDownload } from "@/components/web-app-download-banner";

interface QueuedAdSession {
  request: WebDownloadAdRequest;
  selectedAd: SelectedWebAd;
  resolve: (result: WebAdGateResult) => void;
}

function formatBytesShort(bytes: number | undefined): string | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function resolveSponsorMediaSrc(url: string): string {
  if (url.startsWith("/api/uploads/")) {
    return apiUrl(url);
  }
  return url;
}

export function DownloadAdGateProvider({ children }: { children: ReactNode }) {
  const webMode = isWebEdition();
  const { data: publicSettings } = useGetPublicSettings({
    query: {
      queryKey: getGetPublicSettingsQueryKey(),
      staleTime: 15_000,
      refetchOnWindowFocus: true,
      enabled: webMode,
    },
  });
  const { target: appTarget, openAppDownload } = useResolvedWebAppDownload();

  const settingsRef = useRef(publicSettings);
  settingsRef.current = publicSettings;

  const rotationIndexRef = useRef(0);
  const queueRef = useRef<QueuedAdSession[]>([]);
  const [activeSession, setActiveSession] = useState<QueuedAdSession | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [phase, setPhase] = useState<"counting" | "ready">("counting");
  const [muted, setMuted] = useState(true);
  const [mediaLoadError, setMediaLoadError] = useState(false);
  const [executedSave, setExecutedSave] = useState(false);
  const autoCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAutoClose = useCallback(() => {
    if (autoCloseTimerRef.current) {
      clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
  }, []);

  const advanceQueue = useCallback(() => {
    clearAutoClose();
    const next = queueRef.current.shift() ?? null;
    if (next) {
      setActiveSession(next);
      setSecondsLeft(next.selectedAd.durationSeconds);
      setPhase("counting");
      setMuted(true);
      setMediaLoadError(false);
      setExecutedSave(false);
    } else {
      setActiveSession(null);
      setSecondsLeft(0);
      setPhase("counting");
      setMediaLoadError(false);
      setExecutedSave(false);
    }
  }, [clearAutoClose]);

  const activeSessionRef = useRef<QueuedAdSession | null>(null);
  activeSessionRef.current = activeSession;

  useEffect(() => {
    if (!webMode) return;
    const unregister = registerWebAdGateHandler((request) => {
      const s = settingsRef.current;
      if (s?.webAdsEnabled === false) {
        return Promise.resolve("approved");
      }
      return new Promise<WebAdGateResult>((resolve) => {
        const selectedAd = pickWebDownloadAdSlot(
          {
            minSeconds: s?.webAdMinSeconds ?? 10,
            maxSeconds: s?.webAdMaxSeconds ?? 30,
            adNetworkUrl: s?.webAdNetworkUrl ?? null,
            adMode: s?.webAdMode ?? "both",
            sponsorAds: s?.webSponsorAds ?? [],
          },
          rotationIndexRef.current++,
        );
        const session: QueuedAdSession = { request, selectedAd, resolve };
        if (!activeSessionRef.current) {
          setActiveSession(session);
          setSecondsLeft(selectedAd.durationSeconds);
          setPhase("counting");
          setMuted(true);
          setMediaLoadError(false);
          setExecutedSave(false);
        } else {
          queueRef.current.push(session);
        }
      });
    });
    return () => {
      unregister();
      clearAutoClose();
    };
  }, [webMode, clearAutoClose]);

  // Countdown tick
  useEffect(() => {
    if (!activeSession || phase !== "counting") return;
    if (secondsLeft <= 0) {
      setPhase("ready");
      return;
    }
    const timer = window.setTimeout(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [activeSession, phase, secondsLeft]);

  const finishSession = useCallback(
    (result: WebAdGateResult) => {
      const current = activeSessionRef.current;
      if (!current) return;
      clearAutoClose();
      current.resolve(result);
      advanceQueue();
    },
    [advanceQueue, clearAutoClose],
  );

  // Trigger automatic file save as soon as countdown reaches 0
  useEffect(() => {
    if (!activeSession || phase !== "ready" || executedSave) return;
    setExecutedSave(true);
    let cancelled = false;

    const runSave = async () => {
      if (activeSession.request.onExecuteSave) {
        try {
          await activeSession.request.onExecuteSave();
        } catch {
          /* user can tap Save Now below */
        }
      }
      if (!cancelled) {
        autoCloseTimerRef.current = setTimeout(() => {
          finishSession(activeSession.request.onExecuteSave ? "executed" : "approved");
        }, 6000);
      }
    };
    void runSave();

    return () => {
      cancelled = true;
    };
  }, [activeSession, phase, executedSave, finishSession]);

  const handleManualSaveNow = async () => {
    if (!activeSession) return;
    clearAutoClose();
    if (activeSession.request.onExecuteSave) {
      try {
        await activeSession.request.onExecuteSave();
      } catch {
        /* ignore */
      }
      finishSession("executed");
    } else {
      finishSession("approved");
    }
  };

  const handleCancelDownload = () => {
    finishSession("cancelled");
  };

  const totalSeconds = activeSession?.selectedAd.durationSeconds ?? 15;
  const elapsedSeconds = Math.max(0, totalSeconds - secondsLeft);
  const progressPercent = totalSeconds > 0 ? Math.min(100, Math.round((elapsedSeconds / totalSeconds) * 100)) : 100;
  const fileSizeLabel = formatBytesShort(activeSession?.request.fileSizeBytes);

  const effectiveAd: SelectedWebAd | null = useMemo(() => {
    if (!activeSession) return null;
    if (mediaLoadError && activeSession.selectedAd.kind === "sponsor") {
      return {
        kind: "app_promo",
        durationSeconds: activeSession.selectedAd.durationSeconds,
      };
    }
    return activeSession.selectedAd;
  }, [activeSession, mediaLoadError]);

  const sponsorClickUrl =
    effectiveAd?.kind === "sponsor" ? sanitizeWebUrl(effectiveAd.ad.clickUrl) : null;

  return (
    <>
      {children}

      <Dialog
        open={activeSession !== null}
        onOpenChange={(open) => {
          // Block accidental backdrop/escape dismissal while the ad timer is counting down
          if (!open && phase === "ready") {
            finishSession(activeSession?.request.onExecuteSave ? "executed" : "approved");
          }
        }}
      >
        <DialogContent
          data-testid="web-download-ad-gate-modal"
          className="max-w-lg overflow-hidden rounded-3xl border border-primary/35 bg-card p-0 shadow-2xl [&>button]:hidden"
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            if (phase === "counting") e.preventDefault();
          }}
        >
          {/* Top progress bar */}
          <div className="h-1.5 w-full bg-secondary/70 overflow-hidden">
            <div
              data-testid="web-ad-progress-bar"
              className="h-full bg-gradient-to-r from-primary via-primary/90 to-emerald-400 transition-[width] duration-700 ease-linear"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {/* Header row with countdown badge */}
            <DialogHeader className="space-y-1.5 text-left">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-primary">
                      {effectiveAd?.kind === "sponsor"
                        ? "Sponsored"
                        : effectiveAd?.kind === "network"
                          ? "Advertisement"
                          : "HutaoTik App Promo"}
                    </span>
                  </div>
                  <DialogTitle className="mt-0.5 truncate text-sm sm:text-base font-extrabold text-foreground">
                    {phase === "counting"
                      ? `Your download starts in ${secondsLeft}s`
                      : "Download Ready!"}
                  </DialogTitle>
                </div>

                {phase === "counting" ? (
                  <div
                    data-testid="web-ad-countdown"
                    className="flex h-11 min-w-[3.25rem] shrink-0 items-center justify-center gap-1 rounded-2xl border border-primary/40 bg-primary/15 px-3 font-mono text-sm font-extrabold text-primary tabular-nums"
                  >
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    <span>{secondsLeft}s</span>
                  </div>
                ) : (
                  <div className="flex h-11 shrink-0 items-center gap-1.5 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 px-3 text-xs font-bold text-emerald-400">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Ready</span>
                  </div>
                )}
              </div>

              <DialogDescription className="truncate text-xs text-muted-foreground">
                File: <span className="font-medium text-foreground/90">{activeSession?.request.filename}</span>
                {fileSizeLabel ? ` · ${fileSizeLabel}` : ""}
              </DialogDescription>
            </DialogHeader>

            {/* Ad Creative Stage */}
            {effectiveAd?.kind === "sponsor" && (
              <div
                data-testid="web-ad-stage-sponsor"
                className="overflow-hidden rounded-2xl border border-border/80 bg-black/50"
              >
                <div className="relative aspect-video w-full bg-black flex items-center justify-center overflow-hidden">
                  {effectiveAd.ad.mediaType === "video" ? (
                    <>
                      <video
                        key={effectiveAd.ad.id}
                        src={resolveSponsorMediaSrc(effectiveAd.ad.mediaUrl)}
                        autoPlay
                        loop
                        muted={muted}
                        playsInline
                        onError={() => setMediaLoadError(true)}
                        className="h-full w-full object-contain"
                      />
                      <button
                        type="button"
                        onClick={() => setMuted((prev) => !prev)}
                        aria-label={muted ? "Unmute sponsor video" : "Mute sponsor video"}
                        className="absolute bottom-2.5 right-2.5 flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-black/70 text-white backdrop-blur-md hover:bg-black/85 cursor-pointer"
                      >
                        {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                      </button>
                    </>
                  ) : (
                    <img
                      src={resolveSponsorMediaSrc(effectiveAd.ad.mediaUrl)}
                      alt={effectiveAd.ad.title}
                      onError={() => setMediaLoadError(true)}
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-card/95 p-3.5">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-bold text-foreground truncate">{effectiveAd.ad.title}</p>
                    {effectiveAd.ad.subtitle && (
                      <p className="text-xs text-muted-foreground line-clamp-2">
                        {effectiveAd.ad.subtitle}
                      </p>
                    )}
                  </div>
                  {sponsorClickUrl && (
                    <a
                      href={sponsorClickUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-sm hover:opacity-95"
                    >
                      <span>{effectiveAd.ad.ctaLabel || "Visit"}</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </div>
            )}

            {effectiveAd?.kind === "network" && (
              <div
                data-testid="web-ad-stage-network"
                className="overflow-hidden rounded-2xl border border-border/80 bg-background/80"
              >
                <iframe
                  title="Sponsored advertisement"
                  src={effectiveAd.embedUrl}
                  sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
                  referrerPolicy="no-referrer"
                  loading="eager"
                  className="h-[240px] sm:h-[260px] w-full border-0 bg-black/40"
                />
              </div>
            )}

            {effectiveAd?.kind === "app_promo" && (
              <div
                data-testid="web-ad-stage-app-promo"
                className="relative overflow-hidden rounded-2xl border border-primary/35 bg-gradient-to-br from-primary/20 via-card to-background p-4 sm:p-5 space-y-4"
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-primary/40 bg-primary/20 text-primary shadow-sm">
                    <Smartphone className="h-5 w-5" />
                  </span>
                  <div className="space-y-1">
                    <h3 className="text-sm sm:text-base font-extrabold font-syne text-foreground">
                      Skip Every Ad with the Full HutaoTik App
                    </h3>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Get instant ad-free downloads on Android plus the complete{" "}
                      <strong className="font-semibold text-foreground">TaoTools</strong> studio.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/60 px-3 py-2 text-xs text-foreground">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span>Zero wait &amp; zero ads</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/60 px-3 py-2 text-xs text-foreground">
                    <Wand2 className="h-4 w-4 shrink-0 text-primary" />
                    <span>Unlock TaoTools Suite</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/60 px-3 py-2 text-xs text-foreground sm:col-span-2">
                    <Sparkles className="h-4 w-4 shrink-0 text-amber-400" />
                    <span>Native background downloads &amp; direct folder saving</span>
                  </div>
                </div>

                <Button
                  type="button"
                  onClick={openAppDownload}
                  className="h-11 w-full gap-2 rounded-xl text-xs font-bold shadow-md shadow-primary/20 cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  <span>
                    {appTarget.versionName
                      ? `Download HutaoTik App v${appTarget.versionName} (No Ads)`
                      : "Download HutaoTik App (No Ads)"}
                  </span>
                </Button>
              </div>
            )}

            {/* Footer actions */}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 pt-1 border-t border-border/60">
              {phase === "counting" ? (
                <>
                  <button
                    type="button"
                    onClick={handleCancelDownload}
                    data-testid="web-ad-cancel-btn"
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-muted-foreground hover:bg-secondary/70 hover:text-foreground transition-colors cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Cancel download</span>
                  </button>

                  {effectiveAd?.kind !== "app_promo" && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={openAppDownload}
                      className="h-10 gap-1.5 rounded-xl border-primary/40 text-xs font-bold text-primary hover:bg-primary/10 cursor-pointer"
                    >
                      <Smartphone className="h-3.5 w-3.5" />
                      <span>Get Ad-Free App</span>
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      finishSession(activeSession?.request.onExecuteSave ? "executed" : "approved")
                    }
                    className="h-10 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Done
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void handleManualSaveNow()}
                    data-testid="web-ad-save-now-btn"
                    className="h-11 flex-1 sm:flex-initial gap-2 rounded-xl px-4 text-xs font-bold cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                    <span>Save Now (if it didn&apos;t start)</span>
                  </Button>
                </>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
