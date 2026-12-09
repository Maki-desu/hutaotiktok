import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
} from "lucide-react";
import { SiDiscord } from "react-icons/si";
import {
  canRequestNewUpdate,
  clearUpdateNotifications,
  compareVersionNames,
  fetchLatestRelease,
  fetchReleaseHistory,
  getInstalledAppVersion,
  getNativeInstalledAppInfo,
  getReleaseExpirationStatus,
  isDirectApkInstallUrl,
  isReleaseInstalledOnDevice,
  openReleaseDownloadInBrowser,
  recordPendingUpdateInstall,
  registerAppUpdateProgressListener,
  requestNewUpdate,
  resetNativeInstalledAppInfoCache,
  startAppUpdateInstall,
  toDownloadProgressState,
  type AppUpdateProgressEvent,
  type AvailableRelease,
} from "@/lib/app-updates";
import { DownloadProgressCard } from "@/components/download-progress-card";
import { CompanionMascot } from "@/components/companion-mascot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const DISCORD_INVITE_URL = "https://discord.gg/wu6ndP3Qgf";

function formatReleaseDate(raw: string): string {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(parsed);
}

export interface UpdatesInitialState {
  latest?: AvailableRelease | null;
  history?: AvailableRelease[];
  checking?: boolean;
  checkError?: string | null;
  installError?: string | null;
  downloadFailed?: boolean;
  nowMs?: number;
}

export default function Updates({ initialState }: { initialState?: UpdatesInitialState } = {}) {
  const installed = getInstalledAppVersion();
  const [latest, setLatest] = useState<AvailableRelease | null>(initialState?.latest ?? null);
  const [history, setHistory] = useState<AvailableRelease[]>(initialState?.history ?? []);
  const [checking, setChecking] = useState<boolean>(initialState?.checking ?? true);
  const [checkError, setCheckError] = useState<string | null>(initialState?.checkError ?? null);
  const [downloading, setDownloading] = useState(false);
  const [downloadingReleaseName, setDownloadingReleaseName] = useState<string>("");
  const [installError, setInstallError] = useState<string | null>(initialState?.installError ?? null);
  const [downloadFailed, setDownloadFailed] = useState<boolean>(initialState?.downloadFailed ?? false);
  const [progressEvent, setProgressEvent] = useState<AppUpdateProgressEvent | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => initialState?.nowMs ?? Date.now());
  const [requestingUpdate, setRequestingUpdate] = useState(false);
  const [requestSent, setRequestSent] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  const runCheck = useCallback(async () => {
    setChecking(true);
    setCheckError(null);
    setDownloadFailed(false);
    setRequestSent(false);
    setRequestError(null);
    try {
      resetNativeInstalledAppInfoCache();
      const [latestRelease, releaseHistory] = await Promise.all([
        fetchLatestRelease(),
        fetchReleaseHistory().catch(() => []),
      ]);
      setLatest(latestRelease);
      setHistory(releaseHistory);
      setNowMs(Date.now());
      if (!latestRelease || isReleaseInstalledOnDevice(latestRelease)) {
        clearUpdateNotifications();
      }
    } catch (cause) {
      setCheckError(
        cause instanceof Error ? cause.message : "Could not reach the update server right now.",
      );
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (initialState === undefined) {
      void runCheck();
    }
  }, [initialState, runCheck]);

  useEffect(() => {
    if (initialState !== undefined) return;
    const onRouteActive = () => {
      if (!downloading && !checking) {
        void runCheck();
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && !downloading && !checking) {
        void runCheck();
      }
    };
    window.addEventListener("hutaotik:updates-route-active", onRouteActive);
    window.addEventListener("focus", onRouteActive);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("hutaotik:updates-route-active", onRouteActive);
      window.removeEventListener("focus", onRouteActive);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [initialState, downloading, checking, runCheck]);

  useEffect(() => {
    return registerAppUpdateProgressListener((event) => {
      setProgressEvent(event);
      if (event.status === "failed") {
        setDownloading(false);
        setDownloadFailed(true);
        setInstallError(
          event.message || "Update download failed. Try again or open the link in your browser.",
        );
      } else if (event.status === "permission_required") {
        setDownloading(false);
        setInstallError(
          "Allow HutaoTik to install unknown apps in Android settings, then tap Update again.",
        );
      } else if (event.status === "installing" || event.status === "completed") {
        setDownloading(false);
      }
    });
  }, []);

  const hasUpdate = latest !== null && !isReleaseInstalledOnDevice(latest);
  const isDirectApk = latest ? isDirectApkInstallUrl(latest.downloadUrl) : false;
  const isDownloadUnavailable =
    latest !== null && (latest.downloadAvailable === false || !latest.downloadUrl?.trim());
  const showRequestNewUpdate =
    latest !== null &&
    canRequestNewUpdate({
      hasUpdate,
      downloadAvailable: !isDownloadUnavailable,
      downloadFailed,
    });
  const showOneDayNotice = latest?.showOneDayNotice === true;
  const expiration =
    latest && showOneDayNotice ? getReleaseExpirationStatus(latest.createdAt, nowMs) : null;

  useEffect(() => {
    if (!hasUpdate || !latest || !showOneDayNotice) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [hasUpdate, latest, showOneDayNotice]);

  const handleInstallRelease = (target: AvailableRelease) => {
    setInstallError(null);
    try {
      const outcome = startAppUpdateInstall(target);
      if (outcome === "started") {
        setDownloadFailed(false);
        setDownloading(true);
        setDownloadingReleaseName(target.versionName);
        setProgressEvent({ status: "downloading", percent: 2, message: "Starting APK download…" });
        return;
      }
      if (outcome === "permission_required") {
        setInstallError("Allow HutaoTik to install unknown apps in Android settings, then tap Download again.");
        return;
      }
      if (outcome === "failed") {
        setDownloadFailed(true);
        setInstallError("Could not start the APK download. Try opening the link in your browser.");
      }
    } catch (cause) {
      setDownloadFailed(true);
      setInstallError(
        cause instanceof Error
          ? cause.message
          : "Could not start the APK download. Try opening the link in your browser.",
      );
    }
  };

  const handleInstallLatest = () => {
    if (!latest || showRequestNewUpdate) return;
    handleInstallRelease(latest);
  };

  const handleRequestNewUpdate = async () => {
    if (!latest || !showRequestNewUpdate || requestingUpdate) return;
    setRequestingUpdate(true);
    setRequestError(null);
    const reason = downloadFailed
      ? "download_failed"
      : isDownloadUnavailable
        ? "download_unavailable"
        : expiration?.isExpired
          ? "expired"
          : "manual";
    const result = await requestNewUpdate({
      release: latest,
      reason,
      errorMessage: installError,
    });
    setRequestingUpdate(false);
    if (result.ok) {
      setRequestSent(true);
    } else {
      setRequestError(result.error || "Could not submit update request.");
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {/* App Version & Live Update Checker Card */}
      <section className="relative mt-6 animate-card-bounce-in rounded-2xl border border-border bg-card p-5 shadow-sm space-y-4">
        <CompanionMascot pose="bell" variant="card-top" slot="updates" />
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary border border-primary/25">
              {hasUpdate ? (
                <ArrowUpCircle className="h-6 w-6" />
              ) : (
                <Sparkles className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <h1 className="font-syne text-xl font-bold leading-tight">App Updates</h1>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Installed: <span className="font-mono font-semibold text-foreground">v{installed.versionName}</span>
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={checking || downloading}
            onClick={() => void runCheck()}
            className="h-9 shrink-0 gap-1.5 rounded-xl text-xs font-semibold"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
            Check
          </Button>
        </div>

        {checking ? (
          <div className="flex items-center gap-2 rounded-xl border border-border bg-background/60 p-3 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            Checking the HutaoTik release database…
          </div>
        ) : checkError ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{checkError}</span>
          </div>
        ) : hasUpdate && latest ? (
          <div className="space-y-3 rounded-xl border border-primary/35 bg-primary/8 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-syne text-base font-bold text-foreground">
                  HutaoTik v{latest.versionName} Available!
                </span>
                {latest.isMandatory && (
                  <Badge variant="destructive" className="text-[10px]">
                    Required
                  </Badge>
                )}
              </div>
              {latest.createdAt && (
                <span className="text-[11px] text-muted-foreground">
                  {formatReleaseDate(latest.createdAt)}
                </span>
              )}
            </div>

            {latest.title && (
              <p className="text-xs font-semibold text-primary">{latest.title}</p>
            )}
            <p className="whitespace-pre-wrap text-xs leading-relaxed text-foreground/90">
              {latest.changelog}
            </p>

            {expiration && (
              <div
                data-testid="update-expiration-notice"
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
                  expiration.isExpired
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                    : "border-cyan-400/35 bg-cyan-500/10 text-cyan-200"
                }`}
              >
                <Clock className="h-3.5 w-3.5 shrink-0" />
                <span>{expiration.noticeText}</span>
              </div>
            )}

            {downloading && progressEvent && (
              <DownloadProgressCard
                title={`Downloading HutaoTik v${latest.versionName}…`}
                progress={toDownloadProgressState(progressEvent)}
                className=""
              />
            )}

            {installError && (
              <div className="space-y-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                <p>{installError}</p>
                {Boolean(latest.downloadUrl?.trim()) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      recordPendingUpdateInstall(latest);
                      openReleaseDownloadInBrowser(latest.downloadUrl);
                    }}
                    className="h-8 w-full gap-1.5 text-xs"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open link in browser
                  </Button>
                )}
              </div>
            )}

            <Button
              type="button"
              data-testid="download-update-btn"
              disabled={downloading || showRequestNewUpdate}
              onClick={handleInstallLatest}
              className="w-full max-w-full overflow-hidden h-11 gap-2 rounded-xl font-bold"
            >
              {downloading ? (
                <>
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  <span className="min-w-0 truncate">Downloading… {progressEvent?.percent ?? 0}%</span>
                </>
              ) : isDirectApk ? (
                <>
                  <Download className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 truncate">Download & Install v{latest.versionName}</span>
                </>
              ) : (
                <>
                  <ExternalLink className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 truncate">Open v{latest.versionName} Update Link</span>
                </>
              )}
            </Button>

            {showRequestNewUpdate && (
              <div className="space-y-2">
                <Button
                  type="button"
                  data-testid="request-new-update-btn"
                  variant="secondary"
                  disabled={requestingUpdate || requestSent}
                  onClick={() => void handleRequestNewUpdate()}
                  className="w-full h-11 gap-2 rounded-xl font-bold"
                >
                  {requestingUpdate ? (
                    <>
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                      <span>Sending request…</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4 shrink-0" />
                      <span>click to request a newupdate</span>
                    </>
                  )}
                </Button>
                {requestSent && (
                  <p data-testid="request-new-update-sent" className="text-xs font-medium text-emerald-400">
                    Update request sent to Hutaotik Admin.
                  </p>
                )}
                {requestError && (
                  <p role="alert" className="text-xs text-destructive">
                    {requestError}
                  </p>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-emerald-400">You&apos;re up to date!</p>
                <p className="text-[11px] text-muted-foreground">
                  HutaoTik v{installed.versionName} is the newest available version.
                </p>
              </div>
            </div>
            {downloading && progressEvent && (
              <DownloadProgressCard
                title={`Downloading HutaoTik v${downloadingReleaseName || installed.versionName}…`}
                progress={toDownloadProgressState(progressEvent)}
                className=""
              />
            )}
            {installError && (
              <p role="alert" className="text-xs text-destructive">
                {installError}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Release History Feed */}
      {history.length > 0 && (
        <section className="animate-card-bounce-in rounded-2xl border border-border bg-card p-5 shadow-sm space-y-3" style={{ animationDelay: "60ms" }}>
          <h2 className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
            Release Changelog History
          </h2>
          <div className="space-y-3">
            {history.map((item) => {
              const itemDirect = isDirectApkInstallUrl(item.downloadUrl);
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-border bg-background/60 p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-foreground">
                        v{item.versionName}
                      </span>
                      {(item.versionCode === installed.versionCode ||
                        compareVersionNames(item.versionName, installed.versionName) === 0 ||
                        (item.sha256 !== null &&
                          item.sha256.toLowerCase() === getNativeInstalledAppInfo()?.apkSha256)) && (
                        <Badge className="bg-primary/15 text-primary border-primary/30 text-[10px]">
                          Installed
                        </Badge>
                      )}
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      {formatReleaseDate(item.createdAt)}
                    </span>
                  </div>
                  {item.title && (
                    <p className="text-xs font-semibold text-primary">{item.title}</p>
                  )}
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                    {item.changelog}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={downloading}
                      onClick={() => handleInstallRelease(item)}
                      className="h-8 gap-1.5 rounded-lg border-primary/40 text-xs font-semibold text-primary hover:bg-primary/10"
                    >
                      {itemDirect ? (
                        <>
                          <Download className="h-3.5 w-3.5" />
                          Download v{item.versionName} APK
                        </>
                      ) : (
                        <>
                          <ExternalLink className="h-3.5 w-3.5" />
                          Open v{item.versionName} Link
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Discord Community Card */}
      <section className="animate-card-bounce-in rounded-2xl border border-indigo-400/30 bg-card p-6 text-center shadow-lg shadow-indigo-950/10 sm:p-8" style={{ animationDelay: "120ms" }}>
        <div className="animate-float-gentle mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400">
          <SiDiscord className="h-7 w-7" />
        </div>
        <h2 className="text-2xl font-syne font-bold">Hutao Updates Discord</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
          Join the Discord server for Hutaotik updates, announcements, and community news.
        </p>
        <Button
          asChild
          className="mt-6 h-11 rounded-xl bg-indigo-600 px-6 font-bold text-white hover:bg-indigo-500"
        >
          <a href={DISCORD_INVITE_URL} target="_blank" rel="noopener noreferrer">
            <SiDiscord className="h-4 w-4" />
            Join the Discord Server
          </a>
        </Button>
        <p className="mt-4 break-all text-xs text-muted-foreground">{DISCORD_INVITE_URL}</p>
      </section>
    </div>
  );
}
