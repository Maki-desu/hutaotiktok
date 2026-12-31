import { useRef, useState } from "react";
import { fetchTiktokVideo } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Eye,
  Film,
  HardDrive,
  ListPlus,
  Loader2,
  Music,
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
  applyFormatToBatchItems,
  extractBatchLinks,
  formatBatchPendingSummary,
  formatFriendlyBatchError,
  formatShortUrl,
  getDefaultBatchFormat,
  isBatchFormatLocked,
  loadBatchDefaultFormat,
  resolveBatchItemFormat,
  retryFailedBatchItems,
  saveBatchDefaultFormat,
  type BatchOutputFormat,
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
  convertMediaNative,
  discardConvertedMediaNative,
  hasNativeMediaConverter,
  saveConvertedMediaNative,
} from "@/lib/native-media";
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

function toMp3Filename(rawName: string): string {
  const stem = rawName.replace(/\.[^.]+$/, "").trim() || "audio";
  return `${stem}.mp3`;
}

async function convertAndSaveMp3Blob(
  sourceBlob: Blob,
  mp3Filename: string,
  targetFolder: string,
  signal: AbortSignal,
  setProgress: (percent: number, statusText?: string) => void,
): Promise<string> {
  // Prefer on-device FFmpeg when running inside Android APK or Windows PC app.
  if (hasNativeMediaConverter()) {
    setProgress(70, "Converting to MP3…");
    const converted = await convertMediaNative(
      sourceBlob,
      "mp4",
      {
        sourceKind: "video",
        targetFormat: "mp3",
        mp3BitrateKbps: 192,
        imageQuality: 85,
        webpLossless: false,
      },
      (pct, status) => setProgress(Math.min(88, 66 + Math.round(pct * 0.22)), status || "Converting to MP3…"),
    );
    try {
      const saved = await saveConvertedMediaNative(
        converted.convertedId,
        mp3Filename,
        targetFolder,
        (state) => setProgress(Math.min(100, 88 + Math.round((state.percent ?? 0) * 0.12)), state.status),
      );
      return saved.filename || mp3Filename;
    } catch (err) {
      discardConvertedMediaNative(converted.convertedId);
      throw err;
    }
  }

  // Web fallback: extract real 192kbps MP3 via server FFmpeg endpoint.
  setProgress(72, "Extracting MP3 audio…");
  const form = new FormData();
  form.append("media", sourceBlob, "source.mp4");
  form.append("filename", mp3Filename);

  const resp = await fetch(apiUrl("/api/media/extract-mp3"), {
    method: "POST",
    body: form,
    signal,
  });
  if (!resp.ok) {
    const payload = (await resp.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error || "Could not convert this video to MP3.");
  }
  const mp3Blob = await fetchBlobWithProgress(
    resp,
    (state) => setProgress(state.percent, state.status),
    { startPercent: 78, endPercent: 90, status: "Preparing MP3…" },
  );
  await saveBlobToDevice(
    mp3Blob,
    mp3Filename,
    targetFolder,
    (state) => setProgress(state.percent, state.status),
    { startPercent: 90, endPercent: 100 },
  );
  return mp3Filename;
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
  const [defaultFormat, setDefaultFormat] = useState<BatchOutputFormat>(() =>
    loadBatchDefaultFormat(),
  );
  const [running, setRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const stopRequestedRef = useRef(false);
  const { toast } = useToast();

  const pendingItems = items.filter(
    (item) => item.status === "queued" || item.status === "error",
  );
  const editablePendingCount = pendingItems.filter(
    (item) => !isBatchFormatLocked(item.platform),
  ).length;
  const doneCount = items.filter((item) => item.status === "done").length;
  const failedCount = items.filter((item) => item.status === "error").length;

  const updateItem = (id: string, patch: Partial<BatchQueueItem>) => {
    onItemsChange((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  };

  const handleSelectDefaultFormat = (format: BatchOutputFormat) => {
    setDefaultFormat(format);
    saveBatchDefaultFormat(format);
  };

  const handleApplyFormatToPending = (format: BatchOutputFormat) => {
    handleSelectDefaultFormat(format);
    onItemsChange((prev) => applyFormatToBatchItems(prev, format));
  };

  const handleToggleItemFormat = (item: BatchQueueItem) => {
    if (running || isBatchFormatLocked(item.platform) || item.status === "done") return;
    const current = resolveBatchItemFormat(item);
    updateItem(item.id, {
      format: current === "mp4" ? "mp3" : "mp4",
      status: item.status === "error" ? "queued" : item.status,
      error: undefined,
    });
  };

  const addLinksFromText = (raw: string) => {
    const existing = new Set(items.map((item) => item.url));
    const { items: extracted, duplicateCount, unsupportedCount } =
      extractBatchLinks(raw, existing);

    if (extracted.length === 0) {
      toast({
        title: "No new supported links",
        description:
          duplicateCount > 0
            ? "Those links are already in your queue."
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
      format: getDefaultBatchFormat(entry.platform, defaultFormat),
    }));

    onItemsChange((prev) => [...prev, ...created]);
    setDraftText("");

    const notes: string[] = [];
    if (duplicateCount > 0) notes.push(`${duplicateCount} duplicate skipped`);
    if (unsupportedCount > 0) notes.push(`${unsupportedCount} unsupported ignored`);

    toast({
      title: `Added ${created.length} ${defaultFormat.toUpperCase()} link${created.length === 1 ? "" : "s"}`,
      description: notes.length > 0 ? notes.join(" · ") : undefined,
    });
  };

  const handlePasteClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        toast({
          title: "Clipboard unavailable",
          description: "Paste links directly into the box.",
          variant: "destructive",
        });
        return;
      }
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        toast({
          title: "Clipboard is empty",
          description: "Copy one or more links first.",
          variant: "destructive",
        });
        return;
      }
      setDraftText((prev) => (prev.trim() ? `${prev.trim()}\n${clip.trim()}` : clip.trim()));
    } catch {
      toast({
        title: "Paste blocked",
        description: "Tap inside the box and paste manually.",
        variant: "destructive",
      });
    }
  };

  const downloadSingleItem = async (
    item: BatchQueueItem,
    targetFolder: string,
    signal: AbortSignal,
  ) => {
    const format = resolveBatchItemFormat(item);
    const wantsMp3 = format === "mp3";
    const setProgress = (percent: number, statusText?: string) => {
      updateItem(item.id, { progress: percent, statusText });
    };

    setProgress(4, `Fetching ${item.platformLabel}…`);

    // 1. TikTok
    if (item.platform === "tiktok") {
      const video = await fetchTiktokVideo({ url: item.url }, { signal }).catch(() =>
        fetchTikTokFromTikwm(item.url, signal),
      );
      const safeTitle = sanitizePart(video.title || "tiktok_media", "tiktok_media");
      const safeAuthor = sanitizePart(
        video.authorUsername || video.author || "tiktok",
        "tiktok",
        24,
      );
      updateItem(item.id, { title: video.title || safeTitle });

      if (wantsMp3) {
        const audioUrl = video.downloadUrls.audio || video.music?.url || null;
        const sourceUrl =
          audioUrl ||
          video.downloadUrls.hd ||
          video.downloadUrls.normal ||
          video.downloadUrls.low;
        if (!sourceUrl) {
          throw new Error("No audio or video stream found for this TikTok link.");
        }
        const filename = `${safeAuthor}_${safeTitle}.mp3`;
        const proxyUrl = apiUrl(
          `/api/proxy-download?${new URLSearchParams({ url: sourceUrl, filename }).toString()}`,
        );
        let resp = await fetch(proxyUrl, { signal, referrerPolicy: "no-referrer" });
        if (!resp.ok) {
          resp = await fetch(sourceUrl, { signal, referrerPolicy: "no-referrer" });
        }
        if (!resp.ok) throw new Error(`TikTok audio failed (HTTP ${resp.status}).`);
        const contentType = (resp.headers.get("content-type") || "").toLowerCase();
        const blob = await fetchBlobWithProgress(
          resp,
          (state) => setProgress(state.percent, state.status),
          { startPercent: 10, endPercent: audioUrl ? 86 : 64, status: "Downloading TikTok audio…" },
        );

        const alreadyMp3 =
          Boolean(audioUrl) &&
          (contentType.includes("audio/mpeg") ||
            contentType.includes("audio/mp3") ||
            /\.mp3(\?|$)/i.test(audioUrl ?? ""));

        let savedName = filename;
        if (alreadyMp3) {
          await saveBlobToDevice(
            blob,
            filename,
            targetFolder,
            (state) => setProgress(state.percent, state.status),
            { startPercent: 86, endPercent: 100 },
          );
        } else {
          savedName = await convertAndSaveMp3Blob(blob, filename, targetFolder, signal, setProgress);
        }

        saveLocalHistoryRecord({
          title: video.title || safeTitle,
          author: video.author || safeAuthor,
          authorUsername: video.authorUsername || safeAuthor,
          thumbnail: video.thumbnail || null,
          quality: "MP3",
          sourceUrl: item.url,
          downloadUrl: sourceUrl,
          platform: "tiktok",
        });
        return { filename: savedName, title: video.title || safeTitle };
      }

      const mediaUrl =
        video.downloadUrls.hd || video.downloadUrls.normal || video.downloadUrls.low;
      if (!mediaUrl) {
        throw new Error("No direct video stream found for this TikTok link.");
      }
      const filename = `${safeAuthor}_${safeTitle}.mp4`;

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
      const safeTitle = sanitizePart(info.title || "x_media", "x_media");
      const safeAuthor = sanitizePart(info.channelName || "x_creator", "x_creator", 24);
      updateItem(item.id, { title: info.title || safeTitle });

      const resp = await fetch(best.downloadUrl, { signal, referrerPolicy: "no-referrer" });
      if (!resp.ok) throw new Error(`X download failed (HTTP ${resp.status}).`);
      const blob = await fetchBlobWithProgress(
        resp,
        (state) => setProgress(state.percent, state.status),
        { startPercent: 12, endPercent: wantsMp3 ? 64 : 88, status: "Downloading X media…" },
      );

      let filename = `${safeAuthor}_${safeTitle}.${wantsMp3 ? "mp3" : "mp4"}`;
      if (wantsMp3) {
        filename = await convertAndSaveMp3Blob(blob, filename, targetFolder, signal, setProgress);
      } else {
        await saveBlobToDevice(
          blob,
          filename,
          targetFolder,
          (state) => setProgress(state.percent, state.status),
          { startPercent: 88, endPercent: 100 },
        );
      }
      saveLocalHistoryRecord({
        title: info.title || safeTitle,
        author: info.channelName || "X Creator",
        authorUsername: info.channelName || "x_creator",
        thumbnail: info.thumbnail || null,
        quality: wantsMp3 ? "MP3" : best.qualityLabel || "HD",
        sourceUrl: item.url,
        downloadUrl: best.downloadUrl,
        platform: "twitter",
      });
      return { filename, title: info.title || safeTitle };
    }

    // 3. YouTube
    if (item.platform === "youtube") {
      if (wantsMp3) {
        let title = "youtube_audio";
        let channelName = "YouTube";
        let thumbnail: string | null = null;
        try {
          const infoResp = await fetch(
            apiUrl(`/api/youtube/info?url=${encodeURIComponent(item.url)}`),
            { signal },
          );
          if (infoResp.ok) {
            const info = (await infoResp.json()) as {
              title?: string;
              channelName?: string;
              thumbnail?: string | null;
            };
            if (info.title) title = info.title;
            if (info.channelName) channelName = info.channelName;
            if (info.thumbnail) thumbnail = info.thumbnail;
          }
        } catch {
          /* continue with fallback title */
        }
        const safeTitle = sanitizePart(title, "youtube_audio");
        updateItem(item.id, { title: safeTitle });
        setProgress(15, "Extracting YouTube MP3…");

        const dlResp = await fetch(
          apiUrl(
            `/api/youtube/download?${new URLSearchParams({
              url: item.url,
              audio: "true",
              title: safeTitle,
            }).toString()}`,
          ),
          { signal },
        );
        if (!dlResp.ok) {
          const errPayload = (await dlResp.json().catch(() => null)) as { error?: string } | null;
          throw new Error(errPayload?.error || `YouTube MP3 failed (HTTP ${dlResp.status}).`);
        }
        const filename = toMp3Filename(
          filenameFromDisposition(dlResp.headers.get("content-disposition"), `${safeTitle}.mp3`),
        );
        const blob = await fetchBlobWithProgress(
          dlResp,
          (state) => setProgress(state.percent, state.status),
          { startPercent: 20, endPercent: 88, status: "Downloading YouTube MP3…" },
        );
        await saveBlobToDevice(
          blob,
          filename,
          targetFolder,
          (state) => setProgress(state.percent, state.status),
          { startPercent: 88, endPercent: 100 },
        );
        saveLocalHistoryRecord({
          title: safeTitle,
          author: channelName,
          authorUsername: channelName,
          thumbnail,
          quality: "MP3",
          sourceUrl: item.url,
          platform: "youtube",
        });
        return { filename, title: safeTitle };
      }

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
          setProgress(10, "Trying server fallback…");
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
      const picked = info.formats?.find((f) => !f.needsMux) ?? info.formats?.[0];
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

    // 3b. Spotify (always MP3)
    if (item.platform === "spotify") {
      const infoResp = await fetch(
        apiUrl(`/api/spotify/info?url=${encodeURIComponent(item.url)}`),
        { signal },
      );
      if (!infoResp.ok) throw new Error(`Spotify info failed (HTTP ${infoResp.status}).`);
      const info = (await infoResp.json()) as {
        type?: string;
        title?: string;
        thumbnail?: string | null;
        tracks?: Array<{ title: string; artist: string; spotifyUrl: string }>;
      };
      const firstTrack = info.tracks?.[0];
      if (!firstTrack) throw new Error("No playable track found for this Spotify link.");
      if (info.type !== "track" && (info.tracks?.length ?? 0) > 1) {
        throw new Error("Open playlists in the Spotify tab to pick tracks.");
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
        { startPercent: 12, endPercent: 88, status: "Downloading MP3…" },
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
      if (wantsMp3) {
        const defaultName = `facebook_${Date.now()}.mp3`;
        setProgress(15, "Extracting Facebook MP3…");
        const resp = await fetch(
          apiUrl(`/api/facebook/download?url=${encodeURIComponent(item.url)}&audio=true`),
          { signal },
        );
        if (!resp.ok) throw new Error(`Facebook MP3 failed (HTTP ${resp.status}).`);
        const resolvedName = toMp3Filename(
          filenameFromDisposition(resp.headers.get("content-disposition"), defaultName),
        );
        const blob = await fetchBlobWithProgress(
          resp,
          (state) => setProgress(state.percent, state.status),
          { startPercent: 20, endPercent: 88, status: "Downloading Facebook MP3…" },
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
          quality: "MP3",
          sourceUrl: item.url,
          platform: "facebook",
        });
        return { filename: resolvedName, title: resolvedName.replace(/\.[^.]+$/, "") };
      }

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
        !wantsMp3 &&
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
      const contentType = (resp.headers.get("content-type") || "").toLowerCase();
      const isImage = contentType.includes("image");

      if (wantsMp3 && isImage) {
        throw new Error("Images can't be saved as MP3. Switch this item to MP4.");
      }

      const ext = isImage ? "jpg" : wantsMp3 ? "mp3" : "mp4";
      const baseName = filenameFromDisposition(
        resp.headers.get("content-disposition"),
        `${item.platform}_${Date.now()}.${ext}`,
      );
      const blob = await fetchBlobWithProgress(
        resp,
        (state) => setProgress(state.percent, state.status),
        {
          startPercent: 12,
          endPercent: wantsMp3 ? 64 : 88,
          status: `Downloading ${item.platformLabel}…`,
        },
      );

      let resolvedName = baseName;
      if (wantsMp3) {
        resolvedName = await convertAndSaveMp3Blob(
          blob,
          toMp3Filename(baseName),
          targetFolder,
          signal,
          setProgress,
        );
      } else {
        await saveBlobToDevice(
          blob,
          resolvedName,
          targetFolder,
          (state) => setProgress(state.percent, state.status),
          { startPercent: 88, endPercent: 100 },
        );
      }
      saveLocalHistoryRecord({
        title: resolvedName.replace(/\.[^.]+$/, ""),
        author: item.platformLabel,
        authorUsername: item.platform,
        thumbnail: null,
        quality: wantsMp3 ? "MP3" : isImage ? "Image" : "HD",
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
      { startPercent: 10, endPercent: 88, status: "Downloading file…" },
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
    const targetFolder = folderName || "Taotik Downloads";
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
        updateItem(target.id, {
          status: "error",
          error: formatFriendlyBatchError(err),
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
        title: "Batch stopped",
        description:
          succeeded > 0
            ? `Saved ${succeeded} item${succeeded === 1 ? "" : "s"} before stopping.`
            : "Remaining items are still queued.",
      });
      return;
    }

    toast({
      title: failed === 0 ? "Batch download complete" : "Batch finished with issues",
      description:
        failed === 0
          ? `Saved ${succeeded} item${succeeded === 1 ? "" : "s"}${folderName ? ` to ${folderName}` : ""}.`
          : `${succeeded} saved · ${failed} failed.`,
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
  };

  const handleClearDone = () => {
    onItemsChange((prev) => prev.filter((item) => item.status !== "done"));
  };

  const handleClearAll = () => {
    if (running) return;
    onItemsChange([]);
  };

  const summaryButtonLabel = !isWebEdition() && !folderName
    ? "Choose folder to download"
    : formatBatchPendingSummary(items);

  return (
    <section
      data-testid="batch-queue-panel"
      className="animate-card-stack-in bg-card rounded-2xl border border-border p-4 shadow-sm space-y-3"
    >
      {/* Compact Header + MP4/MP3 Segmented Toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ListPlus className="w-4 h-4 text-primary shrink-0" />
          <h2 className="text-sm font-syne font-bold truncate">Batch Download</h2>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div
            role="group"
            aria-label="Default batch format"
            data-testid="batch-format-toggle"
            className="inline-flex items-center rounded-xl border border-border bg-secondary/60 p-0.5"
          >
            <button
              type="button"
              data-testid="batch-format-mp4"
              aria-pressed={defaultFormat === "mp4"}
              onClick={() => handleSelectDefaultFormat("mp4")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                defaultFormat === "mp4"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Film className="w-3 h-3" />
              <span>MP4</span>
            </button>
            <button
              type="button"
              data-testid="batch-format-mp3"
              aria-pressed={defaultFormat === "mp3"}
              onClick={() => handleSelectDefaultFormat("mp3")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                defaultFormat === "mp3"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Music className="w-3 h-3" />
              <span>MP3</span>
            </button>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Batch Download"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Add Links Input */}
      <div className="space-y-2">
        <textarea
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          rows={3}
          placeholder="Paste links here (one per line)…"
          aria-label="Paste multiple media links"
          data-testid="textarea-batch-links"
          className="w-full rounded-xl border border-border bg-secondary/45 px-3 py-2.5 text-xs text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-y min-h-[72px]"
        />
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handlePasteClipboard()}
            className="h-9 px-3 rounded-xl text-xs font-semibold border-border text-muted-foreground hover:text-foreground whitespace-nowrap shrink-0 flex items-center gap-1.5"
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
            className="h-9 flex-1 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground whitespace-nowrap flex items-center justify-center gap-1.5"
          >
            <ListPlus className="w-3.5 h-3.5" />
            <span>Add as {defaultFormat.toUpperCase()}</span>
          </Button>
        </div>
      </div>

      {/* Queue List */}
      {items.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-border/60">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="font-semibold tabular-nums">
              {items.length} link{items.length === 1 ? "" : "s"}
              {doneCount > 0 ? ` · ${doneCount} saved` : ""}
              {failedCount > 0 ? ` · ${failedCount} failed` : ""}
            </span>

            {!running && (
              <div className="flex items-center gap-2">
                {editablePendingCount > 1 && (
                  <div className="inline-flex items-center gap-1 border-r border-border/70 pr-2">
                    <button
                      type="button"
                      data-testid="batch-set-all-mp4"
                      onClick={() => handleApplyFormatToPending("mp4")}
                      className="rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
                    >
                      All MP4
                    </button>
                    <button
                      type="button"
                      data-testid="batch-set-all-mp3"
                      onClick={() => handleApplyFormatToPending("mp3")}
                      className="rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
                    >
                      All MP3
                    </button>
                  </div>
                )}
                {failedCount > 0 && (
                  <button
                    type="button"
                    data-testid="button-retry-failed-batch"
                    onClick={handleRetryAllFailed}
                    className="inline-flex items-center gap-1 font-semibold text-amber-400 hover:text-amber-300 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                )}
                {doneCount > 0 && (
                  <button
                    type="button"
                    onClick={handleClearDone}
                    className="font-semibold hover:text-foreground cursor-pointer"
                  >
                    Clear saved
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="inline-flex items-center gap-1 font-semibold hover:text-destructive cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              </div>
            )}
          </div>

          <div className="space-y-1.5 max-h-72 overflow-y-auto pr-0.5">
            {items.map((item) => {
              const Icon = getPlatformIcon(item.platform);
              const itemFormat = resolveBatchItemFormat(item);
              const locked = isBatchFormatLocked(item.platform);
              const isDownloading = item.status === "downloading";
              const isDone = item.status === "done";
              const isError = item.status === "error";

              return (
                <div
                  key={item.id}
                  data-testid={`batch-item-${item.id}`}
                  className="rounded-xl border border-border bg-secondary/30 px-2.5 py-2 space-y-1.5"
                >
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-card border border-border flex items-center justify-center shrink-0 text-foreground">
                      <Icon className="w-3.5 h-3.5" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-foreground truncate leading-tight">
                        {item.title || formatShortUrl(item.url)}
                      </p>
                      <p className="text-[10.5px] text-muted-foreground truncate tabular-nums">
                        {isDownloading ? (
                          <span className="text-primary font-semibold">
                            {item.statusText || "Downloading…"} {item.progress ?? 0}%
                          </span>
                        ) : isDone ? (
                          <span className="text-emerald-500 font-semibold">
                            Saved {item.filename ? `· ${item.filename}` : ""}
                          </span>
                        ) : isError ? (
                          <span className="text-destructive font-semibold">Failed</span>
                        ) : (
                          <span>{item.platformLabel} · Ready</span>
                        )}
                      </p>
                    </div>

                    {/* Per-item MP4 / MP3 switch */}
                    {item.platform === "terabox" ? (
                      <span className="shrink-0 rounded-lg border border-border bg-card px-2 py-1 text-[10px] font-bold text-muted-foreground">
                        File
                      </span>
                    ) : locked ? (
                      <span className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 text-[10px] font-bold text-muted-foreground">
                        <Music className="w-2.5 h-2.5" />
                        MP3
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={running || isDone}
                        data-testid={`batch-item-format-${item.id}`}
                        onClick={() => handleToggleItemFormat(item)}
                        title="Switch between MP4 (video) and MP3 (audio)"
                        className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-bold transition-colors disabled:opacity-60 cursor-pointer ${
                          itemFormat === "mp3"
                            ? "border-primary/45 bg-primary/14 text-primary"
                            : "border-border bg-card text-foreground hover:border-primary/40"
                        }`}
                      >
                        {itemFormat === "mp3" ? (
                          <Music className="w-2.5 h-2.5" />
                        ) : (
                          <Film className="w-2.5 h-2.5" />
                        )}
                        <span>{itemFormat.toUpperCase()}</span>
                      </button>
                    )}

                    <div className="flex items-center gap-0.5 shrink-0">
                      {isDownloading ? (
                        <Loader2 className="w-4 h-4 text-primary animate-spin mx-1" />
                      ) : isDone ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 mx-1" />
                      ) : isError ? (
                        <button
                          type="button"
                          onClick={() => handleRetryOne(item.id)}
                          aria-label="Retry link"
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-amber-500 hover:bg-amber-500/10 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onLoadLink(item.url)}
                          disabled={running}
                          aria-label="Preview link"
                          title="Open preview"
                          className="hidden sm:flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-card hover:text-foreground disabled:opacity-40 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item.id)}
                        disabled={isDownloading}
                        aria-label="Remove link"
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-40 cursor-pointer"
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
                    <div className="flex items-start gap-1.5 text-[10.5px] text-destructive">
                      <AlertCircle className="w-3 h-3 shrink-0 mt-0.5" />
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
                className="w-full h-10 rounded-xl font-bold text-xs flex items-center justify-center gap-2"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop</span>
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => void handleRunQueue()}
                disabled={pendingItems.length === 0}
                data-testid="button-download-batch-all"
                className="w-full h-10 rounded-xl font-bold text-xs bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>{summaryButtonLabel}</span>
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
