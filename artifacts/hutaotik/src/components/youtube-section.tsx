import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Download, Music, Loader2, AlertCircle, LockKeyhole, FolderCheck, CheckCircle2, Maximize2, ExternalLink, ListMusic, Video } from "lucide-react";
import { SiYoutube } from "react-icons/si";
import { MediaPreviewModal } from "@/components/custom-media-preview";
import { PlaylistDownloaderCard } from "@/components/playlist-downloader-card";
import { apiUrl } from "@/lib/api-url";
import { saveBlobToDevice } from "@/lib/download-folder";
import {
  fetchBlobWithProgress,
  type DownloadProgressState,
} from "@/lib/download-progress";
import { DownloadProgressCard } from "@/components/download-progress-card";
import { saveLocalHistoryRecord } from "@/lib/local-history";
import { useToast } from "@/hooks/use-toast";
import {
  hasYouTubeVideoId,
  isYouTubePlaylistUrl,
  isYouTubePurePlaylistUrl,
  isYouTubeUrl,
} from "@/lib/youtube-url";
import { createTimedCache } from "@/lib/fetch-cache";
import {
  downloadYouTubeOnDevice,
  fetchYouTubeInfoOnDevice,
  isNativeYouTubeAvailable,
} from "@/lib/youtube-native";
import type { PlaylistFormatOption, PlaylistTrack } from "@/lib/playlist-downloader";
import { isWebEdition, WebAdGateCancelledError } from "@/lib/web-edition";
import { DownloadOptionsBar } from "@/components/download-options-bar";
import {
  resolveDownloadFilename,
  validateClipTrimSelection,
  type ClipTrimSelection,
} from "@/lib/downloader-enhancements";
import { emitMascotReaction } from "@/lib/companion-quotes";
import { SubfolderPickerButton } from "@/components/subfolder-picker-button";
import {
  resolveSaveFolderWithSubfolder,
  type SubfolderRule,
} from "@/lib/subfolder-prefs";
import {
  formatSmartFallbackNotice,
  resolveSmartQualityFallback,
} from "@/lib/smart-quality";
import { loadShareFastLanePrefs } from "@/lib/share-fast-lane";

interface YTFormat {
  formatStr: string;
  qualityLabel: string;
  needsMux: boolean;
}

interface YTInfo {
  id: string;
  title: string;
  thumbnail: string | null;
  channelName: string;
  duration: number;
  formats: YTFormat[];
  videoLimited?: boolean;
}

interface YTPlaylistInfo {
  id: string;
  title: string;
  channelName: string;
  thumbnail: string | null;
  sourceUrl: string;
  trackCount: number;
  truncated: boolean;
  tracks: PlaylistTrack[];
}

const YOUTUBE_PLAYLIST_FORMATS: PlaylistFormatOption[] = [
  { id: "audio", label: "MP3 Audio", extension: "mp3", isAudio: true },
  { id: "720p", label: "720p MP4", extension: "mp4", isAudio: false },
  { id: "1080p", label: "1080p MP4", extension: "mp4", isAudio: false },
  { id: "480p", label: "480p MP4", extension: "mp4", isAudio: false },
  { id: "360p", label: "360p MP4", extension: "mp4", isAudio: false },
];

interface Props {
  url: string;
  folderName?: string | null;
  onOpenFolderPicker?: () => void;
}

function fmtDuration(s: number) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (h > 0)
    return `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
  return `${m}:${String(ss).padStart(2, "0")}`;
}

type Selection = { type: "video"; formatStr: string } | { type: "audio" };

class YouTubeApiError extends Error {
  audioFallbackAvailable?: boolean;
  openYouTubeUrl?: string;
  constructor(message: string, opts?: { audioFallbackAvailable?: boolean; openYouTubeUrl?: string }) {
    super(message);
    this.name = "YouTubeApiError";
    this.audioFallbackAvailable = opts?.audioFallbackAvailable;
    this.openYouTubeUrl = opts?.openYouTubeUrl;
  }
}

async function parseApiResponse<T>(response: Response): Promise<T> {
  const body = await response.text();
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    if (!response.ok && response.status >= 500) {
      throw new Error("The YouTube API server is having a problem. Please try again later or contact the app administrator.");
    }
    if (!response.ok) throw new Error(`YouTube request failed (${response.status}).`);
    throw new Error("The YouTube service returned an invalid response.");
  }

  if (!response.ok) {
    const rec = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : null;
    const message =
      rec && typeof rec.error === "string"
        ? rec.error
        : response.status >= 500
          ? "The YouTube API server is having a problem. Please try again later or contact the app administrator."
          : `YouTube request failed (${response.status}).`;
    throw new YouTubeApiError(message, {
      audioFallbackAvailable: rec?.audioFallbackAvailable === true,
      openYouTubeUrl: typeof rec?.openYouTubeUrl === "string" ? rec.openYouTubeUrl : undefined,
    });
  }
  return data as T;
}

import { notifyWebFetchComplete } from "@/lib/notifications";

const youtubeInfoCache = createTimedCache<YTInfo>(300_000, 60);
const youtubePlaylistCache = createTimedCache<YTPlaylistInfo>(300_000, 40);

export function seedYouTubeInfoCache(url: string, data: unknown): void {
  if (!data || typeof data !== "object") return;
  const info = data as Partial<YTInfo>;
  if (!info.id || !Array.isArray(info.formats)) return;
  const normalized: YTInfo = {
    id: info.id,
    title: info.title ?? "YouTube Video",
    thumbnail: info.thumbnail ?? null,
    channelName: info.channelName ?? "Unknown",
    duration: info.duration ?? 0,
    formats: info.formats,
    videoLimited: info.videoLimited,
  };
  youtubeInfoCache.set(`native:${url}`, normalized);
  youtubeInfoCache.set(`api:${url}`, normalized);
}

export function YoutubeSection({ url, folderName, onOpenFolderPicker }: Props) {
  const hasPlaylist = isYouTubePlaylistUrl(url);
  const hasVideo = hasYouTubeVideoId(url);
  const isPurePlaylist = isYouTubePurePlaylistUrl(url);

  const [viewMode, setViewMode] = useState<"video" | "playlist">(() =>
    isPurePlaylist ? "playlist" : "video",
  );
  const [info, setInfo] = useState<YTInfo | null>(null);
  const [playlistInfo, setPlaylistInfo] = useState<YTPlaylistInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchStatus, setFetchStatus] = useState<string>("Fetching YouTube video…");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgressState>({ percent: 0 });
  const [nativeOnDevice, setNativeOnDevice] = useState(false);
  const [downloadSuccessInfo, setDownloadSuccessInfo] = useState<{ filename: string; folder: string } | null>(null);
  const [downloadError, setDownloadError] = useState<{
    message: string;
    audioFallbackAvailable?: boolean;
    openYouTubeUrl?: string;
  } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [ytTrim, setYtTrim] = useState<ClipTrimSelection>({
    enabled: false,
    startInput: "",
    endInput: "",
  });
  const [selectedSubfolder, setSelectedSubfolder] = useState<SubfolderRule | null>(null);

  const { toast } = useToast();

  // Sync default mode whenever the submitted URL changes
  useEffect(() => {
    setViewMode(isYouTubePurePlaylistUrl(url) ? "playlist" : "video");
    setYtTrim({ enabled: false, startInput: "", endInput: "" });
    setSelectedSubfolder(null);
  }, [url]);

  useEffect(() => {
    if (!isYouTubeUrl(url)) {
      setInfo(null);
      setPlaylistInfo(null);
      setError(null);
      setSelected(null);
      setNativeOnDevice(false);
      return;
    }

    // ── Playlist mode fetch ──────────────────────────────────────────────────
    if (viewMode === "playlist" && hasPlaylist) {
      const cachedPlaylist = youtubePlaylistCache.get(url);
      if (cachedPlaylist) {
        setPlaylistInfo(cachedPlaylist);
        setError(null);
        setLoading(false);
        return;
      }

      const controller = new AbortController();
      setLoading(true);
      setFetchStatus("Loading YouTube playlist tracks…");
      setPlaylistInfo(null);
      setError(null);

      fetch(apiUrl(`/api/youtube/playlist?url=${encodeURIComponent(url)}`), {
        signal: controller.signal,
      })
        .then((response) => parseApiResponse<YTPlaylistInfo>(response))
        .then((data) => {
          if (controller.signal.aborted) return;
          youtubePlaylistCache.set(url, data);
          notifyWebFetchComplete("YouTube Playlist", data.title);
          setPlaylistInfo(data);
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted) return;
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load this YouTube playlist.",
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });

      return () => controller.abort();
    }

    // ── Single Video mode fetch ──────────────────────────────────────────────
    const useNativeDownloader = isNativeYouTubeAvailable();
    setNativeOnDevice(useNativeDownloader);

    const cacheKey = `${useNativeDownloader ? "native" : "api"}:${url}`;
    const cached = youtubeInfoCache.get(cacheKey);
    if (cached) {
      setInfo(cached);
      setError(null);
      setDownloadError(null);
      setLoading(false);
      setDownloadSuccessInfo(null);
      const preferred = loadShareFastLanePrefs().defaultQuality;
      if (preferred === "audio" || cached.videoLimited || cached.formats.length === 0) {
        setSelected({ type: "audio" });
      } else {
        const match = resolveSmartQualityFallback(cached.formats, preferred);
        setSelected({
          type: "video",
          formatStr: match.item?.formatStr ?? cached.formats[0].formatStr,
        });
      }
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setFetchStatus(
      isWebEdition()
        ? "Fetching YouTube video formats…"
        : "Fetching in background — safe to exit app…",
    );
    setInfo(null);
    setError(null);
    setDownloadError(null);
    setSelected(null);
    setDownloadSuccessInfo(null);

    const fetchFromServer = () =>
      fetch(apiUrl(`/api/youtube/info?url=${encodeURIComponent(url)}`), {
        signal: controller.signal,
      }).then((response) => parseApiResponse<YTInfo>(response));

    const infoRequest: Promise<{ data: YTInfo; resolvedNative: boolean }> = useNativeDownloader
      ? fetchYouTubeInfoOnDevice(url, (progress) => {
          if (progress.status) setFetchStatus(progress.status);
        })
          .then((data) => ({ data, resolvedNative: true }))
          .catch(async (nativeErr: unknown) => {
            if (controller.signal.aborted) throw nativeErr;
            setFetchStatus("Switching to server metadata…");
            try {
              const serverData = await fetchFromServer();
              return { data: serverData, resolvedNative: false };
            } catch {
              throw nativeErr;
            }
          })
      : fetchFromServer().then((data) => ({ data, resolvedNative: false }));

    infoRequest
      .then(({ data, resolvedNative }) => {
        if (controller.signal.aborted) return;
        setNativeOnDevice(resolvedNative);
        youtubeInfoCache.set(`${resolvedNative ? "native" : "api"}:${url}`, data);
        notifyWebFetchComplete("YouTube", data.title);
        setInfo(data);
        if (!data.videoLimited && data.formats.length > 0) {
          const preferred = loadShareFastLanePrefs().defaultQuality;
          if (preferred === "audio") {
            setSelected({ type: "audio" });
          } else {
            const match = resolveSmartQualityFallback(data.formats, preferred);
            setSelected({
              type: "video",
              formatStr: match.item?.formatStr ?? data.formats[0].formatStr,
            });
            const notice = formatSmartFallbackNotice(match);
            if (notice && preferred !== "best") {
              toast({
                title: "Smart Quality Fallback",
                description: notice,
              });
            }
          }
        } else {
          setSelected({ type: "audio" });
        }
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "Could not fetch YouTube video information.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [url, viewMode, hasPlaylist]);

  const fetchYouTubePlaylistTrackBlob = async (
    track: PlaylistTrack,
    format: PlaylistFormatOption,
    signal: AbortSignal,
    onProgress: (progress: DownloadProgressState) => void,
  ): Promise<Blob> => {
    const safeTitle =
      track.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").trim().substring(0, 70) ||
      "YouTube Track";
    const params = new URLSearchParams({
      url: track.url,
      title: safeTitle,
    });
    if (track.artist) {
      params.set("artist", track.artist.slice(0, 80));
    }
    if (track.duration > 0) {
      params.set("duration", String(Math.round(track.duration)));
    }
    if (format.isAudio) {
      params.set("audio", "true");
    } else {
      params.set("formatStr", format.id);
      params.set("quality", format.id);
    }

    const res = await fetch(apiUrl(`/api/youtube/download?${params.toString()}`), {
      signal,
      referrerPolicy: "no-referrer",
    });
    if (!res.ok) {
      await parseApiResponse<{ error?: string }>(res);
      throw new Error(`YouTube download failed (${res.status}).`);
    }
    const blob = await fetchBlobWithProgress(res, onProgress, {
      startPercent: 5,
      endPercent: 95,
      status: format.isAudio
        ? `Downloading MP3: ${track.title}…`
        : `Downloading ${format.id}: ${track.title}…`,
    });
    if (
      blob.size === 0 ||
      blob.type.includes("text/html") ||
      blob.type.includes("application/json")
    ) {
      throw new Error("The server returned an invalid media file.");
    }
    return blob;
  };

  const modeSwitcher =
    hasPlaylist && hasVideo ? (
      <div
        role="group"
        aria-label="YouTube link mode"
        className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-secondary/70 border border-border/70"
      >
        <button
          type="button"
          data-testid="youtube-mode-video"
          onClick={() => setViewMode("video")}
          className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
            viewMode === "video"
              ? "bg-card text-foreground shadow-sm border border-border/80"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Video className="w-3.5 h-3.5 shrink-0 text-red-500" />
          <span>This Video</span>
        </button>
        <button
          type="button"
          data-testid="youtube-mode-playlist"
          onClick={() => setViewMode("playlist")}
          className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
            viewMode === "playlist"
              ? "bg-card text-foreground shadow-sm border border-border/80"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <ListMusic className="w-3.5 h-3.5 shrink-0 text-red-500" />
          <span>Full Playlist</span>
        </button>
      </div>
    ) : null;

  const handleDownload = async (overrideSelection?: Selection) => {
    const activeSelection = overrideSelection ?? selected;
    if (!activeSelection || !info) return;

    const webMode = isWebEdition();
    if (!webMode && !folderName) {
      if (onOpenFolderPicker) onOpenFolderPicker();
      return;
    }
    const baseTargetFolder = folderName?.trim() || "Taotik Downloads";
    const targetFolder = resolveSaveFolderWithSubfolder(baseTargetFolder, selectedSubfolder);

    if (overrideSelection) {
      setSelected(overrideSelection);
    }

    const trimCheck = validateClipTrimSelection(ytTrim, info.duration || undefined);
    if (!trimCheck.valid) {
      toast({
        title: "Invalid trim timestamps",
        description: trimCheck.error || "Check your start and end time.",
        variant: "destructive",
      });
      return;
    }

    setDownloading(true);
    setDownloadProgress({
      percent: 0,
      status: trimCheck.active ? "Trimming YouTube clip on server…" : "Starting YouTube download…",
    });
    setDownloadSuccessInfo(null);
    setDownloadError(null);

    let downloadUrl: string;
    let filename: string;
    let selectedLabel: string;
    const safeTitle = info.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").trim().substring(0, 60) || "YouTube Video";

    if (activeSelection.type === "audio") {
      const useNativeAudioExt = nativeOnDevice && !trimCheck.active;
      selectedLabel = useNativeAudioExt ? "M4A" : "MP3";
      const audioParams = new URLSearchParams({
        url,
        audio: "true",
        title: safeTitle,
      });
      if (info.channelName && info.channelName !== "Unknown" && info.channelName !== "YouTube") {
        audioParams.set("artist", info.channelName.slice(0, 80));
      }
      if (info.duration > 0) {
        audioParams.set("duration", String(Math.round(info.duration)));
      }
      if (trimCheck.active && trimCheck.startSec !== null) {
        audioParams.set("startSec", String(trimCheck.startSec));
        if (trimCheck.endSec !== null) audioParams.set("endSec", String(trimCheck.endSec));
      }
      downloadUrl = apiUrl(`/api/youtube/download?${audioParams.toString()}`);
      const ext = useNativeAudioExt ? "m4a" : "mp3";
      filename = resolveDownloadFilename(
        `${safeTitle}.${ext}`,
        {
          title: info.title,
          creator: info.channelName,
          platform: "youtube",
          quality: selectedLabel,
          id: info.id,
        },
        ext,
      );
    } else {
      const fmt = info.formats.find((f) => f.formatStr === activeSelection.formatStr);
      const ql = fmt?.qualityLabel ?? "";
      filename = resolveDownloadFilename(
        `${safeTitle}${ql ? ` - ${ql}` : ""}.mp4`,
        {
          title: info.title,
          creator: info.channelName,
          platform: "youtube",
          quality: ql || "MP4",
          id: info.id,
        },
        "mp4",
      );
      selectedLabel = `${ql || "MP4"} MP4`;
      const videoParams = new URLSearchParams({
        url,
        formatStr: activeSelection.formatStr,
        title: safeTitle,
        quality: ql,
      });
      if (trimCheck.active && trimCheck.startSec !== null) {
        videoParams.set("startSec", String(trimCheck.startSec));
        if (trimCheck.endSec !== null) videoParams.set("endSec", String(trimCheck.endSec));
      }
      downloadUrl = apiUrl(`/api/youtube/download?${videoParams.toString()}`);
    }

    const requestController = new AbortController();
    const timeoutId = window.setTimeout(() => requestController.abort(), 180_000);

    try {
      if (nativeOnDevice && !trimCheck.active) {
        try {
          const savedFilename =
            (await downloadYouTubeOnDevice(
              url,
              activeSelection.type === "audio" ? "audio" : activeSelection.formatStr,
              filename,
              targetFolder,
              setDownloadProgress,
            )) || filename;
          saveLocalHistoryRecord({
            title: info.title || "YouTube Video",
            author: info.channelName,
            authorUsername: info.channelName,
            thumbnail: info.thumbnail,
            quality: selectedLabel,
            sourceUrl: url,
            downloadUrl,
            platform: "youtube",
            filename: savedFilename,
            folderName: baseTargetFolder,
            subfolderName: selectedSubfolder?.name,
          });
          setDownloadSuccessInfo({ filename: savedFilename, folder: targetFolder });
          emitMascotReaction("download_complete");
          toast({
            title: "YouTube Download Complete!",
            description: `Your download is complete and saved to Documents/${targetFolder}/${savedFilename}`,
          });
          return;
        } catch (nativeErr: unknown) {
          const nativeMsg = nativeErr instanceof Error ? nativeErr.message : "";
          if (/cancel/i.test(nativeMsg)) {
            throw nativeErr;
          }
          // Fall back to server-side downloader (Node EJS + multi-client + Cobalt/SoundCloud fallback)
          if (activeSelection.type === "audio") {
            filename = `${safeTitle}.mp3`;
            selectedLabel = "MP3";
          }
          setDownloadProgress({
            percent: 8,
            status: "On-device stream blocked — trying server fallback…",
          });
        }
      }

      setDownloadProgress({
        percent: 4,
        status:
          activeSelection.type === "audio"
            ? "Preparing YouTube audio on server…"
            : "Preparing YouTube video on server…",
      });

      const res = await fetch(downloadUrl, {
        signal: requestController.signal,
        referrerPolicy: "no-referrer",
      });
      if (!res.ok) {
        await parseApiResponse<{ error?: string }>(res);
        throw new Error(`YouTube download failed (${res.status}).`);
      }
      const blob = await fetchBlobWithProgress(res, setDownloadProgress, {
        startPercent: 5,
        endPercent: 88,
        status: activeSelection.type === "audio" ? "Downloading YouTube audio…" : "Downloading YouTube video…",
      });
      if (blob.size === 0) throw new Error("The server returned an empty video file.");
      if (blob.type.includes("text/html") || blob.type.includes("application/json")) {
        throw new Error("The server returned an error page instead of the YouTube video.");
      }
      await saveBlobToDevice(blob, filename, targetFolder, setDownloadProgress, {
        startPercent: 88,
        endPercent: 100,
      });

      saveLocalHistoryRecord({
        title: info.title || "YouTube Video",
        author: info.channelName,
        authorUsername: info.channelName,
        thumbnail: info.thumbnail,
        quality: selectedLabel,
        sourceUrl: url,
        downloadUrl,
        platform: "youtube",
        filename,
        folderName: baseTargetFolder,
        subfolderName: selectedSubfolder?.name,
        sizeBytes: blob.size,
      });

      setDownloadSuccessInfo({ filename, folder: targetFolder });
      emitMascotReaction("download_complete");
      toast({
        title: "YouTube Download Complete!",
        description: webMode
          ? `${filename} is ready in your browser downloads.`
          : `Your download is complete and saved to Documents/${targetFolder}/${filename}`,
      });
    } catch (e: unknown) {
      if (e instanceof WebAdGateCancelledError) {
        return;
      }
      const isTimeout = e instanceof DOMException && e.name === "AbortError";
      const msg = isTimeout
        ? "YouTube download timed out. Please try a lower quality or MP3 Audio."
        : e instanceof Error
          ? e.message
          : "Download failed";
      setDownloadError({
        message: msg,
        audioFallbackAvailable:
          activeSelection.type === "video" &&
          (e instanceof YouTubeApiError ? e.audioFallbackAvailable : true),
        openYouTubeUrl: e instanceof YouTubeApiError && e.openYouTubeUrl ? e.openYouTubeUrl : url,
      });
      toast({
        title: "Download failed",
        description: msg,
        variant: "destructive",
      });
    } finally {
      window.clearTimeout(timeoutId);
      setDownloading(false);
      setDownloadProgress({ percent: 0 });
    }
  };

  if (loading) {
    return (
      <div className="bg-card rounded-2xl border border-border p-4 space-y-3">
        {modeSwitcher}
        <div className="flex gap-4">
          <Skeleton className="w-32 shrink-0 aspect-video rounded-xl bg-secondary/60" />
          <div className="flex-1 space-y-3 pt-1">
            <Skeleton className="h-4 w-3/4 bg-secondary/60 rounded-lg" />
            <Skeleton className="h-3 w-1/2 bg-secondary/60 rounded-lg" />
            <div className="flex gap-2 pt-2">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-7 w-14 bg-secondary/60 rounded-full" />
              ))}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-primary shrink-0" />
          <span className="truncate">
            {isWebEdition()
              ? fetchStatus
              : `${fetchStatus} · You can leave the app & we'll notify you when ready.`}
          </span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-3">
        {modeSwitcher}
        <div className="animate-error-shake flex items-start gap-2.5 bg-destructive/10 border border-destructive/30 rounded-xl px-3 py-2.5">
          <AlertCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
          <p className="text-sm text-destructive leading-snug">{error}</p>
        </div>
      </div>
    );
  }

  if (viewMode === "playlist" && hasPlaylist && playlistInfo) {
    return (
      <PlaylistDownloaderCard
        platform="youtube"
        collectionTypeLabel="YouTube Playlist"
        title={playlistInfo.title}
        subtitle={playlistInfo.channelName}
        thumbnail={playlistInfo.thumbnail}
        sourceUrl={playlistInfo.sourceUrl}
        tracks={playlistInfo.tracks}
        totalTrackCount={playlistInfo.trackCount}
        truncated={playlistInfo.truncated}
        folderName={folderName}
        onOpenFolderPicker={onOpenFolderPicker}
        formatOptions={YOUTUBE_PLAYLIST_FORMATS}
        defaultFormatId="audio"
        fetchTrackBlob={fetchYouTubePlaylistTrackBlob}
        headerExtra={modeSwitcher}
      />
    );
  }

  if (!info) return null;

  const isAudio = selected?.type === "audio";
  const selFmt =
    selected?.type === "video"
      ? info.formats.find((f) => f.formatStr === selected.formatStr)
      : null;
  const dlLabel = isAudio ? (nativeOnDevice ? "M4A" : "MP3") : selFmt ? `${selFmt.qualityLabel} MP4` : "";
  const isMuxed = selFmt?.needsMux ?? false;

  return (
    <div className="animate-card-bounce-in bg-card rounded-2xl border border-border overflow-hidden shadow-sm">
      {modeSwitcher && <div className="px-4 pt-4">{modeSwitcher}</div>}
      {/* Header row */}
      <div className="flex gap-4 p-4">
        <button
          type="button"
          disabled={!info.thumbnail}
          onClick={() => info.thumbnail && setPreviewOpen(true)}
          aria-label="Open YouTube cover preview"
          className="group/thumb relative w-32 shrink-0 rounded-xl overflow-hidden aspect-video bg-secondary border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 disabled:cursor-default cursor-pointer"
        >
          {info.thumbnail ? (
            <>
              <img
                src={info.thumbnail}
                alt={info.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover transition-transform duration-200 group-hover/thumb:scale-[1.04]"
              />
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15 transition-colors duration-150 group-hover/thumb:bg-black/35">
                <span className="flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-black/60 text-white shadow-md backdrop-blur-md opacity-90 transition-transform duration-150 group-hover/thumb:scale-105">
                  <Maximize2 className="w-3.5 h-3.5" />
                </span>
              </span>
            </>
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <SiYoutube className="w-8 h-8 text-red-500/30" />
            </div>
          )}
          {info.duration > 0 && (
            <div className="absolute bottom-1 right-1 bg-black/75 text-white text-[9px] font-mono tabular-nums px-1 py-px rounded">
              {fmtDuration(info.duration)}
            </div>
          )}
        </button>

        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <p className="text-sm font-semibold leading-snug line-clamp-2">{info.title}</p>
          <p className="text-xs text-muted-foreground flex items-center gap-1">
            <SiYoutube className="w-3 h-3 text-red-500 shrink-0" />
            {info.channelName}
          </p>
        </div>
      </div>

      {/* Selectors */}
      <div className="px-4 pb-3 space-y-3">
        {/* Video qualities */}
        <div>
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground mb-2 font-semibold">
            Video Quality
          </p>
          {info.formats.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {info.formats.map((f, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    setSelected({ type: "video", formatStr: f.formatStr });
                    setDownloadError(null);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                    selected?.type === "video" && selected.formatStr === f.formatStr
                      ? "bg-primary border-primary text-primary-foreground shadow-sm shadow-primary/30"
                      : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground active:scale-95"
                  }`}
                >
                  {f.qualityLabel}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No downloadable video formats found.</p>
          )}
          {info.videoLimited && !nativeOnDevice && (
            <p className="text-[11px] text-amber-500/90 mt-2 leading-snug">
              YouTube is rate-limiting direct video downloads on this server right now — MP3 Audio works directly, or use the Android app for full MP4 video.
            </p>
          )}
        </div>

        {/* Audio */}
        <div className="border-t border-border/50 pt-3">
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground mb-2 font-semibold">
            Audio Only
          </p>
          <button
            type="button"
            onClick={() => {
              setSelected({ type: "audio" });
              setDownloadError(null);
            }}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
              isAudio
                ? "bg-primary border-primary text-primary-foreground shadow-sm shadow-primary/30"
                : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground active:scale-95"
            }`}
          >
            <Music className="w-3 h-3" />
            {nativeOnDevice ? "M4A Audio" : "MP3 Audio"}
          </button>
        </div>

        <div className="border-t border-border/50 pt-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <SubfolderPickerButton
              platform="youtube"
              baseFolder={folderName?.trim() || "Taotik Downloads"}
              selectedSubfolder={selectedSubfolder}
              onSelect={setSelectedSubfolder}
              compact
            />
          </div>
          <DownloadOptionsBar
            platform="youtube"
            title={info.title}
            creator={info.channelName}
            thumbnailUrl={info.thumbnail}
            sourceUrl={url}
            mediaId={info.id}
            durationSec={info.duration || undefined}
            qualityLabel={dlLabel || "HD"}
            extension={isAudio ? (nativeOnDevice ? "m4a" : "mp3") : "mp4"}
            allowTrim
            trim={ytTrim}
            onTrimChange={setYtTrim}
            allowSubtitles
            folderName={resolveSaveFolderWithSubfolder(folderName?.trim() || "Taotik Downloads", selectedSubfolder)}
          />
        </div>
      </div>

      {/* Mux warning */}
      {isMuxed && !info.videoLimited && (
        <div className="px-4 pb-2">
          <p className="text-[11px] text-muted-foreground">
            ⏳ High-quality downloads process server-side before starting — may take a moment.
          </p>
        </div>
      )}

      {/* Downloading Animation */}
      {downloading && (
        <DownloadProgressCard
          title={
            isWebEdition()
              ? `Downloading YouTube ${isAudio ? "audio" : "video"}…`
              : `Downloading YouTube ${isAudio ? "audio" : "video"} to ${folderName}…`
          }
          progress={downloadProgress}
        />
      )}

      {/* Inline Download Error */}
      {downloadError && !downloading && (
        <div className="px-4 pb-3">
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 space-y-2.5">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
              <p className="text-xs text-destructive leading-snug">{downloadError.message}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {downloadError.audioFallbackAvailable && (
                <button
                  type="button"
                  onClick={() => handleDownload({ type: "audio" })}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors cursor-pointer"
                >
                  <Music className="w-3.5 h-3.5" />
                  <span>Download MP3 Audio Instead</span>
                </button>
              )}
              {downloadError.openYouTubeUrl && (
                <a
                  href={downloadError.openYouTubeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/80 px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-secondary transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open on YouTube</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Download Complete Visual */}
      {downloadSuccessInfo && !downloading && (
        <div className="px-4 pb-4 animate-success-pop">
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 flex items-start gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-500 shrink-0 mt-0.5">
              <CheckCircle2 className="w-5 h-5 animate-pill-pop" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-emerald-400 leading-tight">YouTube Download Complete!</p>
              <p className="text-[11px] text-foreground font-medium truncate mt-0.5">{downloadSuccessInfo.filename}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5 flex items-center gap-1">
                <FolderCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                {isWebEdition() ? (
                  <span>Saved to your browser downloads</span>
                ) : (
                  <>Saved in device folder: <strong>{downloadSuccessInfo.folder}</strong></>
                )}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Download button */}
      <div className="px-4 pb-4">
        {!isWebEdition() && !folderName ? (
          <Button
            type="button"
            onClick={onOpenFolderPicker}
            className="w-full max-w-full h-auto min-h-11 py-2.5 px-4 whitespace-normal text-center leading-snug font-bold text-xs sm:text-sm rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-500 hover:bg-amber-500/25 flex items-center justify-center gap-2 cursor-pointer"
          >
            <LockKeyhole className="w-4 h-4 shrink-0 text-amber-500 animate-pulse" />
            <span className="min-w-0">Download Locked – Select a download location</span>
          </Button>
        ) : (
          <Button
            type="button"
            className="w-full max-w-full overflow-hidden h-11 px-4 font-bold text-sm rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground shadow-md shadow-primary/25 flex items-center justify-center gap-2"
            onClick={() => handleDownload()}
            disabled={!selected || downloading}
          >
            {downloading ? (
              <>
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                <span className="min-w-0 truncate">Downloading… {downloadProgress.percent}%</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4 shrink-0" />
                <span className="min-w-0 truncate">
                  {isWebEdition()
                    ? `Download ${dlLabel || "YouTube Video"}`
                    : `Save ${dlLabel || "YouTube Video"} to ${folderName}`}
                </span>
              </>
            )}
          </Button>
        )}
      </div>
      {info.thumbnail && (
        <MediaPreviewModal
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          kind="image"
          src={info.thumbnail}
          title={info.title}
          subtitle={`${info.channelName}${info.duration > 0 ? ` · ${fmtDuration(info.duration)}` : ""}`}
          footer={
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-white/70 truncate">
                Cover preview · pick a quality in the card to save
              </span>
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open on YouTube
              </a>
            </div>
          }
        />
      )}
    </div>
  );
}
