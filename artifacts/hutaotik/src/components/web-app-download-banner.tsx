import { useQuery } from "@tanstack/react-query";
import {
  useGetPublicSettings,
  getGetPublicSettingsQueryKey,
} from "@workspace/api-client-react";
import {
  ArrowLeft,
  Download,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { fetchLatestRelease, trackReleaseDownload } from "@/lib/app-updates";
import {
  isWebEdition,
  resolveWebAppDownloadTarget,
  type ResolvedAppDownloadTarget,
} from "@/lib/web-edition";

export function useResolvedWebAppDownload(): {
  target: ResolvedAppDownloadTarget;
  releaseId: number | null;
  webAdsEnabled: boolean;
  openAppDownload: () => void;
} {
  const webMode = isWebEdition();
  const { toast } = useToast();
  const { data: publicSettings } = useGetPublicSettings({
    query: {
      queryKey: getGetPublicSettingsQueryKey(),
      staleTime: 15_000,
      refetchOnWindowFocus: true,
      enabled: webMode,
    },
  });

  const { data: latestRelease } = useQuery({
    queryKey: ["web-edition-latest-apk-release"],
    queryFn: () => fetchLatestRelease().catch(() => null),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
    enabled: webMode,
  });

  const target = resolveWebAppDownloadTarget({
    customDownloadUrl: publicSettings?.webAppDownloadUrl ?? null,
    latestRelease: latestRelease ?? null,
  });

  const openAppDownload = () => {
    if (target.url) {
      if (target.source === "latest_release" && latestRelease?.id) {
        trackReleaseDownload(latestRelease.id);
      }
      const win = window.open(target.url, "_blank", "noopener,noreferrer");
      if (!win) {
        window.location.href = target.url;
      }
      return;
    }
    toast({
      title: "Android APK link not available yet",
      description:
        "No APK release link has been published yet. Check back soon or configure a download link in TaoAdmin.",
    });
  };

  return {
    target,
    releaseId: latestRelease?.id ?? null,
    webAdsEnabled: publicSettings?.webAdsEnabled !== false,
    openAppDownload,
  };
}

/**
 * Shown on HutaoTik Web Edition right below the hero utility bar.
 * Clearly informs web visitors that the full version (with TaoTools & native Android features) requires the Android app.
 */
export function WebAppDownloadBanner({ currentPath }: { currentPath: string }) {
  const { target, webAdsEnabled, openAppDownload } = useResolvedWebAppDownload();

  if (!isWebEdition()) return null;
  if (currentPath === "/admin" || currentPath === "/publish-preview") return null;

  return (
    <section
      data-testid="web-edition-full-app-banner"
      aria-label="Download HutaoTik Android app for full version"
      className="relative overflow-hidden rounded-2xl border border-primary/35 bg-gradient-to-r from-primary/14 via-card/95 to-card/90 p-3.5 sm:p-4 shadow-sm backdrop-blur-md"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/40 bg-primary/15 text-primary shadow-sm">
            <Smartphone className="h-5 w-5" />
          </span>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-extrabold tracking-tight text-foreground sm:text-sm">
                HutaoTik Web Edition
              </p>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-primary">
                {webAdsEnabled ? "Ad-Supported · Lite" : "Web Lite"}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Want the <strong className="font-semibold text-foreground">full version with TaoTools</strong>{" "}
              (video converter, reverser, cropper &amp; compressor)
              {webAdsEnabled ? (
                <>
                  {" "}and <strong className="font-semibold text-foreground">zero ads</strong>
                </>
              ) : (
                <> and native Android background downloads</>
              )}
              ? Download the HutaoTik Android app.
            </p>
          </div>
        </div>

        <Button
          type="button"
          onClick={openAppDownload}
          data-testid="web-edition-download-app-btn"
          className="h-11 shrink-0 gap-2 rounded-xl px-4 text-xs font-bold shadow-md shadow-primary/20 cursor-pointer"
        >
          <Download className="h-4 w-4 shrink-0" />
          <span>
            {target.versionName ? `Download App (v${target.versionName})` : "Download App (APK)"}
          </span>
        </Button>
      </div>
    </section>
  );
}

/**
 * Shown on Web Edition if a visitor opens #/taotools directly.
 */
export function WebTaoToolsExclusiveScreen() {
  const { target, openAppDownload } = useResolvedWebAppDownload();

  const goHome = () => {
    window.location.hash = "#/";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  };

  return (
    <section
      data-testid="web-taotools-exclusive-screen"
      className="rounded-3xl border border-primary/30 bg-card/90 p-6 sm:p-8 text-center shadow-xl backdrop-blur-md space-y-5"
    >
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/35 bg-primary/15 text-primary shadow-inner">
        <Wand2 className="h-7 w-7" />
      </div>

      <div className="space-y-2 max-w-md mx-auto">
        <p className="text-[11px] font-bold uppercase tracking-widest text-primary">
          Android App Exclusive
        </p>
        <h1 className="text-xl sm:text-2xl font-extrabold font-syne tracking-tight text-foreground">
          TaoTools is Only in the Full App
        </h1>
        <p className="text-xs sm:text-sm leading-relaxed text-muted-foreground">
          TaoTools (Media Converter, Video Reverser, Smart Cropper, Compressor &amp; Audio Metadata Editor)
          runs on-device in the full HutaoTik Android app — completely{" "}
          <strong className="font-semibold text-foreground">free of ads</strong> and with faster background downloads.
        </p>
      </div>

      <div className="mx-auto grid max-w-md grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
        <div className="flex items-center gap-2.5 rounded-xl border border-border/80 bg-background/60 p-3">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
          <span className="text-xs font-medium text-foreground">100% Ad-Free Downloads</span>
        </div>
        <div className="flex items-center gap-2.5 rounded-xl border border-border/80 bg-background/60 p-3">
          <Sparkles className="h-4 w-4 shrink-0 text-primary" />
          <span className="text-xs font-medium text-foreground">Full On-Device TaoTools Suite</span>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
        <Button
          type="button"
          onClick={openAppDownload}
          data-testid="web-taotools-download-apk-btn"
          className="h-11 w-full sm:w-auto gap-2 rounded-xl px-5 text-xs font-bold shadow-md shadow-primary/20 cursor-pointer"
        >
          <Download className="h-4 w-4" />
          <span>
            {target.versionName
              ? `Download HutaoTik v${target.versionName} (APK)`
              : "Download Full App (APK)"}
          </span>
        </Button>

        <Button
          type="button"
          variant="outline"
          onClick={goHome}
          className="h-11 w-full sm:w-auto gap-2 rounded-xl px-4 text-xs font-semibold cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Downloader</span>
        </Button>
      </div>
    </section>
  );
}
