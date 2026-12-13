import { useRef, useState } from "react";
import { fetchTiktokVideo } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Eye,
  HardDrive,
  ListPlus,
  Loader2,
  RotateCcw,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  SiFacebook,
  SiInstagram,
  SiPinterest,
  SiReddit,
  SiSpotify,
  SiThreads,
  SiTiktok,
  SiX,
  SiYoutube,
} from "react-icons/si";
import {
  extractBatchLinks,
  formatFriendlyBatchError,
  formatShortUrl,
  retryFailedBatchItems,
  type BatchPlatform,
  type BatchQueueItem,
} from "@/lib/batch-queue";
import { apiUrl } from "@/lib/api-url";
import { saveBlobToDevice } from "@/lib/download-folder";
import { isWebEdition } from "@/lib/web-edition";
import { fetchBlobWithProgress } from "@/lib/download-progress";
import { saveLocalHistoryRecord } from "@/lib/local-history";
import { fetchTikTokFromTikwm } from "@/lib/tikwm";
import { fetchTwitterFromFx } from "@/lib/twitter-fx";
import {
  downloadSocialVideoOnDevice,
  isNativeSocialVideoAvailable,
} from "@/lib/social-native";
import {
  downloadFacebookOnDevice,
  isNativeFacebookAvailable,
} from "@/lib/facebook-native";
import {
  downloadYouTubeOnDevice,
  fetchYouTubeInfoOnDevice,
  isNativeYouTubeAvailable,
} from "@/lib/youtube-native";
import { useToast } from "@/hooks/use-toast";

interface BatchQueuePanelProps {
  items: BatchQueueItem[];
  onItemsChange: React.Dispatch<React.SetStateAction<BatchQueueItem[]>>;
  folderName: string | null;
  onOpenFolderPicker: () => void;
  onLoadLink: (url: string) => void;
  onClose?: () => void;
}

function getPlatformIcon(platform: BatchPlatform) {
  switch (platform) {
    case "youtube":
      return SiYoutube;
    case "spotify":
      return SiSpotify;
    case "facebook":
      return SiFacebook;
    case "twitter":
      return SiX;
    case "pinterest":
      return SiPinterest;
    case "instagram":
      return SiInstagram;
    case "reddit":
      return SiReddit;
    case "threads":
      return SiThreads;
    case "terabox":
      return HardDrive;
    default:
      return SiTiktok;
  }
}

function sanitizePart(raw: string, fallback: string, maxLen = 48): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
  return cleaned || fallback;
}

function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const utf8Match = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      /* fallback */
    }
  }
  const simpleMatch = header.match(/filename="?([^";]+)"?/i);
  if (simpleMatch?.[1]) return simpleMatch[1];
  return fallback;
}

export function BatchQueuePanel({
  items,
  onItemsChange,
  folderName,
  onOpenFolderPicker,
  onLoadLink,
  onClose,
}: BatchQueuePanelProps) {
  const [draftText, setDraftText] = useState("");
  const [running, setRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const stopRequestedRef = useRef(false);
  const { toast } = useToast();

  const pendingCount = items.filter(
    (item) => item.status === "queued" || item.status === "error",
  ).length;
  const doneCount = items.filter((item) => item.status === "done").length;
  const failedCount = items.filter((item) => item.status === "error").length;

  const updateItem = (id: string, patch: Partial<BatchQueueItem>) => {
    onItemsChange((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  };

  const addLinksFromText = (raw: string) => {
    const existing = new Set(items.map((item) => item.url));
    const { items: extracted, duplicateCount, unsupportedCount } =
      extractBatchLinks(raw, existing);

    if (extracted.length === 0) {
      toast({
        title: "No new supported links found",
        description:
          duplicateCount > 0
            ? "All pasted links are already in your queue."
            : "Paste TikTok, YouTube, Spotify, Instagram, X, Facebook, Pinterest, Reddit, Threads, or TeraBox links.",
        variant: "destructive",
      });
      return;
    }

    const created: BatchQueueItem[] = extracted.map((entry, idx) => ({
      id: `${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      url: entry.url,
      platform: entry.platform,
      platformLabel: entry.platformLabel,
      status: "queued",
    }));

    onItemsChange((prev) => [...prev, ...created]);
    setDraftText("");

    const notes: string[] = [];
    if (duplicateCount > 0) notes.push(`${duplicateCount} duplicate skipped`);
    if (unsupportedCount > 0) notes.push(`${unsupportedCount} unsupported ignored`);

    toast({
      title: `Added ${created.length} link${created.length === 1 ? "" : "s"} to queue`,
      description: notes.length > 0 ? notes.join(" · ") : "Ready to download sequentially or preview.",
    });
  };

  const handlePasteClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        toast({
          title: "Clipboard unavailable",
          description: "Paste links directly into the box below.",
          variant: "destructive",
        });
        return;
      }
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        toast({
          title: "Clipboard is empty",
          description: "Copy one or more video links first.",
          variant: "destructive",
        });
        return;
      }
      setDraftText((prev) => (prev.trim() ? `${prev.trim()}\n${clip.trim()}` : clip.trim()));
    } catch {
      toast({
        title: "Paste blocked",
        description: "Tap inside the text box and paste manually.",
        variant: "destructive",
      });
    }
  };

  const downloadSingleItem = async (
    item: BatchQueueItem,
    targetFolder: string,
    signal: AbortSignal,
  ) => {
    const setProgress = (percent: number, statusText?: string) => {
      updateItem(item.id, { progress: percent, statusText });
    };

    setProgress(4, `Fetching ${item.platformLabel} media…`);

    // 1. TikTok
    if (item.platform === "tiktok") {
      const video = await fetchTiktokVideo({ url: item.url }, { signal }).catch(() =>
        fetchTikTokFromTikwm(item.url, signal),
      );
      const mediaUrl =
        video.downloadUrls.hd || video.downloadUrls.normal || video.downloadUrls.low;
      if (!mediaUrl) {
        throw new Error("No direct video stream found for this TikTok link.");
      }
      const safeTitle = sanitizePart(video.title || "tiktok_video", "tiktok_video");
      const safeAuthor = sanitizePart(
        video.authorUsername || video.author || "tiktok",
        "tiktok",
        24,
      );
      const filename = `${safeAuthor}_${safeTitle}.mp4`;
      updateItem(item.id, { title: video.title || safeTitle });

      const proxyUrl = apiUrl(
        `/api/proxy-download?${new URLSearchParams({ url: mediaUrl, filename }).toString()}`,
      );
      let resp = await fetch(proxyUrl, { signal, referrerPolicy: "no-referrer" });
      if (!resp.ok) {
        resp = await fetch(mediaUrl, { signal, referrerPolicy: "no-referrer" });
      }
      if (!resp.ok) throw new Error(`TikTok download failed (HTTP ${resp.status}).`);

      const blob = await fetchBlobWithProgress(
        resp,
        (state) => setProgress(state.percent, state.status),
        { startPercent: 10, endPercent: 88, status: "Downloading TikTok…" },
      );
      await saveBlobToDevice(
        blob,
        filename,
        targetFolder,
        (state) => setProgress(state.percent, state.status),
        { startPercent: 88, endPercent: 100 },
      );
      saveLocalHistoryRecord({
        title: video.title || safeTitle,
        author: video.author || safeAuthor,
        authorUsername: video.authorUsername || safeAuthor,
        thumbnail: video.thumbnail || null,
        quality: video.downloadUrls.hd ? "HD" : "Normal",
        sourceUrl: item.url,
        downloadUrl: mediaUrl,
        platform: "tiktok",
      });
      return { filename, title: video.title || safeTitle };
    }

    // 2. X / Twitter
    if (item.platform === "twitter") {
      const info = await fetchTwitterFromFx(item.url, signal);
      const best = info.formats[0];
      if (!best?.downloadUrl) {
        throw new Error("No downloadable video found for this X post.");
      }
      const safeTitle = sanitizePart(info.title || "x_video", "x_video");
      const safeAuthor = sanitizePart(info.channelName || "x_creator", "x_creator", 24);
      const filename = `${safeAuthor}_${safeTitle}.mp4`;
      updateItem(item.id, { title: info.title || safeTitle });

      const resp = await fetch(best.downloadUrl, { signal, referrerPolicy: "no-referrer" });
      if (!resp.ok) throw new Error(`X download failed (HTTP ${resp.status}).`);
      const blob = await fetchBlobWithProgress(
        resp,
        (state) => setProgress(state.percent, state.status),
        { startPercent: 12, endPercent: 88, status: "Downloading X video…" },
      );
      await saveBlobToDevice(
        blob,
        filename,
        targetFolder,
        (state) => setProgress(state.percent, state.status),
        { startPercent: 88, endPercent: 100 },
      );
      saveLocalHistoryRecord({
        title: info.title || safeTitle,
        author: info.channelName || "X Creator",
        authorUsername: info.channelName || "x_creator",
        thumbnail: info.thumbnail || null,
        quality: best.qualityLabel || "HD",
        sourceUrl: item.url,
        downloadUrl: best.downloadUrl,
        platform: "twitter",
      });
      return { filename, title: info.title || safeTitle };
    }

    // 3. YouTube
    if (item.platform === "youtube") {
      if (isNativeYouTubeAvailable()) {
        try {
          const nativeInfo = await fetchYouTubeInfoOnDevice(item.url);
          const best = nativeInfo.formats[0];
          if (!best) throw new Error("No playable YouTube format found.");
          const safeTitle = sanitizePart(nativeInfo.title || "youtube_video", "youtube_video");
          const filename = `${safeTitle}.mp4`;
          updateItem(item.id, { title: nativeInfo.title || safeTitle });
          await downloadYouTubeOnDevice(
            item.url,
            best.formatStr,
            filename,
            targetFolder,
            (state) => setProgress(state.percent, state.status),
          );
          saveLocalHistoryRecord({
            title: nativeInfo.title || safeTitle,
            author: nativeInfo.channelName || "YouTube",
            authorUsername: nativeInfo.channelName || "youtube",
            thumbnail: nativeInfo.thumbnail || null,
            quality: best.qualityLabel || "HD",
            sourceUrl: item.url,
            platform: "youtube",
          });
          return { filename, title: nativeInfo.title || safeTitle };
        } catch (nativeErr) {
          if (nativeErr instanceof Error && /cancel/i.test(nativeErr.message)) {
            throw nativeErr;
          }
          setProgress(10, "On-device stream blocked — trying server fallback…");
        }
      }

      const infoResp = await fetch(
        apiUrl(`/api/youtube/info?url=${encodeURIComponent(item.url)}`),
        { signal },
      );
      if (!infoResp.ok) throw new Error(`YouTube info failed (HTTP ${infoResp.status}).`);
      const info = (await infoResp.json()) as {
        title?: string;
        channelName?: string;
        thumbnail?: string | null;
        formats?: Array<{ formatStr: string; qualityLabel: string; needsMux?: boolean }>;
      };
      const picked =
        info.formats?.find((f) => !f.needsMux) ?? info.formats?.[0];
      if (!picked) throw new Error("No downloadable YouTube format available.");
      const safeTitle = sanitizePart(info.title || "youtube_video", "youtube_video");
      const filename = `${safeTitle}.mp4`;
      updateItem(item.id, { title: info.title || safeTitle });

      const dlResp = await fetch(
        apiUrl(
          `/api/youtube/download?${new URLSearchParams({
            url: item.url,
            formatStr: picked.formatStr,
            title: safeTitle,
          }).toString()}`,
        ),
        { signal },
      );
      if (!dlResp.ok) {
        const errPayload = (await dlResp.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errPayload?.error || `YouTube download failed (HTTP ${dlResp.status}).`);
      }
      const blob = await fetchBlobWithProgress(
        dlResp,
        (state) => setProgress(state.percent, state.status),
        { startPercent: 12, endPercent: 88, status: "Downloading YouTube…" },
      );
      await saveBlobToDevice(
        blob,
        filename,
        targetFolder,
        (state) => setProgress(state.percent, state.status),
        { startPercent: 88, endPercent: 100 },
      );
      saveLocalHistoryRecord({
        title: info.title || safeTitle,
        author: info.channelName || "YouTube",
        authorUsername: info.channelName || "youtube",
        thumbnail: info.thumbnail || null,
        quality: picked.qualityLabel || "HD",
        sourceUrl: item.url,
        platform: "youtube",
      });
      return { filename, title: info.title || safeTitle };
    }

    // 3b. Spotify
    if (item.platform === "spotify") {
      const infoResp = await fetch(
        apiUrl(`/api/spotify/info?url=${encodeURIComponent(item.url)}`),
        { signal },
      );
      if (!infoResp.ok) throw new Error(`Spotify info failed (HTTP ${infoResp.status}).`);
      const info = (await infoResp.json()) as {
        type?: string;
        title?: string;
        subtitle?: string;
        thumbnail?: string | null;
        tracks?: Array<{ title: string; artist: string; spotifyUrl: string }>;
      };
      const firstTrack = info.tracks?.[0];
      if (!firstTrack) throw new Error("No playable track found for this Spotify link.");
      if (info.type !== "track" && (info.tracks?.length ?? 0) > 1) {
        throw new Error("Open playlists in the main Spotify tab to pick tracks and save as ZIP or folder.");
      }

      const safeStem = sanitizePart(
        firstTrack.artist ? `${firstTrack.artist} - ${firstTrack.title}` : firstTrack.title,
        "spotify_track",
        70,
      );
      const filename = `${safeStem}.mp3`;
      updateItem(item.id, { title: `${firstTrack.artist} - ${firstTrack.title}` });

      const dlResp = await fetch(
        apiUrl(
          `/api/spotify/download?${new URLSearchParams({
            title: firstTrack.title,
            artist: firstTrack.artist,
            url: firstTrack.spotifyUrl,
          }).toString()}`,
        ),
        { signal },
      );
      if (!dlResp.ok) throw new Error(`Spotify download failed (HTTP ${dlResp.status}).`);
      const blob = await fetchBlobWithProgress(
        dlResp,
        (state) => setProgress(state.percent, state.status),
        { startPercent: 12, endPercent: 88, status: "Downloading Spotify MP3…" },
      );
      await saveBlobToDevice(
        blob,
        filename,
        targetFolder,
        (state) => setProgress(state.percent, state.status),
        { startPercent: 88, endPercent: 100 },
      );
      saveLocalHistoryRecord({
        title: firstTrack.title,
        author: firstTrack.artist,
        authorUsername: firstTrack.artist,
        thumbnail: info.thumbnail || null,
        quality: "MP3",
        sourceUrl: item.url,
        platform: "spotify",
      });
      return { filename, title: firstTrack.title };
    }

    // 4. Facebook
    if (item.platform === "facebook") {
      const filename = `facebook_${Date.now()}.mp4`;
      if (isNativeFacebookAvailable()) {
        await downloadFacebookOnDevice(
          item.url,
          "hd",
          filename,
          targetFolder,
          (state) => setProgress(state.percent, state.status),
        );
        saveLocalHistoryRecord({
          title: "Facebook Video",
          author: "Facebook",
          authorUsername: "facebook",
          thumbnail: null,
          quality: "HD",
          sourceUrl: item.url,
          platform: "facebook",
        });
        return { filename, title: "Facebook Video" };
      }
      const resp = await fetch(
        apiUrl(`/api/facebook/download?url=${encodeURIComponent(item.url)}&quality=hd`),
        { signal },
      );
      if (!resp.ok) throw new Error(`Facebook download failed (HTTP ${resp.status}).`);
      const resolvedName = filenameFromDisposition(
        resp.headers.get("content-disposition"),
        filename,
      );
      const blob = await fetchBlobWithProgress(
        resp,
        (state) => setProgress(state.percent, state.status),
        { startPercent: 12, endPercent: 88, status: "Downloading Facebook…" },
      );
      await saveBlobToDevice(
        blob,
        resolvedName,
        targetFolder,
        (state) => setProgress(state.percent, state.status),
        { startPercent: 88, endPercent: 100 },
      );
      saveLocalHistoryRecord({
        title: resolvedName.replace(/\.[^.]+$/, ""),
        author: "Facebook",
        authorUsername: "facebook",
        thumbnail: null,
        quality: "HD",
        sourceUrl: item.url,
        platform: "facebook",
      });
      return { filename: resolvedName, title: resolvedName };
    }

    // 5. Instagram, Pinterest, Reddit, Threads
    if (
      item.platform === "instagram" ||
      item.platform === "pinterest" ||
      item.platform === "reddit" ||
      item.platform === "threads"
    ) {
      if (
        (item.platform === "instagram" || item.platform === "pinterest") &&
        isNativeSocialVideoAvailable()
      ) {
        try {
          const fallbackName = `${item.platform}_${Date.now()}.mp4`;
          const nativeRes = await downloadSocialVideoOnDevice(
            item.platform,
            item.url,
            null,
            "video",
            fallbackName,
            targetFolder,
            (state) => setProgress(state.percent, state.status),
          );
          saveLocalHistoryRecord({
            title: nativeRes.filename.replace(/\.[^.]+$/, ""),
            author: item.platformLabel,
            authorUsername: item.platform,
            thumbnail: null,
            quality: "Best",
            sourceUrl: item.url,
            platform: item.platform,
          });
          return { filename: nativeRes.filename, title: nativeRes.filename };
        } catch {
          // Fall through to server endpoint
        }
      }

      const resp = await fetch(
        apiUrl(`/api/${item.platform}/download?url=${encodeURIComponent(item.url)}`),
        { signal },
      );
      if (!resp.ok) throw new Error(`${item.platformLabel} download failed (HTTP ${resp.status}).`);
      const contentType = resp.headers.get("content-type") || "";
      const ext = contentType.includes("image") ? "jpg" : "mp4";
      const resolvedName = filenameFromDisposition(
        resp.headers.get("content-disposition"),
        `${item.platform}_${Date.now()}.${ext}`,
      );
      const blob = await fetchBlobWithProgress(
        resp,
        (state) => setProgress(state.percent, state.status),
        { startPercent: 12, endPercent: 88, status: `Downloading ${item.platformLabel}…` },
      );
      await saveBlobToDevice(
        blob,
        resolvedName,
        targetFolder,
        (state) => setProgress(state.percent, state.status),
        { startPercent: 88, endPercent: 100 },
      );
      saveLocalHistoryRecord({
        title: resolvedName.replace(/\.[^.]+$/, ""),
        author: item.platformLabel,
        authorUsername: item.platform,
        thumbnail: null,
        quality: ext === "jpg" ? "Image" : "HD",
        sourceUrl: item.url,
        platform: item.platform,
      });
      return { filename: resolvedName, title: resolvedName };
    }

    // 6. TeraBox
    const resp = await fetch(
      apiUrl(`/api/terabox/download?url=${encodeURIComponent(item.url)}`),
      { signal },
    );
    if (!resp.ok) throw new Error(`TeraBox download failed (HTTP ${resp.status}).`);
    const resolvedName = filenameFromDisposition(
      resp.headers.get("content-disposition"),
      `terabox_${Date.now()}.bin`,
    );
    const blob = await fetchBlobWithProgress(
      resp,
      (state) => setProgress(state.percent, state.status),
      { startPercent: 10, endPercent: 88, status: "Downloading TeraBox file…" },
    );
    await saveBlobToDevice(
      blob,
      resolvedName,
      targetFolder,
      (state) => setProgress(state.percent, state.status),
      { startPercent: 88, endPercent: 100 },
    );
    saveLocalHistoryRecord({
      title: resolvedName,
      author: "TeraBox",
      authorUsername: "terabox",
      thumbnail: null,
      quality: "File",
      sourceUrl: item.url,
      platform: "terabox",
    });
    return { filename: resolvedName, title: resolvedName };
  };

  const handleRunQueue = async () => {
    const webMode = isWebEdition();
    if (!webMode && !folderName) {
      onOpenFolderPicker();
      return;
    }
    const targetFolder = folderName || "HutaoTik Downloads";

    const targets = items.filter(
      (item) => item.status === "queued" || item.status === "error",
    );
    if (targets.length === 0) return;

    setRunning(true);
    stopRequestedRef.current = false;
    let succeeded = 0;
    let failed = 0;

    for (const target of targets) {
      if (stopRequestedRef.current) break;

      const controller = new AbortController();
      abortRef.current = controller;

      updateItem(target.id, {
        status: "downloading",
        error: undefined,
        progress: 2,
        statusText: "Starting…",
      });

      try {
        const res = await downloadSingleItem(target, targetFolder, controller.signal);
        succeeded += 1;
        updateItem(target.id, {
          status: "done",
          progress: 100,
          statusText: "Saved",
          filename: res.filename,
          title: res.title,
        });
      } catch (err: unknown) {
        if (stopRequestedRef.current || controller.signal.aborted) {
          updateItem(target.id, {
            status: "queued",
            progress: undefined,
            statusText: undefined,
          });
          break;
        }
        failed += 1;
        const msg = formatFriendlyBatchError(err);
        updateItem(target.id, {
          status: "error",
          error: msg,
          progress: undefined,
          statusText: undefined,
        });
      } finally {
        abortRef.current = null;
      }
    }

    setRunning(false);

    if (stopRequestedRef.current) {
      toast({
        title: "Batch Queue Stopped",
        description:
          succeeded > 0
            ? `Saved ${succeeded} item${succeeded === 1 ? "" : "s"} before stopping.`
            : "Remaining items are still queued.",
      });
      return;
    }

    toast({
      title: failed === 0 ? "Batch Download Complete!" : "Batch Finished with Issues",
      description:
        failed === 0
          ? `Saved ${succeeded} item${succeeded === 1 ? "" : "s"} to ${folderName}.`
          : `${succeeded} saved · ${failed} failed. Tap Retry on any failed item.`,
      variant: failed > 0 && succeeded === 0 ? "destructive" : "default",
    });
  };

  const handleStopQueue = () => {
    stopRequestedRef.current = true;
    abortRef.current?.abort();
  };

  const handleRemoveItem = (id: string) => {
    onItemsChange((prev) => prev.filter((item) => item.id !== id));
  };

  const handleRetryOne = (id: string) => {
    updateItem(id, { status: "queued", error: undefined, progress: undefined });
  };

  const handleRetryAllFailed = () => {
    if (running || failedCount === 0) return;
    onItemsChange((prev) => retryFailedBatchItems(prev));
    toast({
      title: `Re-queued ${failedCount} failed link${failedCount === 1 ? "" : "s"}`,
      description: "Tap Download All to retry them.",
    });
  };

  const handleClearDone = () => {
    onItemsChange((prev) => prev.filter((item) => item.status !== "done"));
  };

  const handleClearAll = () => {
    if (running) return;
    onItemsChange([]);
  };

  return (
    <section
      data-testid="batch-queue-panel"
      className="animate-card-stack-in bg-card rounded-2xl border border-border p-4 shadow-sm space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-syne font-bold flex items-center gap-2">
            <ListPlus className="w-4 h-4 text-primary shrink-0" />
            <span>Batch Link Queue</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5 leading-snug">
            Paste multiple links (one per line or mixed text) to preview or save them one by one.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Batch Queue"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Multi-link input area */}
      <div className="space-y-2">
        <textarea
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          rows={3}
          placeholder={
            "https://www.tiktok.com/@creator/video/...\nhttps://youtu.be/...\nhttps://www.instagram.com/reel/..."
          }
          aria-label="Paste multiple media links"
          data-testid="textarea-batch-links"
          className="w-full rounded-xl border border-border bg-secondary/50 px-3 py-2.5 text-xs text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-y min-h-[76px]"
        />
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handlePasteClipboard()}
            className="h-10 px-3 rounded-xl text-xs font-semibold border-border text-muted-foreground hover:text-foreground whitespace-nowrap shrink-0 flex items-center gap-1.5"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span>Paste</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => addLinksFromText(draftText)}
            disabled={!draftText.trim()}
            data-testid="button-add-batch-links"
            className="h-10 flex-1 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground whitespace-nowrap flex items-center justify-center gap-1.5"
          >
            <ListPlus className="w-3.5 h-3.5" />
            <span>Add to Queue</span>
          </Button>
        </div>
      </div>

      {/* Queued items list */}
      {items.length > 0 && (
        <div className="space-y-2 pt-1 border-t border-border/60">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="font-mono tabular-nums font-semibold">
              {items.length} queued · {doneCount} saved{failedCount > 0 ? ` · ${failedCount} failed` : ""}
            </span>
            <div className="flex items-center gap-2.5">
              {failedCount > 0 && !running && (
                <button
                  type="button"
                  data-testid="button-retry-failed-batch"
                  onClick={handleRetryAllFailed}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:text-amber-300 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Retry failed</span>
                </button>
              )}
              {doneCount > 0 && !running && (
                <button
                  type="button"
                  onClick={handleClearDone}
                  className="text-xs font-semibold text-muted-foreground hover:text-foreground whitespace-nowrap cursor-pointer"
                >
                  Clear saved
                </button>
              )}
              {!running && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-destructive whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear all
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
            {items.map((item) => {
              const Icon = getPlatformIcon(item.platform);
              const isDownloading = item.status === "downloading";
              const isDone = item.status === "done";
              const isError = item.status === "error";

              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-border bg-secondary/35 p-2.5 space-y-2"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-card border border-border flex items-center justify-center shrink-0 text-foreground">
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-foreground truncate">
                        {item.title || formatShortUrl(item.url)}
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate tabular-nums">
                        <span>{item.platformLabel}</span>
                        <span className="mx-1.5 opacity-50">·</span>
                        {isDownloading ? (
                          <span className="text-primary font-semibold">
                            {item.statusText || "Downloading…"} {item.progress ?? 0}%
                          </span>
                        ) : isDone ? (
                          <span className="text-emerald-500 font-semibold">
                            Saved {item.filename ? `(${item.filename})` : ""}
                          </span>
                        ) : isError ? (
                          <span className="text-destructive font-semibold">
                            {item.error || "Failed"}
                          </span>
                        ) : (
                          <span>Queued</span>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {isDownloading ? (
                        <Loader2 className="w-4 h-4 text-primary animate-spin mx-1" />
                      ) : isDone ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 mx-1" />
                      ) : isError ? (
                        <button
                          type="button"
                          onClick={() => handleRetryOne(item.id)}
                          aria-label="Re-queue failed link"
                          title="Re-queue"
                          className="flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-amber-500 hover:bg-amber-500/10 transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => onLoadLink(item.url)}
                        disabled={running}
                        aria-label="Load link in preview"
                        title="Open in main preview"
                        className="flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-card hover:text-foreground disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item.id)}
                        disabled={isDownloading}
                        aria-label="Remove link from queue"
                        className="flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isDownloading && (
                    <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                      <div
                        className="h-full bg-primary transition-all duration-200 rounded-full"
                        style={{ width: `${Math.max(4, Math.min(100, item.progress ?? 0))}%` }}
                      />
                    </div>
                  )}

                  {isError && item.error && (
                    <div className="flex items-start gap-1.5 text-[11px] text-destructive">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span className="leading-snug">{item.error}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="pt-1">
            {running ? (
              <Button
                type="button"
                variant="destructive"
                onClick={handleStopQueue}
                className="w-full h-11 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop Queue</span>
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => void handleRunQueue()}
                disabled={pendingCount === 0}
                data-testid="button-download-batch-all"
                className="w-full h-11 rounded-xl font-bold text-xs sm:text-sm bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>
                  {!isWebEdition() && !folderName
                    ? "Select download folder to run queue"
                    : pendingCount === 0
                      ? "All queued items saved"
                      : isWebEdition()
                        ? `Download All (${pendingCount})`
                        : `Download All (${pendingCount}) to ${folderName}`}
                </span>
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
