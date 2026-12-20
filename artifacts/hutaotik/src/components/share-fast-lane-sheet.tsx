import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Download,
  ExternalLink,
  FolderOpen,
  Link2,
  Loader2,
  Music,
  Sparkles,
  Video,
  X,
} from "lucide-react";
import {
  buildFastLaneFilename,
  detectShareFastLaneTarget,
  getFastLaneQualityOptions,
  resolveDefaultQualityOptionId,
  type FastLaneDefaultQuality,
  type ShareFastLaneMediaMeta,
  type ShareFastLanePlatform,
} from "@/lib/share-fast-lane";
import { fetchTwitterFromFx } from "@/lib/twitter-fx";
import { getStoredFolderName } from "@/lib/download-folder";
import { useToast } from "@/hooks/use-toast";

export interface ShareFastLanePreset {
  id: "tiktok" | "instagram" | "youtube" | "twitter";
  label: string;
  url: string;
  meta: ShareFastLaneMediaMeta;
}

export const SHARE_FAST_LANE_PRESETS: readonly ShareFastLanePreset[] = [
  {
    id: "tiktok",
    label: "TikTok",
    url: "https://www.tiktok.com/@creator/video/7392817465102948123",
    meta: {
      title: "Late Night Street Drift Edit",
      author: "@tokyo.frames",
      thumbnail: null,
      durationSeconds: 28,
      mediaType: "video",
      detectedHeights: [1080, 720, 480],
    },
  },
  {
    id: "instagram",
    label: "Instagram",
    url: "https://www.instagram.com/reel/C8xK9mZpQ2R/",
    meta: {
      title: "Sunset Rooftop Reel (No Watermark)",
      author: "@studio.kaze",
      thumbnail: null,
      durationSeconds: 34,
      mediaType: "video",
      detectedHeights: [1080],
    },
  },
  {
    id: "youtube",
    label: "YouTube",
    url: "https://youtu.be/dQw4w9WgXcQ",
    meta: {
      title: "4K Cinematic Soundscape Session",
      author: "Studio Ember",
      thumbnail: null,
      durationSeconds: 212,
      mediaType: "video",
      detectedHeights: [1080, 720, 480, 360],
    },
  },
  {
    id: "twitter",
    label: "X / GIF",
    url: "https://x.com/cats/status/1800000000000000000",
    meta: {
      title: "Looping Cat Reaction GIF",
      author: "@reaction.gifs",
      thumbnail: null,
      durationSeconds: 4,
      mediaType: "video",
      detectedHeights: [480],
      isGif: true,
    },
  },
];

function formatDurationBadge(seconds?: number): string | null {
  if (!seconds || seconds <= 0) return null;
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function resolvePreviewMeta(
  platform: ShareFastLanePlatform | null,
  url: string,
): ShareFastLaneMediaMeta | null {
  if (!platform) return null;
  const exactPreset = SHARE_FAST_LANE_PRESETS.find((p) => p.url === url.trim());
  if (exactPreset) return exactPreset.meta;
  const platformPreset = SHARE_FAST_LANE_PRESETS.find((p) => p.id === platform);
  if (platformPreset) {
    return {
      ...platformPreset.meta,
      title: `${platformPreset.label} Shared Link Ready`,
      isGif: platform === "twitter" ? false : platformPreset.meta.isGif,
      detectedHeights:
        platform === "twitter" ? [1080, 720, 480] : platformPreset.meta.detectedHeights,
    };
  }
  return {
    title: "Shared Media Link Ready",
    author: platform.toUpperCase(),
    thumbnail: null,
    mediaType: "video",
    detectedHeights: [1080, 720, 480],
  };
}

interface ShareFastLaneSheetProps {
  open: boolean;
  onClose: () => void;
  defaultQuality?: FastLaneDefaultQuality;
  initialUrl?: string;
  onOpenInApp?: (url: string) => void;
  onQueuedBackgroundSave?: (details: {
    url: string;
    platform: ShareFastLanePlatform;
    qualityId: string;
    filename: string;
    folderName: string;
  }) => void;
}

export function ShareFastLaneSheet({
  open,
  onClose,
  defaultQuality = "best",
  initialUrl = SHARE_FAST_LANE_PRESETS[0].url,
  onOpenInApp,
  onQueuedBackgroundSave,
}: ShareFastLaneSheetProps) {
  const { toast } = useToast();
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [resolving, setResolving] = useState(false);
  const [liveMeta, setLiveMeta] = useState<{
    url: string;
    meta: ShareFastLaneMediaMeta;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setUrlInput(initialUrl);
  }, [open, initialUrl]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const target = useMemo(() => detectShareFastLaneTarget(urlInput), [urlInput]);
  const basePreviewMeta = useMemo(
    () => resolvePreviewMeta(target?.platform ?? null, urlInput),
    [target?.platform, urlInput],
  );
  const previewMeta = useMemo(() => {
    if (target && liveMeta && liveMeta.url === target.url) {
      return liveMeta.meta;
    }
    return basePreviewMeta;
  }, [target, liveMeta, basePreviewMeta]);

  const qualityOptions = useMemo(() => {
    if (!target) return [];
    return getFastLaneQualityOptions(target.platform, previewMeta);
  }, [target, previewMeta]);

  const [selectedQualityId, setSelectedQualityId] = useState<string>(() =>
    resolveDefaultQualityOptionId(qualityOptions, defaultQuality),
  );

  useEffect(() => {
    if (!open || !target) {
      setResolving(false);
      return;
    }

    const isExactPreset = SHARE_FAST_LANE_PRESETS.some(
      (preset) => preset.url === target.url,
    );
    if (target.platform === "twitter" && !isExactPreset) {
      const controller = new AbortController();
      setResolving(true);
      fetchTwitterFromFx(target.url, controller.signal)
        .then((info) => {
          if (controller.signal.aborted) return;
          setLiveMeta({
            url: target.url,
            meta: {
              title: info.title,
              author: info.channelName,
              thumbnail: info.thumbnail,
              durationSeconds: info.duration,
              mediaType: "video",
              detectedHeights: info.formats.map((f) => f.height),
              isGif: info.isGif,
            },
          });
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setLiveMeta(null);
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setResolving(false);
          }
        });
      return () => controller.abort();
    }

    setResolving(true);
    const timer = window.setTimeout(() => setResolving(false), 180);
    return () => window.clearTimeout(timer);
  }, [open, target?.url, target?.platform]);

  useEffect(() => {
    if (qualityOptions.length === 0) return;
    setSelectedQualityId(
      resolveDefaultQualityOptionId(qualityOptions, defaultQuality),
    );
  }, [qualityOptions, defaultQuality]);

  if (!open) return null;

  const folderName = getStoredFolderName() || "HutaoTik Downloads";
  const durationBadge = formatDurationBadge(previewMeta?.durationSeconds);

  const handleBackgroundSave = () => {
    if (!target) return;
    const filename = buildFastLaneFilename(
      target.platform,
      previewMeta?.title,
      selectedQualityId,
      previewMeta?.mediaType,
    );
    onQueuedBackgroundSave?.({
      url: target.url,
      platform: target.platform,
      qualityId: selectedQualityId,
      filename,
      folderName,
    });
    toast({
      title: `Saving ${target.label} in background`,
      description: `${filename} → ${folderName}`,
    });
    onClose();
  };

  const handleOpenApp = () => {
    const cleanUrl = (target?.url ?? urlInput).trim();
    if (!cleanUrl) return;
    try {
      localStorage.setItem("shared_pending_url", cleanUrl);
    } catch {
      /* ignore */
    }
    if (onOpenInApp) {
      onOpenInApp(cleanUrl);
    } else {
      window.location.hash = "#/";
      window.dispatchEvent(new Event("hutaotik:open-shared-link"));
    }
    onClose();
  };

  const content = (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center sm:p-4"
      data-testid="share-fast-lane-portal"
    >
      <button
        type="button"
        data-testid="fast-lane-backdrop"
        aria-label="Dismiss Share-Sheet Fast Lane"
        onClick={onClose}
        className="fixed inset-0 bg-black/70 backdrop-blur-xs transition-opacity"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="fast-lane-sheet-title"
        data-testid="share-fast-lane-sheet"
        className="relative z-10 max-h-[90dvh] w-full max-w-[440px] overflow-y-auto rounded-t-[24px] sm:rounded-[24px] border border-[#27272e] bg-[#121216] px-5 pt-2.5 pb-5 text-zinc-100 shadow-2xl"
      >
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1 w-10 rounded-full bg-zinc-700"
        />

        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{
                backgroundColor: target?.accentColor ?? "#f97316",
              }}
            />
            <span
              id="fast-lane-sheet-title"
              className="truncate text-xs font-bold text-zinc-100"
            >
              {target?.label ?? "Unsupported Link"}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-primary/35 bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-primary uppercase">
              <Sparkles className="h-2.5 w-2.5" />
              {previewMeta?.isGif ? "Animated GIF" : "Fast Lane"}
            </span>
          </div>
          <button
            type="button"
            data-testid="fast-lane-close-btn"
            aria-label="Close Fast Lane sheet"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900/90 text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick App Switcher (TikTok / Instagram / YouTube / X GIF) */}
        <div className="mt-3 grid grid-cols-4 gap-1.5">
          {SHARE_FAST_LANE_PRESETS.map((preset) => {
            const active = target?.platform === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`fast-lane-sample-${preset.id}`}
                onClick={() => setUrlInput(preset.url)}
                className={`h-8 rounded-xl border px-2 text-[11px] font-semibold transition-all cursor-pointer truncate ${
                  active
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-[#27272e] bg-[#1a1a20] text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Editable Shared URL bar */}
        <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-[#27272e] bg-[#18181d] px-3 py-1.5">
          <Link2 className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
          <input
            type="url"
            value={urlInput}
            onChange={(event) => setUrlInput(event.target.value)}
            aria-label="Shared video link"
            data-testid="fast-lane-url-input"
            placeholder="Paste a TikTok, Instagram, YouTube, or X link…"
            className="w-full bg-transparent text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none"
          />
        </div>

        {/* Compact Preview Card */}
        <div className="mt-3 flex items-center gap-3 rounded-2xl border border-[#27272e] bg-[#18181f] p-2.5">
          <div
            className="relative flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10"
            style={{
              background: target
                ? `linear-gradient(135deg, ${target.accentColor}33 0%, #1e1e26 70%, #0f0f14 100%)`
                : "linear-gradient(135deg, #27272e 0%, #16161b 100%)",
            }}
          >
            {resolving ? (
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
            ) : previewMeta?.thumbnail ? (
              <img
                src={previewMeta.thumbnail}
                alt={previewMeta.title}
                className="h-full w-full object-cover"
              />
            ) : (
              <Video
                className="h-6 w-6"
                style={{ color: target?.accentColor ?? "#a1a1aa" }}
              />
            )}
            {previewMeta?.isGif && !resolving && (
              <span className="absolute top-1 left-1 rounded bg-primary px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide text-primary-foreground">
                GIF
              </span>
            )}
            {durationBadge && !resolving && (
              <span className="absolute right-1.5 bottom-1 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                {durationBadge}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-sm font-bold leading-snug text-zinc-100">
              {target
                ? previewMeta?.title ?? `${target.label} Link Ready`
                : "Paste a supported video or photo link"}
            </p>
            <p className="mt-0.5 truncate text-xs text-zinc-400">
              {target
                ? resolving
                  ? "Checking formats…"
                  : previewMeta?.author ?? target.label
                : "Supports TikTok, Instagram, YouTube, X, Pinterest & more"}
            </p>
            <p className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-[11px] font-medium text-primary">
              <FolderOpen className="h-3 w-3 shrink-0" />
              <span className="truncate">Folder: {folderName}</span>
            </p>
          </div>
        </div>

        {/* Quality Picker Chips */}
        {target ? (
          <div className="mt-3.5">
            <p className="mb-2 text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
              Quality &amp; Format
            </p>
            <div
              className="grid grid-cols-2 gap-2"
              data-testid="fast-lane-quality-list"
            >
              {qualityOptions.map((option) => {
                const selected = selectedQualityId === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    data-testid={`fast-lane-quality-${option.id}`}
                    aria-pressed={selected}
                    onClick={() => setSelectedQualityId(option.id)}
                    className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                      selected
                        ? "border-primary bg-primary/15 text-zinc-100 shadow-xs"
                        : "border-[#2a2a33] bg-[#1a1a21] text-zinc-300 hover:border-zinc-600"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-xs font-bold leading-tight">
                        {option.isAudio && (
                          <Music className="h-3 w-3 shrink-0 text-primary" />
                        )}
                        <span className="truncate">{option.label}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] text-zinc-400">
                        {option.sublabel}
                      </span>
                    </span>
                    {selected && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <p
            role="alert"
            data-testid="fast-lane-error"
            className="mt-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-300"
          >
            Enter a TikTok, Instagram, YouTube, X, Facebook, Pinterest, Reddit,
            Threads, or TeraBox link.
          </p>
        )}

        {/* Action Footer */}
        <div className="mt-4 flex items-center gap-2.5">
          <button
            type="button"
            data-testid="fast-lane-open-app-btn"
            disabled={!urlInput.trim()}
            onClick={handleOpenApp}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[#2f2f38] bg-[#1c1c23] px-3.5 text-xs font-bold text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white disabled:opacity-45 cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open App</span>
          </button>
          <button
            type="button"
            data-testid="fast-lane-save-btn"
            disabled={!target}
            onClick={handleBackgroundSave}
            className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs font-extrabold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>Save in Background</span>
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(content, document.body);
  }
  return content;
}
