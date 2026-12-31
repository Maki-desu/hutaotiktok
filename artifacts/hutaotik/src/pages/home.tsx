import { lazy, Suspense, useState, useRef, useEffect, type CSSProperties } from "react";
import {
  useFetchTiktokVideo,
  fetchTiktokVideo,
  useListAnnouncements,
  getListAnnouncementsQueryKey,
  useAddDownloadRecord,
  useGetPublicSettings,
  getGetPublicSettingsQueryKey,
} from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Link2,
  Download,
  AlertCircle,
  AlertTriangle,
  Info,
  Music,
  Image as ImageIcon,
  Video,
  Loader2,
  CloudDownload,
  ExternalLink,
  Package,
  FolderPlus,
  FolderCheck,
  FolderOpen,
  HardDrive,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Play,
  ListPlus,
  RotateCcw,
  X,
} from "lucide-react";
import {
  loadPersistedBatchQueue,
  savePersistedBatchQueue,
  type BatchQueueItem,
} from "@/lib/batch-queue";
import {
  SiTiktok,
  SiFacebook,
  SiYoutube,
  SiX,
  SiPinterest,
  SiInstagram,
  SiReddit,
  SiThreads,
  SiSpotify,
} from "react-icons/si";
import { CompanionMascot } from "@/components/companion-mascot";
import { DownloadOptionsBar } from "@/components/download-options-bar";
import { DuplicateDownloadBadge } from "@/components/duplicate-download-badge";
import { LobbyPollWidget } from "@/components/lobby-poll-widget";
import { GooeyPlusReveal } from "@/components/gooey-plus-reveal";
import {
  resolveDownloadFilename,
  validateClipTrimSelection,
  type ClipTrimSelection,
} from "@/lib/downloader-enhancements";
import { emitMascotReaction } from "@/lib/companion-quotes";
import {
  DOWNLOAD_PLATFORMS,
  getActiveDownloaderNote,
  getUnavailableDownloaderNotice,
} from "@/lib/downloader-status";

const MediaPreviewModal = lazy(() =>
  import("@/components/custom-media-preview").then((m) => ({ default: m.MediaPreviewModal })),
);
const BatchQueuePanel = lazy(() =>
  import("@/components/batch-queue-panel").then((m) => ({ default: m.BatchQueuePanel })),
);
const FacebookSection = lazy(() =>
  import("@/components/facebook-section").then((m) => ({ default: m.FacebookSection })),
);
const SocialVideoSection = lazy(() =>
  import("@/components/social-video-section").then((m) => ({ default: m.SocialVideoSection })),
);
const TeraboxSection = lazy(() =>
  import("@/components/terabox-section").then((m) => ({ default: m.TeraboxSection })),
);
const YoutubeSection = lazy(() =>
  import("@/components/youtube-section").then((m) => ({ default: m.YoutubeSection })),
);
const SpotifySection = lazy(() =>
  import("@/components/spotify-section").then((m) => ({ default: m.SpotifySection })),
);
const TwitterSection = lazy(() =>
  import("@/components/twitter-section").then((m) => ({ default: m.TwitterSection })),
);

function SectionChunkFallback() {
  return (
    <div className="bg-card rounded-2xl border border-border/80 p-4 space-y-3 shadow-sm" aria-busy="true">
      <div className="flex gap-3">
        <Skeleton className="w-20 h-20 rounded-xl shrink-0" />
        <div className="flex-1 space-y-2 py-1">
          <Skeleton className="h-4 w-3/4 rounded-md" />
          <Skeleton className="h-3 w-1/2 rounded-md" />
          <Skeleton className="h-3 w-1/3 rounded-md" />
        </div>
      </div>
      <Skeleton className="h-10 w-full rounded-xl" />
    </div>
  );
}
import { isTwitterUrl } from "@/lib/twitter-url";
import { extractFirstHttpUrl, isPinterestUrl } from "@/lib/pinterest-url";
import { isInstagramUrl } from "@/lib/instagram-url";
import { isYouTubeUrl } from "@/lib/youtube-url";
import { isSpotifyUrl } from "@/lib/spotify-url";
import { isRedditUrl } from "@/lib/reddit-url";
import { isThreadsUrl } from "@/lib/threads-url";
import { isTeraboxUrl } from "@/lib/terabox-url";
import { fetchTikTokFromTikwm } from "@/lib/tikwm";
import { createLinkedAbortController, createTimedCache, raceWithStagger } from "@/lib/fetch-cache";
import {
  consumePendingBackgroundFetch,
  fetchTikTokInfoOnDevice,
  hasValidTikTokMedia,
  isNativeTikTokFetchAvailable,
} from "@/lib/background-fetch";
import { apiUrl } from "@/lib/api-url";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  getStoredFolderName,
  openDeviceStorageFolderPicker,
  createAndSetDeviceFolder,
  saveBlobToDevice,
} from "@/lib/download-folder";
import {
  fetchBlobWithProgress,
  type DownloadProgressState,
} from "@/lib/download-progress";
import { DownloadProgressCard } from "@/components/download-progress-card";
import { saveLocalHistoryRecord } from "@/lib/local-history";
import { readClipboardLinkQuietly, type DetectedClipboardLink } from "@/lib/clipboard-link";
import {
  downloadUrlInBackgroundNative,
  isNativeBackgroundDownloadAvailable,
} from "@/lib/background-download";
import {
  finishLiveDownloadNotif,
  notifyWebFetchComplete,
  startLiveDownloadNotif,
  updateLiveDownloadNotif,
} from "@/lib/notifications";
import { useToast } from "@/hooks/use-toast";
import {
  canOpenPcDownloadsFolder,
  isDesktopPcEdition,
  isWebEdition,
  openPcDownloadsFolder,
} from "@/lib/web-edition";
import { SubfolderPickerButton } from "@/components/subfolder-picker-button";
import {
  resolveSaveFolderWithSubfolder,
  type SubfolderRule,
} from "@/lib/subfolder-prefs";
import { useSimpleMode } from "@/lib/simple-mode";

const tiktokInfoCache = createTimedCache<Awaited<ReturnType<typeof fetchTiktokVideo>>>(300_000, 60);

type DownloaderPlatform =
  | "tiktok"
  | "facebook"
  | "youtube"
  | "spotify"
  | "twitter"
  | "pinterest"
  | "instagram"
  | "reddit"
  | "threads"
  | "terabox";

const EMPTY_PLATFORM_URLS: Record<DownloaderPlatform, string> = {
  tiktok: "",
  facebook: "",
  youtube: "",
  spotify: "",
  twitter: "",
  pinterest: "",
  instagram: "",
  reddit: "",
  threads: "",
  terabox: "",
};

export default function Home() {
  const [urlsByPlatform, setUrlsByPlatform] = useState<Record<DownloaderPlatform, string>>(EMPTY_PLATFORM_URLS);
  const [submittedByPlatform, setSubmittedByPlatform] = useState<Record<DownloaderPlatform, string>>(EMPTY_PLATFORM_URLS);
  const [noncesByPlatform, setNoncesByPlatform] = useState<{
    pinterest: number;
    instagram: number;
    reddit: number;
    threads: number;
    terabox: number;
  }>({
    pinterest: 0,
    instagram: 0,
    reddit: 0,
    threads: 0,
    terabox: 0,
  });
  const [platform, setPlatform] = useState<DownloaderPlatform>("tiktok");
  const url = urlsByPlatform[platform];
  const submittedUrl = submittedByPlatform[platform];

  const setUrlForPlatform = (targetPlatform: DownloaderPlatform, nextUrl: string) => {
    setUrlsByPlatform((prev) =>
      prev[targetPlatform] === nextUrl ? prev : { ...prev, [targetPlatform]: nextUrl },
    );
  };
  const setUrl = (nextUrl: string) => setUrlForPlatform(platform, nextUrl);
  const setSubmittedUrlForPlatform = (targetPlatform: DownloaderPlatform, nextUrl: string) => {
    setSubmittedByPlatform((prev) =>
      prev[targetPlatform] === nextUrl ? prev : { ...prev, [targetPlatform]: nextUrl },
    );
  };
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [quality, setQuality] = useState<"hd" | "normal" | "low" | "audio">("hd");
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [batchQueueOpen, setBatchQueueOpen] = useState(false);
  const [batchQueueItems, setBatchQueueItems] = useState<BatchQueueItem[]>(() =>
    loadPersistedBatchQueue(),
  );

  useEffect(() => {
    savePersistedBatchQueue(batchQueueItems);
  }, [batchQueueItems]);

  const simpleMode = useSimpleMode();
  const isSimple = simpleMode.enabled;
  const webMode = isWebEdition();
  const pcMode = isDesktopPcEdition();
  const canOpenNativePcFolder = canOpenPcDownloadsFolder();
  const storageRootLabel = pcMode ? "Downloads" : "Documents";

  // Download Folder Selection (Defaults to pre-created app folder on device storage)
  const [folderName, setFolderName] = useState<string | null>(getStoredFolderName() || "Taotik Downloads");
  const [selectedSubfolder, setSelectedSubfolder] = useState<SubfolderRule | null>(null);

  useEffect(() => {
    if (!webMode && !getStoredFolderName()) {
      createAndSetDeviceFolder("Taotik Downloads").then((name) => {
        setFolderName(name);
      });
    }
    return () => {
      if (cooldownRef.current) clearInterval(cooldownRef.current);
    };
  }, [webMode]);

  // Downloading Animation & Completion Visual State
  const [isDownloadingInApp, setIsDownloadingInApp] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgressState>({ percent: 0 });
  const [tiktokFetchStatus, setTiktokFetchStatus] = useState(
    webMode ? "Fetching TikTok video…" : "Fetching in background — safe to exit app…",
  );
  const [downloadSuccessInfo, setDownloadSuccessInfo] = useState<{ filename: string; folder: string } | null>(null);

  const { toast } = useToast();

  const cooldownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const lastFetchTime = useRef<number>(0);
  const lastSharedUrl = useRef<{ url: string; at: number } | null>(null);
  const dismissedClipboardUrlsRef = useRef<Set<string>>(new Set());
  const [clipboardLink, setClipboardLink] = useState<DetectedClipboardLink | null>(null);

  const { data: publicSettings } = useGetPublicSettings({
    query: {
      queryKey: getGetPublicSettingsQueryKey(),
      staleTime: 30_000,
      refetchOnWindowFocus: true,
    },
  });
  const selectedPlatformNotice = getUnavailableDownloaderNotice(
    publicSettings?.unavailableDownloaders,
    platform,
  );
  const selectedPlatformNote = getActiveDownloaderNote(
    publicSettings?.downloaderNotes,
    platform,
  );
  const selectedPlatformMeta = DOWNLOAD_PLATFORMS.find((item) => item.id === platform);
  const [dismissedNotePlatform, setDismissedNotePlatform] = useState<DownloaderPlatform | null>(null);

  useEffect(() => {
    setDismissedNotePlatform(null);
  }, [platform]);

  const { data: announcements } = useListAnnouncements({
    query: {
      queryKey: getListAnnouncementsQueryKey(),
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
    },
  });
  const activeAnnouncements = Array.isArray(announcements) ? announcements : [];

  const [isZipping, setIsZipping] = useState(false);
  const [tiktokTrim, setTiktokTrim] = useState<ClipTrimSelection>({
    enabled: false,
    startInput: "",
    endInput: "",
  });

  useEffect(() => {
    setTiktokTrim({ enabled: false, startInput: "", endInput: "" });
  }, [submittedByPlatform.tiktok]);

  const fetchMutation = useFetchTiktokVideo({
    mutation: {
      mutationFn: async ({ data }) => {
        const cached = tiktokInfoCache.get(data.url);
        if (cached) return cached;

        setTiktokFetchStatus("Fetching TikTok in background — safe to exit app…");
        let nativeError: Error | null = null;
        if (isNativeTikTokFetchAvailable()) {
          try {
            const nativeResult = await fetchTikTokInfoOnDevice(data.url, (progress) => {
              if (progress.status) setTiktokFetchStatus(progress.status);
            });
            tiktokInfoCache.set(data.url, nativeResult);
            return nativeResult;
          } catch (nativeErr) {
            if (nativeErr instanceof Error) {
              if (/cancelled|invalid tiktok url|enter a valid tiktok url/i.test(nativeErr.message)) {
                throw nativeErr;
              }
              nativeError = nativeErr;
            }
          }
        }

        const { controller, cleanup } = createLinkedAbortController(undefined, 35_000);
        try {
          const result = await raceWithStagger(
            (childSignal) => fetchTikTokFromTikwm(data.url, childSignal),
            (childSignal) => fetchTiktokVideo(data, { signal: childSignal }),
            450,
            controller.signal,
          );
          tiktokInfoCache.set(data.url, result);
          notifyWebFetchComplete("TikTok", result.title);
          return result;
        } catch (fallbackErr) {
          if (fallbackErr instanceof Error && fallbackErr.message) {
            throw fallbackErr;
          }
          if (nativeError) throw nativeError;
          throw new Error("Could not fetch this TikTok video. Please try again.");
        } finally {
          cleanup();
        }
      },
    },
  });
  const addHistoryMutation = useAddDownloadRecord();

  const handleOpenFolderPicker = async () => {
    const selected = await openDeviceStorageFolderPicker();
    if (selected) {
      await createAndSetDeviceFolder(selected);
      setFolderName(selected);
      toast({
        title: "Download Location Updated",
        description: `Folder set to: ${selected}`,
      });
    }
  };

  const selectPlatform = (nextPlatform: DownloaderPlatform) => {
    setPlatform(nextPlatform);
    setDismissedNotePlatform(null);
    setError(null);
  };

  const handleResetLink = () => {
    setUrlForPlatform(platform, "");
    setSubmittedUrlForPlatform(platform, "");
    setError(null);
    if (platform === "tiktok" && !isDownloadingInApp && !isZipping) {
      fetchMutation.reset();
      setDownloadSuccessInfo(null);
      setDownloadProgress({ percent: 0 });
    }
    urlInputRef.current?.focus();
  };

  const handleFetch = (inputUrl: string) => {
    const trimmed = extractFirstHttpUrl(inputUrl);
    if (!trimmed) return;

    if (isTwitterUrl(trimmed)) {
      setPlatform("twitter");
      setUrlForPlatform("twitter", trimmed);
      setError(null);
      setSubmittedUrlForPlatform("twitter", trimmed);
      return;
    }

    if (isPinterestUrl(trimmed)) {
      setPlatform("pinterest");
      setUrlForPlatform("pinterest", trimmed);
      setError(null);
      if (submittedByPlatform.pinterest === trimmed) {
        setNoncesByPlatform((prev) => ({ ...prev, pinterest: prev.pinterest + 1 }));
      }
      setSubmittedUrlForPlatform("pinterest", trimmed);
      return;
    }

    if (isInstagramUrl(trimmed)) {
      setPlatform("instagram");
      setUrlForPlatform("instagram", trimmed);
      setError(null);
      if (submittedByPlatform.instagram === trimmed) {
        setNoncesByPlatform((prev) => ({ ...prev, instagram: prev.instagram + 1 }));
      }
      setSubmittedUrlForPlatform("instagram", trimmed);
      return;
    }

    if (isRedditUrl(trimmed)) {
      setPlatform("reddit");
      setUrlForPlatform("reddit", trimmed);
      setError(null);
      if (submittedByPlatform.reddit === trimmed) {
        setNoncesByPlatform((prev) => ({ ...prev, reddit: prev.reddit + 1 }));
      }
      setSubmittedUrlForPlatform("reddit", trimmed);
      return;
    }

    if (isThreadsUrl(trimmed)) {
      setPlatform("threads");
      setUrlForPlatform("threads", trimmed);
      setError(null);
      if (submittedByPlatform.threads === trimmed) {
        setNoncesByPlatform((prev) => ({ ...prev, threads: prev.threads + 1 }));
      }
      setSubmittedUrlForPlatform("threads", trimmed);
      return;
    }

    if (isTeraboxUrl(trimmed)) {
      setPlatform("terabox");
      setUrlForPlatform("terabox", trimmed);
      setError(null);
      if (submittedByPlatform.terabox === trimmed) {
        setNoncesByPlatform((prev) => ({ ...prev, terabox: prev.terabox + 1 }));
      }
      setSubmittedUrlForPlatform("terabox", trimmed);
      return;
    }

    if (isSpotifyUrl(trimmed)) {
      setPlatform("spotify");
      setUrlForPlatform("spotify", trimmed);
      setError(null);
      setSubmittedUrlForPlatform("spotify", trimmed);
      return;
    }

    const isFacebookUrl = /(facebook\.com|fb\.watch)/i.test(trimmed);
    if (isYouTubeUrl(trimmed)) {
      setPlatform("youtube");
      setUrlForPlatform("youtube", trimmed);
      setError(null);
      setSubmittedUrlForPlatform("youtube", trimmed);
      return;
    }

    if (isFacebookUrl) {
      setPlatform("facebook");
      setUrlForPlatform("facebook", trimmed);
      setError(null);
      setSubmittedUrlForPlatform("facebook", trimmed);
      return;
    }

    if (fetchMutation.isPending) return;

    const now = Date.now();
    const diff = now - lastFetchTime.current;

    if (diff < 800) {
      const remaining = Math.ceil((800 - diff) / 1000);
      setCooldown(remaining);
      if (cooldownRef.current) clearInterval(cooldownRef.current);
      cooldownRef.current = setInterval(() => {
        setCooldown((c) => {
          if (c <= 1) {
            clearInterval(cooldownRef.current!);
            return 0;
          }
          return c - 1;
        });
      }, 1000);
      return;
    }

    setPlatform("tiktok");
    setUrlForPlatform("tiktok", trimmed);
    setSubmittedUrlForPlatform("tiktok", trimmed);
    lastFetchTime.current = now;
    setError(null);
    setDownloadSuccessInfo(null);

    fetchMutation.mutate(
      { data: { url: trimmed } },
      {
        onError: (e: unknown) => {
          setError(e instanceof Error ? e.message : "Failed to fetch video. Please check the URL.");
        },
      }
    );
  };

  const handleFetchRef = useRef(handleFetch);
  handleFetchRef.current = handleFetch;

  // Restore any video fetched in the background while the user exited/switched away from the app
  useEffect(() => {
    const restorePendingFetch = () => {
      const pending = consumePendingBackgroundFetch();
      if (!pending) return;

      setUrlForPlatform(pending.platform, pending.url);
      setError(null);
      setDownloadSuccessInfo(null);
      setPlatform(pending.platform);

      if (pending.platform === "tiktok") {
        if (hasValidTikTokMedia(pending.data)) {
          tiktokInfoCache.set(
            pending.url,
            pending.data as unknown as Awaited<ReturnType<typeof fetchTiktokVideo>>,
          );
        }
        setSubmittedUrlForPlatform("tiktok", pending.url);
        fetchMutation.mutate({ data: { url: pending.url } });
      } else if (pending.platform === "youtube") {
        void import("@/components/youtube-section").then(({ seedYouTubeInfoCache }) => {
          seedYouTubeInfoCache(pending.url, pending.data);
          setSubmittedUrlForPlatform("youtube", pending.url);
        });
      } else if (pending.platform === "facebook") {
        void import("@/components/facebook-section").then(({ seedFacebookInfoCache }) => {
          seedFacebookInfoCache(pending.url, pending.data);
          setSubmittedUrlForPlatform("facebook", pending.url);
        });
      } else if (pending.platform === "twitter") {
        void import("@/components/twitter-section").then(({ seedTwitterInfoCache }) => {
          seedTwitterInfoCache(pending.url, pending.data);
          setSubmittedUrlForPlatform("twitter", pending.url);
        });
      } else if (
        pending.platform === "instagram" ||
        pending.platform === "pinterest" ||
        pending.platform === "reddit" ||
        pending.platform === "threads"
      ) {
        const socialPlatform = pending.platform;
        void import("@/components/social-video-section").then(({ seedSocialInfoCache }) => {
          seedSocialInfoCache(socialPlatform, pending.url, pending.data);
          setSubmittedUrlForPlatform(socialPlatform, pending.url);
          setNoncesByPlatform((prev) => ({
            ...prev,
            [socialPlatform]: prev[socialPlatform] + 1,
          }));
        });
      } else if (pending.platform === "terabox") {
        setSubmittedUrlForPlatform("terabox", pending.url);
        setNoncesByPlatform((prev) => ({
          ...prev,
          terabox: prev.terabox + 1,
        }));
      }
    };

    restorePendingFetch();
    const onVisibility = () => {
      if (document.visibilityState === "visible") restorePendingFetch();
    };
    window.addEventListener("focus", restorePendingFetch);
    document.addEventListener("visibilitychange", onVisibility);

    const handles: Array<{ remove?: () => Promise<void> }> = [];
    if (typeof window !== "undefined" && (window as any).Capacitor?.Plugins?.App) {
      Promise.resolve(
        (window as any).Capacitor.Plugins.App.addListener(
          "appStateChange",
          (state: { isActive: boolean }) => {
            if (state?.isActive) restorePendingFetch();
          },
        ),
      )
        .then((handle) => {
          if (handle) handles.push(handle);
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener("focus", restorePendingFetch);
      document.removeEventListener("visibilitychange", onVisibility);
      handles.forEach((h) => void h.remove?.());
    };
  }, []);

  // Auto-handle shared URLs from supported platforms
  useEffect(() => {
    const processRawSharedText = (rawText: string) => {
      if (!rawText) return false;
      const match = rawText.match(/https?:\/\/[^\s<>"']+/i);
      const targetUrl = (match?.[0] ?? rawText.trim()).replace(/[),.;!?]+$/, "");
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(targetUrl);
      } catch {
        return false;
      }

      const hostname = parsedUrl.hostname.toLowerCase();
      const isTikTok = hostname === "tiktok.com" || hostname.endsWith(".tiktok.com");
      const isFacebook = hostname === "facebook.com" || hostname.endsWith(".facebook.com") || hostname === "fb.watch";
      if (
        !["http:", "https:"].includes(parsedUrl.protocol) ||
        (!isTikTok &&
          !isFacebook &&
          !isYouTubeUrl(targetUrl) &&
          !isSpotifyUrl(targetUrl) &&
          !isTwitterUrl(targetUrl) &&
          !isPinterestUrl(targetUrl) &&
          !isInstagramUrl(targetUrl) &&
          !isRedditUrl(targetUrl) &&
          !isThreadsUrl(targetUrl) &&
          !isTeraboxUrl(targetUrl))
      ) {
        return false;
      }

      const normalizedUrl = parsedUrl.toString();
      const previous = lastSharedUrl.current;
      if (previous?.url === normalizedUrl && Date.now() - previous.at < 5000) return true;
      lastSharedUrl.current = { url: normalizedUrl, at: Date.now() };
      handleFetchRef.current(normalizedUrl);
      return true;
    };

    const checkSharedPending = () => {
      let nativeText = "";
      if (typeof window !== "undefined" && (window as any).AndroidStorageBridge?.getPendingSharedText) {
        try {
          nativeText = (window as any).AndroidStorageBridge.getPendingSharedText();
        } catch (e) {
          console.error("Could not read a shared link from Android.", e);
        }
      }

      let pending = "";
      try {
        pending = localStorage.getItem("shared_pending_url") ?? "";
        if (pending) localStorage.removeItem("shared_pending_url");
      } catch (e) {
        console.error("Could not read a pending shared link.", e);
      }
      if (nativeText && processRawSharedText(nativeText)) return;
      if (pending) processRawSharedText(pending);
    };

    checkSharedPending();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") checkSharedPending();
    };

    const hasNativeShareBridge =
      typeof window !== "undefined" && Boolean((window as any).AndroidStorageBridge?.getPendingSharedText);
    const interval = hasNativeShareBridge
      ? setInterval(() => {
          if (document.visibilityState === "visible") checkSharedPending();
        }, 2500)
      : null;
    window.addEventListener("focus", checkSharedPending);
    window.addEventListener("hashchange", checkSharedPending);
    window.addEventListener("hutaotik:open-shared-link", checkSharedPending);
    document.addEventListener("visibilitychange", handleVisibility);

    const listenerHandles: Array<{ remove?: () => Promise<void> }> = [];
    if (typeof window !== "undefined" && (window as any).Capacitor?.Plugins?.App) {
      Promise.resolve(
        (window as any).Capacitor.Plugins.App.addListener("appUrlOpen", (data: { url: string }) => {
          if (data?.url) processRawSharedText(data.url);
        }),
      ).then((handle) => {
        if (handle) listenerHandles.push(handle);
      }).catch(() => {});
      Promise.resolve(
        (window as any).Capacitor.Plugins.App.addListener("appStateChange", (state: { isActive: boolean }) => {
          if (state?.isActive) checkSharedPending();
        }),
      ).then((handle) => {
        if (handle) listenerHandles.push(handle);
      }).catch(() => {});
    }

    return () => {
      if (interval !== null) clearInterval(interval);
      window.removeEventListener("focus", checkSharedPending);
      window.removeEventListener("hashchange", checkSharedPending);
      window.removeEventListener("hutaotik:open-shared-link", checkSharedPending);
      document.removeEventListener("visibilitychange", handleVisibility);
      listenerHandles.forEach((handle) => {
        void handle.remove?.();
      });
    };
  }, []);

  // Quietly detect a supported video link in the clipboard on launch or foreground resume
  useEffect(() => {
    let active = true;

    const inspectClipboard = async () => {
      const detected = await readClipboardLinkQuietly();
      if (!active) return;
      if (!detected) {
        setClipboardLink(null);
        return;
      }
      if (dismissedClipboardUrlsRef.current.has(detected.url)) {
        return;
      }
      setClipboardLink(detected);
    };

    void inspectClipboard();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void inspectClipboard();
      }
    };
    const handleFocus = () => {
      void inspectClipboard();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    const handles: Array<{ remove?: () => Promise<void> }> = [];
    if (typeof window !== "undefined" && (window as any).Capacitor?.Plugins?.App) {
      Promise.resolve(
        (window as any).Capacitor.Plugins.App.addListener(
          "appStateChange",
          (state: { isActive: boolean }) => {
            if (state?.isActive) void inspectClipboard();
          },
        ),
      )
        .then((handle) => {
          if (handle) handles.push(handle);
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
      handles.forEach((handle) => {
        void handle.remove?.();
      });
    };
  }, []);

  const showClipboardBanner =
    clipboardLink !== null &&
    clipboardLink.url !== url.trim() &&
    clipboardLink.url !== submittedUrl.trim();

  const handleAcceptClipboardLink = () => {
    if (!clipboardLink) return;
    const target = clipboardLink.url;
    dismissedClipboardUrlsRef.current.add(target);
    setClipboardLink(null);
    handleFetch(target);
  };

  const handleDismissClipboardLink = () => {
    if (!clipboardLink) return;
    dismissedClipboardUrlsRef.current.add(clipboardLink.url);
    setClipboardLink(null);
  };

  const video = fetchMutation.data;
  const isLoading = fetchMutation.isPending;
  const getVideoDownloadUrl = (qualityOption: "hd" | "normal" | "low") => {
    if (!video) return null;
    if (qualityOption === "hd") return video.downloadUrls.hd || video.downloadUrls.normal || video.downloadUrls.low || null;
    if (qualityOption === "normal") return video.downloadUrls.normal || video.downloadUrls.hd || video.downloadUrls.low || null;
    return video.downloadUrls.low || video.downloadUrls.normal || video.downloadUrls.hd || null;
  };
  const audioDownloadUrl = video?.downloadUrls.audio || null;
  const selectedDownloadUrl = quality === "audio" ? audioDownloadUrl : getVideoDownloadUrl(quality);

  useEffect(() => {
    if (!video) return;

    const hasHdDownload = Boolean(video.downloadUrls.hd);
    const hasNormalDownload = Boolean(video.downloadUrls.normal);
    const hasLowDownload = Boolean(video.downloadUrls.low);
    const hasAudioDownload = Boolean(audioDownloadUrl);
    setQuality((current) => {
      if (current === "audio") return hasAudioDownload ? "audio" : hasHdDownload || hasNormalDownload || hasLowDownload ? "hd" : "hd";
      if (current === "normal" && hasNormalDownload) return "normal";
      if (current === "low" && hasLowDownload) return "low";
      if (current === "hd" && hasHdDownload) return "hd";
      if (hasHdDownload) return "hd";
      if (hasNormalDownload) return "normal";
      if (hasLowDownload) return "low";
      return hasAudioDownload ? "audio" : "hd";
    });
  }, [video, audioDownloadUrl]);

  const handleDownloadInApp = async () => {
    if (!video) return;

    if (!folderName) {
      handleOpenFolderPicker();
      return;
    }

    const downloadUrl = selectedDownloadUrl;
    let ext = "mp4";

    if (quality === "audio") {
      ext = "mp3";
    }

    if (!downloadUrl) {
      setError(`Requested quality (${quality}) is not available for this video.`);
      return;
    }

    const trimCheck = !video.isPhoto
      ? validateClipTrimSelection(tiktokTrim, video.duration ?? undefined)
      : { valid: true, active: false, startSec: null, endSec: null, error: null };
    if (!trimCheck.valid) {
      toast({
        title: "Invalid trim timestamps",
        description: trimCheck.error || "Check your start and end time.",
        variant: "destructive",
      });
      return;
    }

    setIsDownloadingInApp(true);
    setDownloadProgress({
      percent: 0,
      status: trimCheck.active ? "Trimming TikTok clip on server…" : "Connecting to TikTok…",
    });
    setDownloadSuccessInfo(null);

    try {
      try {
        addHistoryMutation.mutate({
          data: {
            videoId: video.id,
            title: video.title,
            author: video.author,
            authorUsername: video.authorUsername,
            thumbnail: video.thumbnail,
            quality,
          },
        });
      } catch {
        /* ignore history record error if offline */
      }

      const safeTitle = (video.title || "video")
        .substring(0, 50)
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
        .trim();
      const defaultFilename = `${video.authorUsername}_${safeTitle}.${ext}`;
      const filename = resolveDownloadFilename(
        defaultFilename,
        {
          title: video.title,
          creator: video.authorUsername || video.author,
          platform: "tiktok",
          quality: quality === "audio" ? "MP3" : quality.toUpperCase(),
          id: video.id,
        },
        ext,
      );

      const proxyParams = new URLSearchParams({ url: downloadUrl, filename });
      if (trimCheck.active && trimCheck.startSec !== null) {
        proxyParams.set("startSec", String(trimCheck.startSec));
        if (trimCheck.endSec !== null) {
          proxyParams.set("endSec", String(trimCheck.endSec));
        }
      }
      const requestUrl = apiUrl(`/api/proxy-download?${proxyParams.toString()}`);
      const mimeType = quality === "audio" ? "audio/mpeg" : "video/mp4";

      const effectiveFolder = resolveSaveFolderWithSubfolder(folderName, selectedSubfolder);
      let savedSizeBytes: number | undefined;
      if (!trimCheck.active && isNativeBackgroundDownloadAvailable() && (downloadUrl.startsWith("https://") || requestUrl.startsWith("https://"))) {
        const primaryNativeUrl = downloadUrl.startsWith("https://") ? downloadUrl : requestUrl;
        const fallbackNativeUrl =
          primaryNativeUrl !== requestUrl && requestUrl.startsWith("https://")
            ? requestUrl
            : null;
        try {
          await downloadUrlInBackgroundNative({
            url: primaryNativeUrl,
            filename,
            folderName: effectiveFolder,
            title: `TikTok · ${safeTitle || video.authorUsername || "Video"}`,
            mimeType,
            onProgress: setDownloadProgress,
          });
        } catch (primaryErr) {
          if (primaryErr instanceof Error && /cancelled/i.test(primaryErr.message)) {
            throw primaryErr;
          }
          if (!fallbackNativeUrl) {
            throw primaryErr;
          }
          await downloadUrlInBackgroundNative({
            url: fallbackNativeUrl,
            filename,
            folderName: effectiveFolder,
            title: `TikTok · ${safeTitle || video.authorUsername || "Video"}`,
            mimeType,
            onProgress: setDownloadProgress,
          });
        }
      } else {
        const res = await fetch(requestUrl, { referrerPolicy: "no-referrer" });
        if (!res.ok) throw new Error("Server returned HTTP " + res.status);

        const blob = await fetchBlobWithProgress(res, setDownloadProgress, {
          startPercent: 2,
          endPercent: 88,
          status: quality === "audio" ? "Downloading TikTok audio…" : "Downloading TikTok video…",
        });
        savedSizeBytes = blob.size;
        await saveBlobToDevice(blob, filename, effectiveFolder, setDownloadProgress, {
          startPercent: 88,
          endPercent: 100,
        });
      }

      saveLocalHistoryRecord({
        title: video.title || "TikTok Video",
        author: video.author,
        authorUsername: video.authorUsername,
        thumbnail: video.thumbnail || null,
        quality,
        sourceUrl: submittedByPlatform.tiktok || urlsByPlatform.tiktok,
        downloadUrl,
        platform: "tiktok",
        filename,
        folderName,
        subfolderName: selectedSubfolder?.name,
        sizeBytes: savedSizeBytes,
      });

      setDownloadSuccessInfo({ filename, folder: effectiveFolder });
      emitMascotReaction("download_complete");

      toast({
        title: "Download Complete!",
        description: webMode
          ? `Downloaded ${filename} to your browser downloads.`
          : `Your download is complete and saved to ${storageRootLabel}/${effectiveFolder}/${filename}`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Download failed";
      toast({
        title: "Download failed",
        description: msg,
        variant: "destructive",
      });
    } finally {
      setIsDownloadingInApp(false);
      setDownloadProgress({ percent: 0 });
    }
  };

  const downloadAllPhotos = async () => {
    if (!video?.photos?.length) return;
    if (!folderName) {
      handleOpenFolderPicker();
      return;
    }

    setIsZipping(true);
    setDownloadProgress({ percent: 0, status: `Downloading 0 of ${video.photos.length} photos…` });
    setDownloadSuccessInfo(null);
    const zipTaskId = `tiktok-zip-${Date.now()}`;
    startLiveDownloadNotif(
      zipTaskId,
      `TikTok Photos (${video.photos.length} items)`,
      folderName,
    );

    try {
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      const folder = zip.folder("photos")!;

      const totalPhotos = video.photos.length;
      let completedPhotos = 0;
      let savedPhotos = 0;

      await Promise.all(
        video.photos.map(async (photoUrl, i) => {
          const filenameInZip = `photo-${String(i + 1).padStart(2, "0")}.jpg`;
          try {
            let blob: Blob | null = null;
            const proxyUrl = apiUrl(
              `/api/proxy-download?${new URLSearchParams({ url: photoUrl, filename: filenameInZip }).toString()}`,
            );
            try {
              const proxyResp = await fetch(proxyUrl, { referrerPolicy: "no-referrer" });
              if (proxyResp.ok) {
                const candidate = await proxyResp.blob();
                if (candidate.size > 0 && !candidate.type.includes("text/html") && !candidate.type.includes("application/json")) {
                  blob = candidate;
                }
              }
            } catch {
              // Fall back to direct no-referrer fetch below
            }

            if (!blob) {
              const directResp = await fetch(photoUrl, { referrerPolicy: "no-referrer" });
              if (directResp.ok) {
                const candidate = await directResp.blob();
                if (candidate.size > 0 && !candidate.type.includes("text/html")) {
                  blob = candidate;
                }
              }
            }

            if (blob) {
              folder.file(filenameInZip, blob);
              savedPhotos++;
            }
          } catch {
            /* skip failed photo */
          }
          completedPhotos++;
          const photoProgress: DownloadProgressState = {
            percent: Math.round((completedPhotos / totalPhotos) * 72),
            status: `Downloaded ${completedPhotos} of ${totalPhotos} photos…`,
          };
          setDownloadProgress(photoProgress);
          updateLiveDownloadNotif(zipTaskId, photoProgress);
        }),
      );

      if (savedPhotos === 0) {
        throw new Error("Could not download any photos from this TikTok post.");
      }

      const blob = await zip.generateAsync({ type: "blob" }, (metadata) => {
        const zipProgress: DownloadProgressState = {
          percent: 72 + Math.round((metadata.percent / 100) * 16),
          status: `Packaging ${savedPhotos} photos into ZIP…`,
        };
        setDownloadProgress(zipProgress);
        updateLiveDownloadNotif(zipTaskId, zipProgress);
      });
      const safeTitle = (video.title || "photos").replace(/[^a-z0-9\s]/gi, "").trim() || "photos";
      const filename = `${safeTitle}.zip`;

      const effectiveZipFolder = resolveSaveFolderWithSubfolder(folderName, selectedSubfolder);
      await saveBlobToDevice(blob, filename, effectiveZipFolder, (p) => {
        setDownloadProgress(p);
        updateLiveDownloadNotif(zipTaskId, p);
      }, {
        startPercent: 88,
        endPercent: 100,
      });

      saveLocalHistoryRecord({
        title: video.title || "TikTok Photos",
        author: video.author,
        authorUsername: video.authorUsername,
        thumbnail: video.photos[0] || video.thumbnail || null,
        quality: "Photos ZIP",
        sourceUrl: submittedByPlatform.tiktok || urlsByPlatform.tiktok,
        downloadUrl: null,
        platform: "tiktok",
        filename,
        folderName,
        subfolderName: selectedSubfolder?.name,
        sizeBytes: blob.size,
      });

      finishLiveDownloadNotif(zipTaskId, true, filename, effectiveZipFolder);
      setDownloadSuccessInfo({ filename, folder: effectiveZipFolder });

      toast({
        title: "ZIP Download Complete!",
        description: webMode
          ? `Downloaded ${filename} to your browser downloads.`
          : `Your download is complete and saved to ${storageRootLabel}/${effectiveZipFolder}/${filename}`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "ZIP creation failed";
      finishLiveDownloadNotif(zipTaskId, false, "photos.zip", folderName, msg);
      toast({ title: "ZIP creation failed", variant: "destructive" });
    } finally {
      setIsZipping(false);
      setDownloadProgress({ percent: 0 });
    }
  };

  const platformSelectorItems = [
    {
      id: "tiktok" as const,
      label: "TikTok",
      shortLabel: "TikTok",
      subtitle: "HD no-watermark video, photos & MP3",
      icon: <SiTiktok className="h-[18px] w-[18px] text-primary" />,
      compactIcon: <SiTiktok className="h-3.5 w-3.5 text-primary shrink-0" />,
    },
    {
      id: "facebook" as const,
      label: "Facebook",
      shortLabel: "Facebook",
      subtitle: "Reels, Watch & public video posts",
      icon: <SiFacebook className="h-[18px] w-[18px] text-blue-500" />,
      compactIcon: <SiFacebook className="h-3.5 w-3.5 text-blue-500 shrink-0" />,
    },
    {
      id: "youtube" as const,
      label: "YouTube",
      shortLabel: "YouTube",
      subtitle: "Videos, Shorts, playlists & MP3 audio",
      icon: <SiYoutube className="h-[18px] w-[18px] text-red-500" />,
      compactIcon: <SiYoutube className="h-3.5 w-3.5 text-red-500 shrink-0" />,
    },
    {
      id: "spotify" as const,
      label: "Spotify",
      shortLabel: "Spotify",
      subtitle: webMode
        ? "Tracks, albums & playlists (MP3 & ZIP)"
        : "Tracks, albums & playlists (ZIP or folder)",
      icon: <SiSpotify className="h-[18px] w-[18px] text-emerald-500" />,
      compactIcon: <SiSpotify className="h-3.5 w-3.5 text-emerald-500 shrink-0" />,
    },
    {
      id: "twitter" as const,
      label: "X / Twitter",
      shortLabel: "X / Twitter",
      subtitle: "Post videos, GIFs & clips",
      icon: <SiX className="h-4 w-4 text-foreground" />,
      compactIcon: <SiX className="h-3.5 w-3.5 text-foreground shrink-0" />,
    },
    {
      id: "pinterest" as const,
      label: "Pinterest",
      shortLabel: "Pinterest",
      subtitle: "Video pins & idea boards",
      icon: <SiPinterest className="h-[18px] w-[18px] text-red-600" />,
      compactIcon: <SiPinterest className="h-3.5 w-3.5 text-red-600 shrink-0" />,
    },
    {
      id: "instagram" as const,
      label: "Instagram",
      shortLabel: "Instagram",
      subtitle: "Reels, clips & public posts",
      icon: <SiInstagram className="h-[18px] w-[18px] text-pink-500" />,
      compactIcon: <SiInstagram className="h-3.5 w-3.5 text-pink-500 shrink-0" />,
    },
    {
      id: "reddit" as const,
      label: "Reddit",
      shortLabel: "Reddit",
      subtitle: "Videos with audio, GIFs & images",
      icon: <SiReddit className="h-[18px] w-[18px] text-orange-500" />,
      compactIcon: <SiReddit className="h-3.5 w-3.5 text-orange-500 shrink-0" />,
    },
    {
      id: "threads" as const,
      label: "Threads",
      shortLabel: "Threads",
      subtitle: "Public videos & photo posts",
      icon: <SiThreads className="h-[18px] w-[18px] text-foreground" />,
      compactIcon: <SiThreads className="h-3.5 w-3.5 text-foreground shrink-0" />,
    },
    {
      id: "terabox" as const,
      label: "TeraBox",
      shortLabel: "TeraBox",
      subtitle: "Videos, APKs, ZIPs, PDFs & shared files",
      icon: <HardDrive className="h-[18px] w-[18px] text-sky-500" />,
      compactIcon: <HardDrive className="h-3.5 w-3.5 text-sky-500 shrink-0" />,
    },
  ] as const;

  const downloadLocationInnerCard = !webMode ? (
    <div
      data-testid="home-download-location-card"
      className="relative bg-card rounded-2xl border border-border p-4 sm:p-5 space-y-3 shadow-sm"
    >
      <div className={pcMode ? "flex flex-col gap-3" : "flex items-center justify-between gap-3"}>
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-xl bg-secondary/70 flex items-center justify-center shrink-0">
            <FolderCheck className="w-4 h-4 text-primary" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground font-medium">
              Save location · <span className="text-foreground/80">Active</span>
            </p>
            <p className="text-sm font-semibold text-foreground flex items-center gap-1.5 mt-0.5 min-w-0">
              <span className="truncate">{storageRootLabel}/{folderName || "Taotik Downloads"}</span>
            </p>
          </div>
        </div>
        <div className={pcMode ? "flex items-center gap-2 flex-wrap" : "flex items-center gap-2 shrink-0"}>
          {!isSimple && (
            <CompanionMascot
              pose="thinking"
              variant="inline"
              slot="home-folder"
              className="shrink-0"
            />
          )}
          <div className={pcMode ? "hidden sm:flex items-center gap-2 flex-wrap flex-1" : "hidden sm:flex items-center gap-2 shrink-0"}>
            <Button
              type="button"
              onClick={handleOpenFolderPicker}
              variant="outline"
              size="sm"
              className="h-9 px-3.5 rounded-lg border-border/70 bg-background/50 text-foreground hover:bg-secondary/80 font-medium text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FolderPlus className="w-3.5 h-3.5 shrink-0 text-primary" />
              <span>Change Folder</span>
            </Button>
            {canOpenNativePcFolder && (
              <Button
                type="button"
                data-testid="home-open-pc-folder-btn"
                onClick={() => openPcDownloadsFolder()}
                variant="outline"
                size="sm"
                className="h-9 px-3 rounded-lg border-border/70 bg-background/50 text-foreground hover:bg-secondary/80 font-medium text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5 shrink-0 text-primary" />
                <span>Open</span>
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className={canOpenNativePcFolder ? "grid grid-cols-2 gap-2 sm:hidden" : "sm:hidden"}>
        <Button
          type="button"
          onClick={handleOpenFolderPicker}
          variant="outline"
          className="w-full max-w-full overflow-hidden h-10 px-3.5 rounded-lg border-border/70 bg-background/50 text-foreground hover:bg-secondary/80 font-medium text-xs flex items-center justify-center gap-2 cursor-pointer"
        >
          <FolderPlus className="w-4 h-4 shrink-0 text-primary" />
          <span className="min-w-0 truncate">Change Folder</span>
        </Button>
        {canOpenNativePcFolder && (
          <Button
            type="button"
            data-testid="home-open-pc-folder-btn"
            onClick={() => openPcDownloadsFolder()}
            variant="outline"
            className="w-full max-w-full overflow-hidden h-10 px-3 rounded-lg border-border/70 bg-background/50 text-foreground hover:bg-secondary/80 font-medium text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <FolderOpen className="w-4 h-4 shrink-0 text-primary" />
            <span className="min-w-0 truncate">Open Folder</span>
          </Button>
        )}
      </div>
    </div>
  ) : null;

  const announcementsSection =
    activeAnnouncements.length > 0 ? (
      <div data-testid="home-announcements-section" className="space-y-2.5">
        <p className="text-xs font-semibold text-muted-foreground px-0.5">
          Announcements
        </p>
        {activeAnnouncements.map((ann) => (
          <div
            key={ann.id}
            className={`rounded-2xl border p-4 flex items-start gap-3 ${
              ann.colorType === "info"
                ? "bg-primary/8 border-primary/25"
                : ann.colorType === "warning"
                  ? "bg-destructive/8 border-destructive/25"
                  : "bg-blue-500/8 border-blue-500/25"
            }`}
          >
            <Info
              className={`w-4 h-4 mt-0.5 shrink-0 ${
                ann.colorType === "info"
                  ? "text-primary"
                  : ann.colorType === "warning"
                    ? "text-destructive"
                    : "text-blue-400"
              }`}
            />
            <div>
              <p className="text-xs font-bold uppercase tracking-wide mb-1 text-foreground/80">
                Admin Announcement
              </p>
              <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
                {ann.content.split(/(https:\/\/[^\s<>()]+)/g).map((part, index) => {
                  if (!part.startsWith("https://")) return part;
                  try {
                    const parsed = new URL(part);
                    if (parsed.protocol !== "https:") return part;
                    return (
                      <a
                        key={index}
                        href={parsed.toString()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="break-all underline underline-offset-2"
                      >
                        {part}
                      </a>
                    );
                  } catch {
                    return part;
                  }
                })}
              </p>
            </div>
          </div>
        ))}
      </div>
    ) : null;

  const lobbyGooeyReveal =
    downloadLocationInnerCard || announcementsSection ? (
      isSimple ? (
        <div className="space-y-3" data-testid="simple-download-location">
          {downloadLocationInnerCard}
          {announcementsSection}
        </div>
      ) : (
        <GooeyPlusReveal
          ariaLabel="Toggle download location and announcements"
          testId="home-location-reveal"
        >
          <div className="space-y-3" data-testid="home-location-section">
            {downloadLocationInnerCard}
            {announcementsSection}
          </div>
        </GooeyPlusReveal>
      )
    ) : null;

  return (
    <div className={pcMode ? "grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 lg:items-start" : "space-y-5"}>
      <div className={pcMode ? "lg:col-span-8 space-y-5 min-w-0" : "space-y-4 sm:space-y-5"}>

      {/* ── LIVE LOBBY POLL BUTTON (auto-appears when an active poll is detected) ── */}
      {!isSimple && <LobbyPollWidget />}

      {/* ── PASTE LINK / SECTION SELECTOR card ─────────────────────────── */}
      <div className={isSimple ? "bg-card rounded-xl border border-border p-5 space-y-4" : "bg-card rounded-2xl border border-border p-4 sm:p-5 space-y-3.5 shadow-sm"}>
        <p key={platform} className="text-sm font-semibold text-foreground flex items-center gap-2">
          {platform === "facebook" ? (
            <SiFacebook className="w-3.5 h-3.5 text-blue-500" />
          ) : platform === "youtube" ? (
            <SiYoutube className="w-3.5 h-3.5 text-red-500" />
          ) : platform === "spotify" ? (
            <SiSpotify className="w-3.5 h-3.5 text-emerald-500" />
          ) : platform === "twitter" ? (
            <SiX className="w-3.5 h-3.5" />
          ) : platform === "pinterest" ? (
            <SiPinterest className="w-3.5 h-3.5 text-red-600" />
          ) : platform === "instagram" ? (
            <SiInstagram className="w-3.5 h-3.5 text-pink-600" />
          ) : platform === "reddit" ? (
            <SiReddit className="w-3.5 h-3.5 text-orange-500" />
          ) : platform === "threads" ? (
            <SiThreads className="w-3.5 h-3.5 text-foreground" />
          ) : platform === "terabox" ? (
            <HardDrive className="w-3.5 h-3.5 text-sky-500" />
          ) : (
            <SiTiktok className="w-3.5 h-3.5 text-primary" />
          )}
          <span className="truncate">
            {platform === "facebook"
              ? "Facebook Downloader"
              : platform === "youtube"
                ? "YouTube & Playlist Downloader"
                : platform === "spotify"
                  ? "Spotify Downloader"
                  : platform === "twitter"
                    ? "X / Twitter Downloader"
                    : platform === "pinterest"
                      ? "Pinterest Video Downloader"
                      : platform === "instagram"
                        ? "Instagram Video Downloader"
                        : platform === "reddit"
                          ? "Reddit Media Downloader"
                          : platform === "threads"
                            ? "Threads Media Downloader"
                            : platform === "terabox"
                              ? "TeraBox File & Video Downloader"
                              : "TikTok Downloader"}
          </span>
          {selectedPlatformNotice && (
            <span
              data-testid={`platform-header-notice-${platform}`}
              className="ml-auto inline-flex max-w-[55%] items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-400"
            >
              <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
              <span className="truncate">{selectedPlatformNotice}</span>
            </span>
          )}
        </p>

        {/* Desktop 1-click platform switcher grid (HutaoTik PC only, lg+) */}
        {pcMode && (
        <div
          data-testid="desktop-platform-grid"
          role="tablist"
          aria-label="Choose downloader platform"
          className="hidden lg:grid lg:grid-cols-5 gap-1.5"
        >
          {platformSelectorItems.map((item) => {
            const isSelected = platform === item.id;
            const itemNotice = getUnavailableDownloaderNotice(
              publicSettings?.unavailableDownloaders,
              item.id,
            );
            const itemHasNote = Boolean(
              getActiveDownloaderNote(publicSettings?.downloaderNotes, item.id),
            );
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                data-testid={`desktop-platform-${item.id}`}
                title={itemNotice ? `${item.label} (${itemNotice})` : item.subtitle}
                onClick={() => selectPlatform(item.id)}
                className={`relative flex h-9 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap min-w-0 ${
                  isSelected
                    ? itemNotice
                      ? "border-rose-500/55 bg-rose-500/15 text-foreground shadow-sm"
                      : "border-primary/50 bg-primary/14 text-foreground shadow-sm"
                    : itemNotice
                      ? "border-rose-500/25 bg-rose-500/[0.06] text-muted-foreground hover:border-rose-500/45 hover:text-foreground"
                      : "border-border/70 bg-secondary/40 text-muted-foreground hover:border-primary/35 hover:bg-secondary/75 hover:text-foreground"
                }`}
              >
                {item.compactIcon}
                <span className="truncate">{item.shortLabel}</span>
                {itemNotice && (
                  <AlertTriangle className="h-3 w-3 shrink-0 text-rose-400" aria-hidden="true" />
                )}
                {!itemNotice && itemHasNote && (
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-sky-400 shrink-0"
                  />
                )}
              </button>
            );
          })}
        </div>
        )}

        {/* Platform dropdown (always shown on Android & Web; < lg only on HutaoTik PC) */}
        <div className={pcMode ? "lg:hidden" : undefined}>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              aria-label={`Selected platform: ${platform}${selectedPlatformNotice ? ` (${selectedPlatformNotice})` : ""}. Choose another downloader`}
              className={`group w-full h-11 justify-between rounded-xl px-3.5 text-sm font-semibold text-foreground cursor-pointer ${
                selectedPlatformNotice
                  ? "border-rose-500/45 bg-rose-500/[0.08] hover:border-rose-500/60 hover:bg-rose-500/[0.12]"
                  : "border-border/80 bg-secondary/55 hover:border-primary/45 hover:bg-secondary"
              }`}
            >
              <span className="inline-flex min-w-0 items-center gap-2.5">
                <span key={platform} className="social-icon-select-pop shrink-0">
                  {platform === "facebook" ? (
                    <SiFacebook className="h-4 w-4 text-blue-500 transition-transform duration-200 group-hover:scale-110" />
                  ) : platform === "youtube" ? (
                    <SiYoutube className="h-4 w-4 text-red-500 transition-transform duration-200 group-hover:scale-110" />
                  ) : platform === "spotify" ? (
                    <SiSpotify className="h-4 w-4 text-emerald-500 transition-transform duration-200 group-hover:scale-110" />
                  ) : platform === "twitter" ? (
                    <SiX className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />
                  ) : platform === "pinterest" ? (
                    <SiPinterest className="h-4 w-4 text-red-600 transition-transform duration-200 group-hover:scale-110" />
                  ) : platform === "instagram" ? (
                    <SiInstagram className="h-4 w-4 text-pink-600 transition-transform duration-200 group-hover:scale-110" />
                  ) : platform === "reddit" ? (
                    <SiReddit className="h-4 w-4 text-orange-500 transition-transform duration-200 group-hover:scale-110" />
                  ) : platform === "threads" ? (
                    <SiThreads className="h-4 w-4 text-foreground transition-transform duration-200 group-hover:scale-110" />
                  ) : platform === "terabox" ? (
                    <HardDrive className="h-4 w-4 text-sky-500 transition-transform duration-200 group-hover:scale-110" />
                  ) : (
                    <SiTiktok className="h-4 w-4 text-primary transition-transform duration-200 group-hover:scale-110" />
                  )}
                </span>
                <span className="shrink-0">
                  {platform === "facebook"
                    ? "Facebook"
                    : platform === "youtube"
                      ? "YouTube"
                      : platform === "spotify"
                        ? "Spotify"
                        : platform === "twitter"
                          ? "X / Twitter"
                          : platform === "pinterest"
                            ? "Pinterest"
                            : platform === "instagram"
                              ? "Instagram"
                              : platform === "reddit"
                                ? "Reddit"
                                : platform === "threads"
                                  ? "Threads"
                                  : platform === "terabox"
                                    ? "TeraBox"
                                    : "TikTok"}
                </span>
                {selectedPlatformNotice && (
                  <span
                    data-testid={`platform-trigger-notice-${platform}`}
                    className="inline-flex min-w-0 items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-400"
                  >
                    <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                    <span className="truncate">{selectedPlatformNotice}</span>
                  </span>
                )}
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-[var(--spring-bounce)] group-data-[state=open]:rotate-180 group-data-[state=open]:text-primary" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            data-scroll-reveal-root=""
            className="w-[var(--radix-dropdown-menu-trigger-width)] max-h-[65vh] overflow-y-auto space-y-0.5 p-1.5"
          >
            <DropdownMenuLabel className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Choose downloader
            </DropdownMenuLabel>
            {platformSelectorItems.map((item, idx) => {
              const isSelected = platform === item.id;
              const itemNotice = getUnavailableDownloaderNotice(
                publicSettings?.unavailableDownloaders,
                item.id,
              );
              const itemHasNote = Boolean(
                getActiveDownloaderNote(publicSettings?.downloaderNotes, item.id),
              );
              return (
                <DropdownMenuItem
                  key={item.id}
                  data-scroll-reveal=""
                  onSelect={() => selectPlatform(item.id)}
                  aria-selected={isSelected}
                  className={`flex min-h-[44px] items-center justify-between gap-3 rounded-xl px-3 py-2 ${
                    itemNotice
                      ? isSelected
                        ? "bg-rose-500/15 font-semibold"
                        : "bg-rose-500/[0.06]"
                      : isSelected
                        ? "bg-primary/14 font-semibold"
                        : ""
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0 flex-1">
                    <span
                      className={`social-icon-cascade relative flex h-5 w-5 shrink-0 items-center justify-center ${
                        itemNotice ? "opacity-80" : ""
                      }`}
                      style={{ "--social-index": idx } as CSSProperties}
                      aria-hidden="true"
                    >
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold leading-tight text-foreground">
                          {item.label}
                        </span>
                        {itemNotice && (
                          <span
                            data-testid={`platform-item-notice-${item.id}`}
                            className="inline-flex max-w-full items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/15 px-1.5 py-0.5 text-[9.5px] font-bold leading-none text-rose-400"
                          >
                            <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">{itemNotice}</span>
                          </span>
                        )}
                        {itemHasNote && (
                          <span
                            data-testid={`platform-item-note-badge-${item.id}`}
                            className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/15 px-1.5 py-0.5 text-[9.5px] font-bold leading-none text-sky-400"
                          >
                            <Info className="h-2.5 w-2.5 shrink-0" />
                            <span>Note</span>
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] leading-tight text-muted-foreground">
                        {item.subtitle}
                      </span>
                    </span>
                  </span>
                  {isSelected && (
                    <Check className="h-4 w-4 shrink-0 text-primary" />
                  )}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
        </div>

        {selectedPlatformNotice && (
          <div
            data-testid={`platform-unavailable-banner-${platform}`}
            className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
            <p className="leading-snug">
              <span className="font-bold text-rose-300">{selectedPlatformNotice}</span>
              {" — "}Admin flagged this downloader as having issues right now. Downloads may fail until it is fixed.
            </p>
          </div>
        )}

        {selectedPlatformNote && dismissedNotePlatform !== platform && (
          <div
            key={`platform-note-${platform}`}
            data-testid={`platform-note-banner-${platform}`}
            role="note"
            aria-label={`${selectedPlatformMeta?.label ?? "Downloader"} download note`}
            className="animate-bounce-pop flex items-start gap-2.5 rounded-xl border border-sky-500/35 bg-sky-500/[0.08] px-3 py-2.5 text-xs"
          >
            <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
              <Info className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-[11px] font-bold tracking-tight text-sky-300">
                {selectedPlatformMeta?.label ?? "Downloader"} Note
              </p>
              <p className="whitespace-pre-line text-xs leading-relaxed text-foreground/90">
                {selectedPlatformNote}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDismissedNotePlatform(platform)}
              aria-label={`Dismiss ${selectedPlatformMeta?.label ?? "downloader"} note`}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-background/60 hover:text-foreground transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {showClipboardBanner && clipboardLink && (
          <div
            data-testid="clipboard-banner"
            className="animate-bounce-pop flex items-center gap-2.5 rounded-xl border border-primary/40 bg-primary/10 px-3 py-2.5 shadow-sm"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/20 text-primary">
              <ClipboardCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold text-foreground leading-tight">
                Copied {clipboardLink.label} link detected
              </p>
              <p className="truncate text-[10px] text-muted-foreground mt-0.5">
                {clipboardLink.url}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={handleAcceptClipboardLink}
              className="h-8 shrink-0 rounded-lg bg-primary px-2.5 text-[11px] font-bold text-primary-foreground hover:bg-primary/90 active:scale-95 transition-transform cursor-pointer"
            >
              Paste &amp; Fetch
            </Button>
            <button
              type="button"
              onClick={handleDismissClipboardLink}
              aria-label="Dismiss detected clipboard link"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-background/60 hover:text-foreground transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="flex gap-2.5 pt-1">
          <div className="relative flex-1 min-w-0">
            <Link2 className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            <Input
              ref={urlInputRef}
              data-testid="input-url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleFetch(url)}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData("text");
                if (pasted) {
                  e.preventDefault();
                  const cleaned = extractFirstHttpUrl(pasted);
                  if (!cleaned) {
                    setUrl(pasted.trim());
                  }
                  setTimeout(() => handleFetch(pasted), 0);
                }
              }}
              placeholder={
                platform === "facebook"
                  ? "Paste a Facebook video, Reel, or fb.watch link…"
                  : platform === "youtube"
                    ? "Paste a YouTube video, Shorts, or playlist link…"
                    : platform === "spotify"
                      ? "Paste a Spotify track, album, or playlist link…"
                      : platform === "twitter"
                        ? "Paste a public X or Twitter video link…"
                        : platform === "pinterest"
                          ? "Paste a Pinterest video or Pin link…"
                          : platform === "instagram"
                            ? "Paste an Instagram Reel or post link…"
                            : platform === "reddit"
                              ? "Paste a Reddit post, v.redd.it, or redd.it link…"
                              : platform === "threads"
                                ? "Paste a public Threads post link…"
                                : platform === "terabox"
                                  ? "Paste a TeraBox share link (video, APK, ZIP, file)…"
                                  : "Paste any TikTok video or photo link..."
              }
              className="pl-10 pr-9 h-11 bg-background/70 border-border rounded-full text-sm placeholder:text-muted-foreground/75 focus-visible:ring-1 focus-visible:ring-primary focus-visible:border-primary/60 transition-colors"
            />
            {url.length > 0 && (
              <button
                type="button"
                onClick={handleResetLink}
                aria-label="Clear pasted link"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <Button
            data-testid="button-fetch"
            type="button"
            onClick={() => handleFetch(url)}
            disabled={platform === "tiktok" && (isLoading || cooldown > 0)}
            className={`h-11 px-5 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 shrink-0 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition-all ${
              isSimple ? "" : "shadow-[0_4px_18px_hsl(var(--primary)/0.38)]"
            }`}
          >
            {platform === "tiktok" && isLoading ? (
              <Loader2 className="w-4 h-4 animate-spin text-primary-foreground" />
            ) : platform === "tiktok" && cooldown > 0 ? (
              <span className="text-xs font-bold text-primary-foreground tabular-nums">{cooldown}s</span>
            ) : (
              <>
                <CloudDownload className="w-4 h-4 text-primary-foreground" />
                <span>Fetch</span>
              </>
            )}
          </Button>
        </div>

        <DuplicateDownloadBadge url={url || submittedUrl} />

        <div className="flex items-center justify-between gap-2">
          <Button
            data-testid="button-toggle-batch-queue"
            type="button"
            variant={batchQueueOpen ? "default" : "outline"}
            size="sm"
            onClick={() => setBatchQueueOpen((prev) => !prev)}
            className={`min-h-[38px] sm:h-9 rounded-full px-3.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
              batchQueueOpen
                ? "bg-primary text-primary-foreground shadow-sm"
                : "border-border bg-background/60 text-foreground/85 hover:border-primary/50 hover:text-foreground"
            }`}
          >
            <ListPlus className="w-3.5 h-3.5" />
            <span className="tabular-nums">
              {batchQueueItems.length > 0
                ? `Batch Queue (${batchQueueItems.length})`
                : "Batch Queue"}
            </span>
          </Button>

          <Button
            data-testid="button-reset-link"
            type="button"
            variant="outline"
            size="sm"
            onClick={handleResetLink}
            disabled={!url && !submittedUrl && !error && !(platform === "tiktok" && video)}
            className="min-h-[38px] sm:h-9 rounded-full border-border bg-background/60 px-3.5 text-xs font-semibold text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Link</span>
          </Button>
        </div>

        {error && (
          <div className="animate-error-shake flex items-start gap-2.5 bg-destructive/10 border border-destructive/30 rounded-xl px-3 py-2.5 mt-1">
            <AlertCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
            <p className="text-sm text-destructive leading-snug">{error}</p>
          </div>
        )}
      </div>

      {batchQueueOpen && (
        <Suspense fallback={<SectionChunkFallback />}>
          <BatchQueuePanel
            items={batchQueueItems}
            onItemsChange={setBatchQueueItems}
            folderName={folderName}
            onOpenFolderPicker={() => void handleOpenFolderPicker()}
            onLoadLink={(linkUrl) => {
              setBatchQueueOpen(false);
              handleFetch(linkUrl);
            }}
            onClose={() => setBatchQueueOpen(false)}
          />
        </Suspense>
      )}

      {/* Right-aligned circular Gooey Plus Reveal containing Download Location & Announcements */}
      {!pcMode && lobbyGooeyReveal}

      {/* ── Feature section renderer (mounted sections stay alive across platform switches) ── */}
      {/(facebook\.com|fb\.watch)/i.test(submittedByPlatform.facebook) && (
        <div
          data-testid="keepalive-section-facebook"
          hidden={platform !== "facebook"}
          aria-hidden={platform !== "facebook"}
          className={platform === "facebook" ? undefined : "hidden"}
        >
          <Suspense fallback={<SectionChunkFallback />}>
            <FacebookSection
              url={submittedByPlatform.facebook}
              folderName={folderName}
              onOpenFolderPicker={handleOpenFolderPicker}
            />
          </Suspense>
        </div>
      )}
      {platform === "facebook" && !/(facebook\.com|fb\.watch)/i.test(submittedByPlatform.facebook) && (
        <div key="fb-hint" className="animate-bounce-pop bg-card rounded-2xl border border-border p-4 flex items-start gap-3 shadow-sm" style={{ animationDelay: "120ms" }}>
          <div className="w-9 h-9 rounded-xl bg-blue-500/10 flex items-center justify-center shrink-0">
            <SiFacebook className="w-4 h-4 text-blue-500" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground leading-tight">Copy Facebook Link</p>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Paste a public Facebook video or Reel link, including fb.watch links, to see download options.
            </p>
          </div>
        </div>
      )}

      {/(youtube\.com|youtu\.be)/i.test(submittedByPlatform.youtube) && (
        <div
          data-testid="keepalive-section-youtube"
          hidden={platform !== "youtube"}
          aria-hidden={platform !== "youtube"}
          className={platform === "youtube" ? undefined : "hidden"}
        >
          <Suspense fallback={<SectionChunkFallback />}>
            <YoutubeSection
              url={submittedByPlatform.youtube}
              folderName={folderName}
              onOpenFolderPicker={handleOpenFolderPicker}
            />
          </Suspense>
        </div>
      )}
      {platform === "youtube" && !/(youtube\.com|youtu\.be)/i.test(submittedByPlatform.youtube) && (
        <div key="yt-hint" className="animate-bounce-pop bg-card rounded-2xl border border-border p-4 flex items-start gap-3 shadow-sm" style={{ animationDelay: "120ms" }}>
          <div className="w-9 h-9 rounded-xl bg-red-500/10 flex items-center justify-center shrink-0">
            <SiYoutube className="w-4 h-4 text-red-500" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground leading-tight">Paste a YouTube Video or Playlist Link</p>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Download single videos in HD/MP3 or load an entire playlist to pick individual tracks and save as a ZIP or new folder.
            </p>
          </div>
        </div>
      )}

      {isSpotifyUrl(submittedByPlatform.spotify) && (
        <div
          data-testid="keepalive-section-spotify"
          hidden={platform !== "spotify"}
          aria-hidden={platform !== "spotify"}
          className={platform === "spotify" ? undefined : "hidden"}
        >
          <Suspense fallback={<SectionChunkFallback />}>
            <SpotifySection
              url={submittedByPlatform.spotify}
              folderName={folderName}
              onOpenFolderPicker={handleOpenFolderPicker}
            />
          </Suspense>
        </div>
      )}
      {platform === "spotify" && !isSpotifyUrl(submittedByPlatform.spotify) && (
        <div key="sp-hint" className="animate-bounce-pop bg-card rounded-2xl border border-border p-4 flex items-start gap-3 shadow-sm" style={{ animationDelay: "120ms" }}>
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 flex items-center justify-center shrink-0">
            <SiSpotify className="w-4 h-4 text-emerald-500" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground leading-tight">Paste a Spotify Song, Album, or Playlist Link</p>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Pick all songs or individual tracks from any public Spotify playlist or album, then save them in a ZIP archive or a newly created folder.
            </p>
          </div>
        </div>
      )}

      {isTwitterUrl(submittedByPlatform.twitter) && (
        <div
          data-testid="keepalive-section-twitter"
          hidden={platform !== "twitter"}
          aria-hidden={platform !== "twitter"}
          className={platform === "twitter" ? undefined : "hidden"}
        >
          <Suspense fallback={<SectionChunkFallback />}>
            <TwitterSection
              url={submittedByPlatform.twitter}
              folderName={folderName}
              onOpenFolderPicker={handleOpenFolderPicker}
            />
          </Suspense>
        </div>
      )}
      {platform === "twitter" && !isTwitterUrl(submittedByPlatform.twitter) && (
        <div key="tw-hint" className="animate-bounce-pop bg-card rounded-2xl border border-border p-4 flex items-start gap-3 shadow-sm" style={{ animationDelay: "120ms" }}>
          <div className="w-9 h-9 rounded-xl bg-foreground/10 flex items-center justify-center shrink-0">
            <SiX className="w-4 h-4 text-foreground" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground leading-tight">Paste an X / Twitter Video Link</p>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Paste a public post link containing a video to see available download quality options.
            </p>
          </div>
        </div>
      )}

      {isPinterestUrl(submittedByPlatform.pinterest) && (
        <div
          data-testid="keepalive-section-pinterest"
          hidden={platform !== "pinterest"}
          aria-hidden={platform !== "pinterest"}
          className={platform === "pinterest" ? undefined : "hidden"}
        >
          <Suspense fallback={<SectionChunkFallback />}>
            <SocialVideoSection
              key={`pinterest:${submittedByPlatform.pinterest}:${noncesByPlatform.pinterest}`}
              platform="pinterest"
              url={submittedByPlatform.pinterest}
              folderName={folderName}
              onOpenFolderPicker={handleOpenFolderPicker}
            />
          </Suspense>
        </div>
      )}
      {platform === "pinterest" && !isPinterestUrl(submittedByPlatform.pinterest) && (
        <div key="pin-hint" className="animate-bounce-pop bg-card rounded-2xl border border-border p-4 flex items-start gap-3 shadow-sm" style={{ animationDelay: "120ms" }}>
          <div className="w-9 h-9 rounded-xl bg-red-600/10 flex items-center justify-center shrink-0">
            <SiPinterest className="w-4 h-4 text-red-600" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground leading-tight">Paste a Pinterest Video Link</p>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Paste a public Pinterest Pin or pin.it link to download its highest available video quality.
            </p>
          </div>
        </div>
      )}

      {isInstagramUrl(submittedByPlatform.instagram) && (
        <div
          data-testid="keepalive-section-instagram"
          hidden={platform !== "instagram"}
          aria-hidden={platform !== "instagram"}
          className={platform === "instagram" ? undefined : "hidden"}
        >
          <Suspense fallback={<SectionChunkFallback />}>
            <SocialVideoSection
              key={`instagram:${submittedByPlatform.instagram}:${noncesByPlatform.instagram}`}
              platform="instagram"
              url={submittedByPlatform.instagram}
              folderName={folderName}
              onOpenFolderPicker={handleOpenFolderPicker}
            />
          </Suspense>
        </div>
      )}
      {platform === "instagram" && !isInstagramUrl(submittedByPlatform.instagram) && (
        <div key="ig-hint" className="animate-bounce-pop bg-card rounded-2xl border border-border p-4 flex items-start gap-3 shadow-sm" style={{ animationDelay: "120ms" }}>
          <div className="w-9 h-9 rounded-xl bg-pink-600/10 flex items-center justify-center shrink-0">
            <SiInstagram className="w-4 h-4 text-pink-600" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground leading-tight">Paste an Instagram Video Link</p>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Paste a public Instagram Reel or video post to download its highest available quality.
            </p>
          </div>
        </div>
      )}

      {isRedditUrl(submittedByPlatform.reddit) && (
        <div
          data-testid="keepalive-section-reddit"
          hidden={platform !== "reddit"}
          aria-hidden={platform !== "reddit"}
          className={platform === "reddit" ? undefined : "hidden"}
        >
          <Suspense fallback={<SectionChunkFallback />}>
            <SocialVideoSection
              key={`reddit:${submittedByPlatform.reddit}:${noncesByPlatform.reddit}`}
              platform="reddit"
              url={submittedByPlatform.reddit}
              folderName={folderName}
              onOpenFolderPicker={handleOpenFolderPicker}
            />
          </Suspense>
        </div>
      )}
      {platform === "reddit" && !isRedditUrl(submittedByPlatform.reddit) && (
        <div key="rd-hint" className="animate-bounce-pop bg-card rounded-2xl border border-border p-4 flex items-start gap-3 shadow-sm" style={{ animationDelay: "120ms" }}>
          <div className="w-9 h-9 rounded-xl bg-orange-500/10 flex items-center justify-center shrink-0">
            <SiReddit className="w-4 h-4 text-orange-500" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground leading-tight">Paste a Reddit Post Link</p>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Paste any public Reddit video, GIF, or image link (including /s/ share links and redd.it) to save it with audio.
            </p>
          </div>
        </div>
      )}

      {isThreadsUrl(submittedByPlatform.threads) && (
        <div
          data-testid="keepalive-section-threads"
          hidden={platform !== "threads"}
          aria-hidden={platform !== "threads"}
          className={platform === "threads" ? undefined : "hidden"}
        >
          <Suspense fallback={<SectionChunkFallback />}>
            <SocialVideoSection
              key={`threads:${submittedByPlatform.threads}:${noncesByPlatform.threads}`}
              platform="threads"
              url={submittedByPlatform.threads}
              folderName={folderName}
              onOpenFolderPicker={handleOpenFolderPicker}
            />
          </Suspense>
        </div>
      )}
      {platform === "threads" && !isThreadsUrl(submittedByPlatform.threads) && (
        <div key="th-hint" className="animate-bounce-pop bg-card rounded-2xl border border-border p-4 flex items-start gap-3 shadow-sm" style={{ animationDelay: "120ms" }}>
          <div className="w-9 h-9 rounded-xl bg-foreground/10 flex items-center justify-center shrink-0">
            <SiThreads className="w-4 h-4 text-foreground" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground leading-tight">Paste a Threads Post Link</p>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Paste a public threads.net or threads.com post link to save its video or original image.
            </p>
          </div>
        </div>
      )}

      {isTeraboxUrl(submittedByPlatform.terabox) && (
        <div
          data-testid="keepalive-section-terabox"
          hidden={platform !== "terabox"}
          aria-hidden={platform !== "terabox"}
          className={platform === "terabox" ? undefined : "hidden"}
        >
          <Suspense fallback={<SectionChunkFallback />}>
            <TeraboxSection
              key={`terabox:${submittedByPlatform.terabox}:${noncesByPlatform.terabox}`}
              url={submittedByPlatform.terabox}
              folderName={folderName}
              onOpenFolderPicker={handleOpenFolderPicker}
            />
          </Suspense>
        </div>
      )}
      {platform === "terabox" && !isTeraboxUrl(submittedByPlatform.terabox) && (
        <div key="tb-hint" className="animate-bounce-pop bg-card rounded-2xl border border-border p-4 flex items-start gap-3 shadow-sm" style={{ animationDelay: "120ms" }}>
          <div className="w-9 h-9 rounded-xl bg-sky-500/10 flex items-center justify-center shrink-0">
            <HardDrive className="w-4 h-4 text-sky-500" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground leading-tight">Paste a TeraBox Share Link</p>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Supports TeraBox videos, Android APKs, ZIP archives, PDFs, and multi-file shares while keeping the original file extension.
            </p>
          </div>
        </div>
      )}

      <div
        data-testid="keepalive-section-tiktok"
        hidden={platform !== "tiktok"}
        aria-hidden={platform !== "tiktok"}
        className={platform === "tiktok" ? "space-y-4" : "hidden"}
      >
        <>
          {/* Loading skeleton */}
          {isLoading && (
            <div className="bg-card rounded-2xl border border-border p-4 space-y-3">
              <div className="flex gap-4">
                <Skeleton className="w-28 shrink-0 aspect-[9/16] rounded-xl bg-secondary/60" />
                <div className="flex-1 space-y-3 pt-1">
                  <Skeleton className="h-4 w-3/4 bg-secondary/60 rounded-lg" />
                  <div className="flex items-center gap-2">
                    <Skeleton className="w-8 h-8 rounded-full bg-secondary/60" />
                    <Skeleton className="h-3 w-24 bg-secondary/60 rounded-lg" />
                  </div>
                  <Skeleton className="h-16 w-full bg-secondary/60 rounded-lg" />
                  <div className="flex gap-2">
                    {[1, 2, 3].map((i) => (
                      <Skeleton key={i} className="h-8 w-16 bg-secondary/60 rounded-full" />
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-primary shrink-0" />
                <span className="truncate">{tiktokFetchStatus} · You can leave the app &amp; we&apos;ll notify you when ready.</span>
              </div>
            </div>
          )}

          {/* Video preview card */}
          {video && !isLoading && (
            <div className="animate-card-bounce-in bg-card rounded-2xl border border-border overflow-hidden shadow-sm">
              <div className="flex gap-4 p-4">
                {(() => {
                  const canPreviewVideo = Boolean(
                    !video.isPhoto && (video.downloadUrls.hd || video.downloadUrls.normal || video.downloadUrls.low),
                  );
                  const canPreviewPhotos = Boolean(
                    video.isPhoto && ((video.photos && video.photos.length > 0) || video.thumbnail),
                  );
                  const canPreview = canPreviewVideo || canPreviewPhotos;

                  return (
                    <button
                      type="button"
                      disabled={!canPreview}
                      onClick={() => canPreview && setPreviewModalOpen(true)}
                      aria-label={
                        video.isPhoto ? "Open photo slideshow preview" : "Open custom video preview"
                      }
                      className="group/thumb relative w-24 shrink-0 rounded-xl overflow-hidden aspect-[9/16] bg-secondary border border-border text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 disabled:cursor-default cursor-pointer"
                    >
                      {video.thumbnail ? (
                        <img
                          src={video.thumbnail}
                          alt={video.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-transform duration-200 group-hover/thumb:scale-[1.04]"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Video className="w-8 h-8 text-muted-foreground/40" />
                        </div>
                      )}
                      {canPreview && (
                        <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20 transition-colors duration-150 group-hover/thumb:bg-black/40">
                          <span className="flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-black/60 text-white shadow-lg backdrop-blur-md transition-transform duration-150 group-hover/thumb:scale-105">
                            {video.isPhoto ? (
                              <ImageIcon className="w-4 h-4" />
                            ) : (
                              <Play className="w-4 h-4 fill-white ml-0.5" />
                            )}
                          </span>
                        </span>
                      )}
                      {video.isPhoto && (
                        <div className="absolute top-1 right-1">
                          <Badge className="text-[9px] px-1 py-px bg-primary text-primary-foreground border-none font-bold">
                            <ImageIcon className="w-2.5 h-2.5 mr-0.5" />{video.photos?.length || 0}
                          </Badge>
                        </div>
                      )}
                      {video.duration != null && (
                        <div className="absolute bottom-1 right-1 bg-black/75 text-white text-[9px] font-mono tabular-nums px-1 py-px rounded">
                          {Math.floor(video.duration / 60)}:{String(video.duration % 60).padStart(2, "0")}
                        </div>
                      )}
                    </button>
                  );
                })()}

                <div className="flex-1 min-w-0 flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <img
                      src={video.authorAvatar || `https://api.dicebear.com/7.x/initials/svg?seed=${video.authorUsername}`}
                      alt={video.authorUsername}
                      className="w-7 h-7 rounded-full border border-border shrink-0 object-cover"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold leading-tight truncate">{video.author}</p>
                      <p className="text-[11px] text-muted-foreground truncate">@{video.authorUsername.replace(/^@/, "")}</p>
                    </div>
                  </div>
                  <p className="text-xs text-foreground/80 line-clamp-3 leading-relaxed">{video.title}</p>
                  {video.music && (
                    <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground bg-secondary/50 px-2 py-1 rounded-lg max-w-fit">
                      <Music className="w-2.5 h-2.5 text-primary shrink-0" />
                      <span className="truncate max-w-[140px]">
                        {video.music.title} – {video.music.author}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="px-4 pb-3.5">
                <p className="text-xs text-muted-foreground mb-2 font-medium">
                  Quality options
                </p>
                <div className="flex flex-wrap gap-2">
                  {video.downloadUrls.hd && (
                    <button
                      type="button"
                      data-testid="quality-hd"
                      onClick={() => setQuality("hd")}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        quality === "hd"
                          ? "bg-primary border-primary text-primary-foreground shadow-sm"
                          : "border-border/80 bg-secondary/45 text-muted-foreground hover:border-primary/45 hover:text-foreground"
                      }`}
                    >
                      HD MP4
                    </button>
                  )}

                  {video.downloadUrls.normal && (
                    <button
                      type="button"
                      data-testid="quality-normal"
                      onClick={() => setQuality("normal")}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        quality === "normal"
                          ? "bg-primary border-primary text-primary-foreground shadow-sm"
                          : "border-border/80 bg-secondary/45 text-muted-foreground hover:border-primary/45 hover:text-foreground"
                      }`}
                    >
                      Normal MP4
                    </button>
                  )}

                  {video.downloadUrls.low && (
                    <button
                      type="button"
                      data-testid="quality-low"
                      onClick={() => setQuality("low")}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        quality === "low"
                          ? "bg-primary border-primary text-primary-foreground shadow-sm"
                          : "border-border/80 bg-secondary/45 text-muted-foreground hover:border-primary/45 hover:text-foreground"
                      }`}
                    >
                      Low MP4
                    </button>
                  )}

                  {video.downloadUrls.audio && (
                    <button
                      type="button"
                      data-testid="quality-audio"
                      onClick={() => setQuality("audio")}
                      className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        quality === "audio"
                          ? "bg-primary border-primary text-primary-foreground shadow-sm"
                          : "border-border/80 bg-secondary/45 text-muted-foreground hover:border-primary/45 hover:text-foreground"
                      }`}
                    >
                      <Music
                        className={`w-3.5 h-3.5 ${
                          quality === "audio" ? "text-primary-foreground" : "text-primary"
                        }`}
                      />
                      <span>Audio MP3</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="px-4 pb-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <SubfolderPickerButton
                    platform="tiktok"
                    baseFolder={folderName || "Taotik Downloads"}
                    selectedSubfolder={selectedSubfolder}
                    onSelect={setSelectedSubfolder}
                    compact
                  />
                </div>
                <DownloadOptionsBar
                  platform="tiktok"
                  title={video.title || "TikTok Video"}
                  creator={video.authorUsername || video.author}
                  thumbnailUrl={video.thumbnail}
                  sourceUrl={submittedByPlatform.tiktok || urlsByPlatform.tiktok}
                  mediaId={video.id}
                  durationSec={video.duration ?? undefined}
                  qualityLabel={quality === "audio" ? "MP3" : quality.toUpperCase()}
                  extension={quality === "audio" ? "mp3" : "mp4"}
                  allowTrim={!video.isPhoto}
                  trim={tiktokTrim}
                  onTrimChange={setTiktokTrim}
                  allowSubtitles
                  folderName={resolveSaveFolderWithSubfolder(folderName || "Taotik Downloads", selectedSubfolder)}
                />
              </div>

              {/* ── ANIMATED DOWNLOADING BANNER / PROGRESS VISUAL ───────────────── */}
              {(isDownloadingInApp || isZipping) && (
                <DownloadProgressCard
                  title={
                    webMode
                      ? isZipping
                        ? "Packaging photo ZIP…"
                        : "Downloading…"
                      : isZipping
                        ? `Saving photo ZIP to ${folderName}…`
                        : `Downloading to ${folderName}…`
                  }
                  progress={downloadProgress}
                />
              )}

              {/* ── DOWNLOAD COMPLETE SUCCESS NOTIFICATION BANNER ──────────────────── */}
              {downloadSuccessInfo && !isDownloadingInApp && !isZipping && (
                <div className="px-4 pb-4 animate-success-pop">
                  <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 flex items-start gap-3 shadow-md">
                    <div className="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-500 shrink-0 mt-0.5">
                      <CheckCircle2 className="w-5 h-5 animate-pill-pop" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold text-emerald-400 leading-tight">Download Complete!</p>
                      <p className="text-[11px] text-foreground font-medium truncate mt-0.5">
                        {webMode
                          ? `Downloaded ${downloadSuccessInfo.filename} to your browser downloads.`
                          : `Your download is complete and saved to ${storageRootLabel}/${downloadSuccessInfo.folder}/${downloadSuccessInfo.filename}`}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Download Button */}
              <div className="px-4 pb-4">
                <Button
                  data-testid="button-download"
                  type="button"
                  disabled={isDownloadingInApp || isZipping || !selectedDownloadUrl}
                  onClick={handleDownloadInApp}
                  className="w-full max-w-full overflow-hidden h-11 px-4 font-bold text-sm rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground shadow-md shadow-primary/25 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isDownloadingInApp ? (
                    <>
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                      <span className="min-w-0 truncate">Downloading… {downloadProgress.percent}%</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4 shrink-0" />
                      <span className="min-w-0 truncate">
                        {webMode
                          ? `Download ${quality === "audio" ? "MP3 Audio" : `${quality.toUpperCase()} Video`}`
                          : `Save ${quality === "audio" ? "MP3 Audio" : `${quality.toUpperCase()} Video`} to ${folderName}`}
                      </span>
                    </>
                  )}
                </Button>
              </div>

              {video.isPhoto && video.photos && video.photos.length > 0 && (
                <div className="px-4 pb-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] uppercase tracking-widest text-muted-foreground font-semibold">
                      Photos ({video.photos.length})
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      type="button"
                      className="h-7 px-3 text-xs gap-1.5 border-primary/40 text-primary hover:bg-primary/10 hover:border-primary transition-all duration-200 active:scale-95 cursor-pointer"
                      onClick={downloadAllPhotos}
                      disabled={isZipping || isDownloadingInApp}
                    >
                      {isZipping ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Package className="w-3.5 h-3.5" />}
                      {isZipping ? `Zipping… ${downloadProgress.percent}%` : "Download ZIP"}
                    </Button>
                  </div>
                  <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                    {video.photos.map((src, i) => (
                      <a key={i} href={src} target="_blank" rel="noreferrer" className="shrink-0 group">
                        <div
                          className="relative w-20 aspect-square rounded-lg overflow-hidden border border-border transition-all duration-200 group-hover:border-primary/50 group-hover:scale-105"
                          style={{ animation: `pop-in 0.35s ${i * 0.06}s ease both` }}
                        >
                          <img src={src} alt={`photo-${i}`} className="w-full h-full object-cover" />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 flex items-center justify-center transition-all duration-200">
                            <ExternalLink className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                          </div>
                        </div>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      </div>
      </div>

      {/* ── RIGHT UTILITY RAIL (HutaoTik PC only) ── */}
      {pcMode ? (
        <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-5 min-w-0">
          {lobbyGooeyReveal}

          {/* ── Desktop Quick Workflow Card (HutaoTik PC only, lg+) ── */}
          <div
            data-testid="desktop-quick-guide-card"
            className="hidden lg:block bg-card rounded-2xl border border-border/80 p-5 shadow-sm space-y-3"
          >
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Quick Workflow
            </p>
            <ol className="space-y-2.5 text-xs text-muted-foreground leading-relaxed">
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-primary/14 text-[11px] font-bold text-primary tabular-nums">
                  1
                </span>
                <span>Paste any link — Taotik auto-detects the platform and switches tabs for you.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-primary/14 text-[11px] font-bold text-primary tabular-nums">
                  2
                </span>
                <span>Queue multiple URLs in Batch Queue, or trim clips and rename files before saving.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-primary/14 text-[11px] font-bold text-primary tabular-nums">
                  3
                </span>
                <span>Use Taotools from the left sidebar to convert, crop, compress, or batch-resize locally.</span>
              </li>
            </ol>
          </div>
        </aside>
      ) : null}

      {video && previewModalOpen && (
        <Suspense fallback={null}>
          <MediaPreviewModal
            open={previewModalOpen}
            onOpenChange={setPreviewModalOpen}
            kind={video.isPhoto ? "image" : "video"}
            src={
              video.isPhoto
                ? video.photos?.[0] || video.thumbnail || undefined
                : video.downloadUrls.hd || video.downloadUrls.normal || video.downloadUrls.low || undefined
            }
            images={video.isPhoto && video.photos && video.photos.length > 0 ? video.photos : undefined}
            poster={video.thumbnail || undefined}
            title={video.title || "TikTok Preview"}
            subtitle={`@${video.authorUsername.replace(/^@/, "")}`}
          />
        </Suspense>
      )}
    </div>
  );
}
