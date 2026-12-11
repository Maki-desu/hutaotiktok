import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Film,
  FolderCheck,
  Image as ImageIcon,
  Loader2,
  LockKeyhole,
  Play,
  RefreshCw,
} from "lucide-react";
import { MediaPreviewModal } from "@/components/custom-media-preview";
import { SiInstagram, SiPinterest, SiReddit, SiThreads } from "react-icons/si";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiUrl } from "@/lib/api-url";
import { saveBlobToDevice, WebAdGateCancelledError } from "@/lib/download-folder";
import {
  fetchBlobWithProgress,
  type DownloadProgressState,
} from "@/lib/download-progress";
import { DownloadProgressCard } from "@/components/download-progress-card";
import { saveLocalHistoryRecord } from "@/lib/local-history";
import { createTimedCache } from "@/lib/fetch-cache";
import { convertVideoBlobToGifNative, hasNativeGifConverter } from "@/lib/native-media";
import { notifyWebFetchComplete } from "@/lib/notifications";
import {
  downloadSocialVideoOnDevice,
  fetchSocialVideoInfoOnDevice,
  isNativeSocialVideoAvailable,
  type SocialVideoPlatform,
} from "@/lib/social-native";
import { useToast } from "@/hooks/use-toast";
import { isWebEdition } from "@/lib/web-edition";
import { DownloadOptionsBar } from "@/components/download-options-bar";
import { resolveDownloadFilename } from "@/lib/downloader-enhancements";
import { emitMascotReaction } from "@/lib/companion-quotes";

export type SocialSectionPlatform = SocialVideoPlatform | "reddit" | "threads";

export function canDownloadAsGif(
  platform: SocialSectionPlatform,
  mediaType?: "video" | "image",
): boolean {
  return platform === "pinterest" && mediaType !== "image";
}

function isNativeBridgePlatform(platform: SocialSectionPlatform): platform is SocialVideoPlatform {
  return platform === "instagram" || platform === "pinterest";
}

function getProviderMeta(platform: SocialSectionPlatform) {
  switch (platform) {
    case "instagram":
      return {
        name: "Instagram",
        Icon: SiInstagram,
        iconClass: "text-pink-600",
        mutedIconClass: "text-pink-600/40",
      };
    case "pinterest":
      return {
        name: "Pinterest",
        Icon: SiPinterest,
        iconClass: "text-red-600",
        mutedIconClass: "text-red-600/40",
      };
    case "reddit":
      return {
        name: "Reddit",
        Icon: SiReddit,
        iconClass: "text-orange-500",
        mutedIconClass: "text-orange-500/40",
      };
    case "threads":
      return {
        name: "Threads",
        Icon: SiThreads,
        iconClass: "text-foreground",
        mutedIconClass: "text-foreground/40",
      };
  }
}

interface SocialVideoInfo {
  id: string;
  title: string;
  thumbnail: string | null;
  channelName: string;
  duration: number;
  height: number | null;
  mediaType?: "video" | "image";
  directUrl?: string | null;
  canonicalUrl?: string | null;
  nativeDownload?: boolean;
}

interface Props {
  platform: SocialSectionPlatform;
  url: string;
  folderName?: string | null;
  onOpenFolderPicker?: () => void;
}

function isSocialVideoInfo(value: unknown): value is SocialVideoInfo {
  if (typeof value !== "object" || value === null) return false;
  const info = value as Record<string, unknown>;
  return (
    typeof info.id === "string" &&
    typeof info.title === "string" &&
    typeof info.channelName === "string" &&
    (info.thumbnail === null || typeof info.thumbnail === "string") &&
    typeof info.duration === "number" &&
    (info.height === null || (typeof info.height === "number" && Number.isFinite(info.height)))
  );
}

async function readApiInfo(response: Response, providerName: string): Promise<SocialVideoInfo> {
  const body = await response.text();
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error(response.ok
      ? `The ${providerName} service returned an invalid response.`
      : `${providerName} request failed (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const message = typeof data === "object" && data !== null && "error" in data &&
      typeof data.error === "string"
      ? data.error
      : `${providerName} request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }
  if (!isSocialVideoInfo(data)) {
    throw new Error(`The ${providerName} service returned invalid media information.`);
  }
  return {
    ...data,
    mediaType: data.mediaType === "image" ? "image" : "video",
  };
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

const socialInfoCache = createTimedCache<SocialVideoInfo>(300_000, 60);

export function seedSocialInfoCache(
  platform: SocialSectionPlatform,
  url: string,
  data: unknown,
): void {
  if (!isSocialVideoInfo(data)) return;
  socialInfoCache.set(`${platform}:${url}`, {
    ...data,
    mediaType: data.mediaType === "image" ? "image" : "video",
  });
}

export function SocialVideoSection({ platform, url, folderName, onOpenFolderPicker }: Props) {
  const { name: providerName, Icon: ProviderIcon, iconClass, mutedIconClass } = getProviderMeta(platform);
  const [info, setInfo] = useState<SocialVideoInfo | null>(
    () => socialInfoCache.get(`${platform}:${url}`) ?? null,
  );
  const [loading, setLoading] = useState(false);
  const [fetchStatus, setFetchStatus] = useState<string>("Finding the highest available quality…");
  const [downloadingMode, setDownloadingMode] = useState<"media" | "gif" | null>(null);
  const downloading = downloadingMode !== null;
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgressState>({ percent: 0 });
  const [error, setError] = useState<string | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [retryState, setRetryState] = useState<{ key: string; count: number }>({
    key: `${platform}:${url}`,
    count: 0,
  });
  const [downloadSuccessInfo, setDownloadSuccessInfo] = useState<{
    filename: string;
    folder: string;
    kind: "media" | "gif";
    blobUrl?: string | null;
  } | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    const objectUrl = downloadSuccessInfo?.blobUrl;
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [downloadSuccessInfo?.blobUrl]);

  const currentCacheKey = `${platform}:${url}`;
  const retryCount = retryState.key === currentCacheKey ? retryState.count : 0;

  useEffect(() => {
    const cacheKey = `${platform}:${url}`;
    if (retryCount === 0) {
      const cached = socialInfoCache.get(cacheKey);
      if (cached) {
        setInfo(cached);
        setError(null);
        setLoading(false);
        setThumbFailed(false);
        setDownloadSuccessInfo(null);
        return;
      }
    }

    const controller = new AbortController();
    setLoading(true);
    setFetchStatus(`Fetching ${providerName} in background…`);
    setInfo(null);
    setError(null);
    setThumbFailed(false);
    setDownloadSuccessInfo(null);

    const loadInfo = async (): Promise<SocialVideoInfo> => {
      let nativeError: unknown = null;
      if (isNativeBridgePlatform(platform) && isNativeSocialVideoAvailable()) {
        try {
          return await fetchSocialVideoInfoOnDevice(platform, url, (progress) => {
            if (progress.status) setFetchStatus(progress.status);
          });
        } catch (err) {
          nativeError = err;
        }
      }

      if (controller.signal.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      try {
        const response = await fetch(
          apiUrl(`/api/${platform}/info?url=${encodeURIComponent(url)}`),
          { signal: controller.signal },
        );
        return await readApiInfo(response, providerName);
      } catch (apiError) {
        if (controller.signal.aborted) throw apiError;
        if (nativeError instanceof Error && nativeError.message) {
          throw nativeError;
        }
        throw apiError;
      }
    };

    void loadInfo()
      .then((data) => {
        if (!controller.signal.aborted) {
          socialInfoCache.set(cacheKey, data);
          notifyWebFetchComplete(providerName, data.title);
          setInfo(data);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : `Could not fetch ${providerName} media information.`,
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [platform, providerName, url, retryCount]);

  const fetchSourceMp4BlobForGif = async (safeTitle: string, endPercent: number): Promise<Blob> => {
    if (info?.directUrl && /\.mp4(?:$|\?)/i.test(info.directUrl)) {
      try {
        const directRes = await fetch(info.directUrl, { signal: AbortSignal.timeout(120_000) });
        if (directRes.ok) {
          const directBlob = await fetchBlobWithProgress(directRes, setDownloadProgress, {
            startPercent: 2,
            endPercent,
            status: "Downloading Pinterest MP4 for GIF conversion…",
          });
          if (
            directBlob.size > 0 &&
            !directBlob.type.includes("text/html") &&
            !directBlob.type.includes("application/json")
          ) {
            return directBlob;
          }
        }
      } catch {
        // Fall back to backend MP4 route when direct CDN URL is blocked by CORS or unavailable
      }
    }

    const response = await fetch(
      apiUrl(`/api/pinterest/download?${new URLSearchParams({ url, title: safeTitle }).toString()}`),
      { signal: AbortSignal.timeout(600_000) },
    );
    if (!response.ok) {
      const body = await response.text();
      let message = `Pinterest MP4 download failed (HTTP ${response.status}).`;
      try {
        const data: unknown = JSON.parse(body);
        if (
          typeof data === "object" &&
          data !== null &&
          "error" in data &&
          typeof data.error === "string"
        ) {
          message = data.error;
        }
      } catch {
        /* ignore */
      }
      throw new Error(message);
    }

    const blob = await fetchBlobWithProgress(response, setDownloadProgress, {
      startPercent: 2,
      endPercent,
      status: "Downloading Pinterest MP4 for GIF conversion…",
    });
    if (blob.size === 0) throw new Error("The Pinterest service returned an empty MP4 file.");
    if (blob.type.includes("text/html") || blob.type.includes("application/json")) {
      throw new Error("The Pinterest service returned an error instead of an MP4 video.");
    }
    return blob;
  };

  const downloadViaApi = async (safeTitle: string, isImage: boolean, targetFolder: string) => {
    const response = await fetch(
      apiUrl(`/api/${platform}/download?${new URLSearchParams({ url, title: safeTitle }).toString()}`),
      { signal: AbortSignal.timeout(600_000) },
    );
    if (!response.ok) {
      const body = await response.text();
      let message = `${providerName} download failed (HTTP ${response.status}).`;
      try {
        const data: unknown = JSON.parse(body);
        if (
          typeof data === "object" &&
          data !== null &&
          "error" in data &&
          typeof data.error === "string"
        ) {
          message = data.error;
        }
      } catch {
        if (response.status >= 500) {
          message = `${providerName} downloads are temporarily unavailable. Please try again later.`;
        }
      }
      throw new Error(message);
    }

    const blob = await fetchBlobWithProgress(response, setDownloadProgress, {
      startPercent: 2,
      endPercent: 88,
      status: `Downloading ${providerName} ${isImage ? "image" : "video"}…`,
    });
    if (blob.size === 0) throw new Error(`The ${providerName} service returned an empty file.`);
    if (blob.type.includes("text/html") || blob.type.includes("application/json")) {
      throw new Error(`The ${providerName} service returned an error instead of media.`);
    }

    let ext = isImage ? "jpg" : "mp4";
    if (blob.type.includes("image/png")) ext = "png";
    else if (blob.type.includes("image/webp")) ext = "webp";
    else if (blob.type.includes("image/gif")) ext = "gif";
    else if (blob.type.includes("image/jpeg")) ext = "jpg";

    const defaultFilename = `${safeTitle}.${ext}`;
    const filename = resolveDownloadFilename(
      defaultFilename,
      {
        title: info?.title || safeTitle,
        creator: info?.channelName,
        platform,
        quality: isImage ? "Original" : info?.height ? `${info.height}p` : "HD",
        id: info?.id,
      },
      ext,
    );
    await saveBlobToDevice(blob, filename, targetFolder, setDownloadProgress, {
      startPercent: 88,
      endPercent: 100,
    });
    return {
      filename,
      blobUrl: isWebEdition() ? URL.createObjectURL(blob) : null,
    };
  };

  const download = async () => {
    if (!info) return;
    const webMode = isWebEdition();
    if (!webMode && !folderName) {
      onOpenFolderPicker?.();
      return;
    }
    const targetFolder = folderName || "HutaoTik Downloads";

    setDownloadingMode("media");
    setDownloadProgress({ percent: 0, status: `Starting ${providerName} download…` });
    setDownloadSuccessInfo(null);
    const isImage = info.mediaType === "image";
    const safeTitle =
      info.title
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
        .trim()
        .slice(0, 60) || `${providerName} ${isImage ? "Image" : "Video"}`;
    const defaultInitialFilename = `${safeTitle}.${isImage ? "jpg" : "mp4"}`;
    const initialFilename = resolveDownloadFilename(
      defaultInitialFilename,
      {
        title: info.title || safeTitle,
        creator: info.channelName,
        platform,
        quality: isImage ? "Original" : info.height ? `${info.height}p` : "HD",
        id: info.id,
      },
      isImage ? "jpg" : "mp4",
    );

    try {
      let savedFilename = initialFilename;
      let blobUrl: string | null = null;
      if (isNativeBridgePlatform(platform) && isNativeSocialVideoAvailable()) {
        try {
          const nativeResult = await downloadSocialVideoOnDevice(
            platform,
            info.canonicalUrl || url,
            info.directUrl ?? null,
            isImage ? "image" : "video",
            initialFilename,
            targetFolder,
            setDownloadProgress,
          );
          savedFilename = nativeResult.filename || initialFilename;
        } catch (nativeErr) {
          try {
            const apiResult = await downloadViaApi(safeTitle, isImage, targetFolder);
            savedFilename = apiResult.filename;
            blobUrl = apiResult.blobUrl;
          } catch (apiErr) {
            if (apiErr instanceof WebAdGateCancelledError) throw apiErr;
            throw nativeErr;
          }
        }
      } else {
        const apiResult = await downloadViaApi(safeTitle, isImage, targetFolder);
        savedFilename = apiResult.filename;
        blobUrl = apiResult.blobUrl;
      }

      saveLocalHistoryRecord({
        title: info.title || `${providerName} ${isImage ? "Image" : "Video"}`,
        author: info.channelName,
        authorUsername: info.channelName,
        thumbnail: info.thumbnail,
        quality: isImage
          ? "Original Image"
          : info.height
            ? `Best available (${info.height}p)`
            : "Best available",
        sourceUrl: info.canonicalUrl || url,
        downloadUrl: null,
        platform,
      });
      setDownloadSuccessInfo({ filename: savedFilename, folder: targetFolder, kind: "media", blobUrl });
      emitMascotReaction("download_complete");
      toast({
        title: `${providerName} Download Complete!`,
        description: webMode
          ? `Downloaded ${savedFilename}`
          : `Saved ${savedFilename} inside ${targetFolder}`,
      });
    } catch (cause) {
      if (cause instanceof WebAdGateCancelledError) return;
      toast({
        title: "Download failed",
        description:
          cause instanceof Error
            ? cause.message
            : `Could not download this ${providerName} ${isImage ? "image" : "video"}.`,
        variant: "destructive",
      });
    } finally {
      setDownloadingMode(null);
      setDownloadProgress({ percent: 0 });
    }
  };

  const downloadAsGif = async () => {
    if (!info || !canDownloadAsGif(platform, info.mediaType)) return;
    const webMode = isWebEdition();
    if (!webMode && !folderName) {
      onOpenFolderPicker?.();
      return;
    }
    const targetFolder = folderName || "HutaoTik Downloads";

    setDownloadingMode("gif");
    setDownloadProgress({ percent: 0, status: "Preparing animated GIF…" });
    setDownloadSuccessInfo(null);

    const safeTitle =
      info.title
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
        .trim()
        .slice(0, 60) || "Pinterest GIF";
    const filename = resolveDownloadFilename(
      `${safeTitle}.gif`,
      {
        title: info.title || safeTitle,
        creator: info.channelName,
        platform: "pinterest",
        quality: "GIF",
        id: info.id,
      },
      "gif",
    );

    try {
      let savedFilename = filename;
      let blobUrl: string | null = null;

      if (hasNativeGifConverter()) {
        const mp4Blob = await fetchSourceMp4BlobForGif(safeTitle, 52);
        const result = await convertVideoBlobToGifNative(
          mp4Blob,
          filename,
          targetFolder,
          15,
          setDownloadProgress,
          55,
        );
        savedFilename = result.filename;
      } else {
        const gifUrl = apiUrl(
          `/api/pinterest/gif?${new URLSearchParams({ url, title: safeTitle }).toString()}`,
        );
        setDownloadProgress({ percent: 15, status: "Converting Pinterest MP4 to GIF on server…" });
        const response = await fetch(gifUrl, { signal: AbortSignal.timeout(180_000) });
        if (!response.ok) {
          let errMsg = `GIF conversion failed (HTTP ${response.status}).`;
          try {
            const errJson = (await response.json()) as { error?: string };
            if (errJson.error) errMsg = errJson.error;
          } catch {
            /* ignore */
          }
          throw new Error(errMsg);
        }

        const gifBlob = await fetchBlobWithProgress(response, setDownloadProgress, {
          startPercent: 20,
          endPercent: 88,
          status: "Downloading animated GIF…",
        });
        if (gifBlob.size === 0) {
          throw new Error("The server returned an empty GIF file.");
        }
        if (gifBlob.type.includes("text/html") || gifBlob.type.includes("application/json")) {
          throw new Error("The server returned an error instead of a GIF file.");
        }

        await saveBlobToDevice(gifBlob, filename, targetFolder, setDownloadProgress, {
          startPercent: 88,
          endPercent: 100,
        });
        if (webMode) {
          blobUrl = URL.createObjectURL(gifBlob);
        }
      }

      saveLocalHistoryRecord({
        title: info.title || "Pinterest GIF",
        author: info.channelName,
        authorUsername: info.channelName,
        thumbnail: info.thumbnail,
        quality: "GIF",
        sourceUrl: info.canonicalUrl || url,
        downloadUrl: null,
        platform: "pinterest",
      });
      setDownloadSuccessInfo({ filename: savedFilename, folder: targetFolder, kind: "gif", blobUrl });
      emitMascotReaction("download_complete");
      toast({
        title: "Pinterest GIF Saved!",
        description: webMode
          ? `Downloaded ${savedFilename}`
          : `Saved ${savedFilename} inside ${targetFolder}`,
      });
    } catch (cause) {
      if (cause instanceof WebAdGateCancelledError) return;
      toast({
        title: "GIF Download Failed",
        description:
          cause instanceof Error
            ? cause.message
            : "Could not convert this Pinterest MP4 video to GIF.",
        variant: "destructive",
      });
    } finally {
      setDownloadingMode(null);
      setDownloadProgress({ percent: 0 });
    }
  };

  if (loading) {
    return (
      <div className="bg-card rounded-2xl border border-border p-4 space-y-3">
        <div className="flex items-center gap-3">
          <Skeleton className="w-24 h-16 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-primary shrink-0" />
          <span className="truncate">
            {isWebEdition()
              ? fetchStatus
              : `${fetchStatus} · Safe to leave the app, we'll notify you when ready.`}
          </span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="animate-error-shake bg-card rounded-2xl border border-destructive/30 p-4 space-y-3">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-sm">Could not fetch {providerName} media</p>
            <p className="text-sm text-muted-foreground mt-1 break-words">{error}</p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            setRetryState((prev) => ({
              key: currentCacheKey,
              count: prev.key === currentCacheKey ? prev.count + 1 : 1,
            }))
          }
          className="w-full h-9 rounded-xl text-xs font-semibold gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Try again
        </Button>
      </div>
    );
  }

  if (!info) return null;

  const isImage = info.mediaType === "image";

  return (
    <div className="animate-card-bounce-in bg-card rounded-2xl border border-border overflow-hidden shadow-sm">
      <div className="flex gap-4 p-4">
        <button
          type="button"
          onClick={() => setPreviewOpen(true)}
          aria-label={`Open ${providerName} ${isImage ? "image" : "video"} preview`}
          className="group/thumb relative w-32 shrink-0 rounded-xl overflow-hidden aspect-video bg-secondary border border-border flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 cursor-pointer"
        >
          {info.thumbnail && !thumbFailed ? (
            <img
              src={info.thumbnail}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setThumbFailed(true)}
              className="w-full h-full object-cover transition-transform duration-200 group-hover/thumb:scale-[1.04]"
            />
          ) : (
            <ProviderIcon
              className={`w-8 h-8 ${mutedIconClass}`}
            />
          )}
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20 transition-colors duration-150 group-hover/thumb:bg-black/40">
            <span className="flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-black/60 text-white shadow-lg backdrop-blur-md transition-transform duration-150 group-hover/thumb:scale-105">
              {isImage ? (
                <ImageIcon className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4 fill-white ml-0.5" />
              )}
            </span>
          </span>
          {!isImage && info.duration > 0 && (
            <div className="absolute bottom-1 right-1 bg-black/75 text-white text-[9px] font-mono tabular-nums px-1 py-px rounded">
              {formatDuration(info.duration)}
            </div>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ProviderIcon
              className={`w-3.5 h-3.5 ${iconClass}`}
            />
            <span>{providerName} {isImage ? "image" : "video"}</span>
            {isImage && <ImageIcon className="w-3 h-3 ml-0.5" />}
          </div>
          <p className="font-semibold text-sm mt-1 line-clamp-2">{info.title}</p>
          <p className="text-xs text-muted-foreground mt-1 truncate">{info.channelName}</p>
        </div>
      </div>

      {downloading && (
        <DownloadProgressCard
          title={
            downloadingMode === "gif"
              ? isWebEdition()
                ? "Creating Pinterest animated GIF…"
                : `Creating Pinterest animated GIF in ${folderName}…`
              : isWebEdition()
                ? `Downloading ${providerName} ${isImage ? "image" : "video"}…`
                : `Downloading ${providerName} ${isImage ? "image" : "video"} to ${folderName}…`
          }
          progress={downloadProgress}
          className="px-4 pb-3"
        />
      )}

      {downloadSuccessInfo && !downloading && (
        <div className="px-4 pb-3 animate-success-pop">
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 flex items-start gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-500 shrink-0 mt-0.5">
              <CheckCircle2 className="w-5 h-5 animate-pill-pop" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-emerald-400 leading-tight">
                {downloadSuccessInfo.kind === "gif"
                  ? "Pinterest GIF Complete!"
                  : `${providerName} Download Complete!`}
              </p>
              <p className="text-[11px] text-foreground font-medium truncate mt-0.5">
                {downloadSuccessInfo.filename}
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5 flex items-center gap-1">
                <FolderCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                {isWebEdition() ? (
                  <span>Saved to your browser downloads</span>
                ) : (
                  <>Saved in device folder: <strong>{downloadSuccessInfo.folder}</strong></>
                )}
              </p>
              {isWebEdition() && downloadSuccessInfo.blobUrl && (
                <a
                  href={downloadSuccessInfo.blobUrl}
                  download={downloadSuccessInfo.filename}
                  className="inline-flex items-center gap-1.5 mt-2 px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-[11px] font-semibold transition-colors"
                >
                  <Download className="w-3 h-3 shrink-0" />
                  <span>Save File Again</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="px-4 pb-4 space-y-3">
        <DownloadOptionsBar
          platform={platform}
          title={info.title}
          creator={info.channelName}
          thumbnailUrl={info.thumbnail || (isImage ? info.directUrl : null)}
          sourceUrl={info.canonicalUrl || url}
          mediaId={info.id}
          durationSec={info.duration || undefined}
          qualityLabel={isImage ? "Original" : info.height ? `${info.height}p` : "HD"}
          extension={isImage ? "jpg" : "mp4"}
          folderName={folderName}
        />
        <div className="flex items-center justify-between rounded-xl bg-primary/5 border border-primary/20 p-3 text-xs">
          <span className="text-muted-foreground">Download quality</span>
          <span className="font-bold text-primary">
            {isImage
              ? "Original resolution"
              : `Highest available${info.height ? ` · ${info.height}p` : ""}`}
          </span>
        </div>
        {!isWebEdition() && !folderName ? (
          <Button
            type="button"
            onClick={onOpenFolderPicker}
            className="w-full max-w-full h-auto min-h-11 py-2.5 px-4 whitespace-normal text-center leading-snug font-bold text-xs sm:text-sm rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-500 hover:bg-amber-500/25 flex items-center justify-center gap-2"
          >
            <LockKeyhole className="w-4 h-4 shrink-0 text-amber-500 animate-pulse" />
            <span className="min-w-0">Select a download location to continue</span>
          </Button>
        ) : (
          <div className="space-y-2">
            <Button
              type="button"
              onClick={download}
              disabled={downloading}
              className="w-full max-w-full overflow-hidden h-11 px-4 font-bold text-sm rounded-xl flex items-center justify-center gap-2"
            >
              {downloadingMode === "media" ? (
                <>
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                  <span className="min-w-0 truncate">Downloading… {downloadProgress.percent}%</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4 shrink-0" />
                  <span className="min-w-0 truncate">
                    {isWebEdition()
                      ? `Download ${isImage ? "Original Image" : "Highest Quality MP4"}`
                      : `Save ${isImage ? "Original Image" : "Highest Quality MP4"} to ${folderName}`}
                  </span>
                </>
              )}
            </Button>
            {canDownloadAsGif(platform, info.mediaType) && (
              <Button
                type="button"
                variant="outline"
                data-testid="pinterest-download-gif-btn"
                onClick={downloadAsGif}
                disabled={downloading}
                className="w-full max-w-full overflow-hidden h-10 px-4 font-semibold text-xs sm:text-sm rounded-xl flex items-center justify-center gap-2"
              >
                {downloadingMode === "gif" ? (
                  <>
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                    <span className="min-w-0 truncate">Creating GIF… {downloadProgress.percent}%</span>
                  </>
                ) : (
                  <>
                    <Film className="w-4 h-4 shrink-0 text-primary" />
                    <span className="min-w-0 truncate">
                      {isWebEdition()
                        ? "Download as Animated GIF (.gif)"
                        : "Save as Animated GIF (.gif)"}
                      {info.duration > 15 ? " • first 15s" : ""}
                    </span>
                  </>
                )}
              </Button>
            )}
          </div>
        )}
        {!isWebEdition() && folderName && (
          <p className="text-[11px] text-muted-foreground flex items-center justify-center gap-1 min-w-0 px-2">
            <FolderCheck className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Saves to Documents/{folderName}</span>
          </p>
        )}
      </div>

      {previewOpen && (
        <MediaPreviewModal
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          kind={isImage ? "image" : "video"}
          src={
            isImage
              ? info.directUrl || info.thumbnail || undefined
              : info.directUrl ||
                apiUrl(`/api/${platform}/download?${new URLSearchParams({ url, title: info.title || providerName }).toString()}`)
          }
          poster={info.thumbnail || undefined}
          title={info.title || `${providerName} ${isImage ? "Image" : "Video"}`}
          subtitle={`${providerName} · ${info.channelName}`}
        />
      )}
    </div>
  );
}
