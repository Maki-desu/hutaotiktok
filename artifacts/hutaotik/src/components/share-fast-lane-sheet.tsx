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
import {
  getCompanionCharacterMeta,
  loadCompanionCharacter,
  loadCompanionThemeSync,
  onCompanionCharacterChanged,
  type CompanionCharacterId,
} from "@/lib/companion-character";
import {
  loadCompanionBrandingSync,
  loadCustomCompanionBrandingAssets,
  onCompanionBrandingChanged,
  resolveEffectiveCompanionBranding,
  type CustomCompanionBrandingMap,
} from "@/lib/companion-branding";
import { loadThemeCustomization } from "@/lib/theme-customization";
import { ChristmasSnowCanvas, FestiveTrim } from "@/components/christmas-snow-overlay";
import { useSeasonalTheme } from "@/lib/seasonal-theme";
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
  const seasonalTheme = useSeasonalTheme({ poll: false });
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [resolving, setResolving] = useState(false);
  const [liveMeta, setLiveMeta] = useState<{
    url: string;
    meta: ShareFastLaneMediaMeta;
  } | null>(null);
  const [companionId, setCompanionId] = useState<CompanionCharacterId>(() =>
    loadCompanionCharacter(),
  );
  const [brandingSync, setBrandingSync] = useState<boolean>(() =>
    loadCompanionBrandingSync(),
  );
  const [customBranding, setCustomBranding] = useState<CustomCompanionBrandingMap>({});
  const [brandingTick, setBrandingTick] = useState(0);

  useEffect(() => {
    const unsubChar = onCompanionCharacterChanged((next) => setCompanionId(next));
    const unsubBranding = onCompanionBrandingChanged(() => {
      setBrandingSync(loadCompanionBrandingSync());
      setBrandingTick((n) => n + 1);
    });
    return () => {
      unsubChar();
      unsubBranding();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setUrlInput(initialUrl);
    setCompanionId(loadCompanionCharacter());
    setBrandingSync(loadCompanionBrandingSync());
    void loadCustomCompanionBrandingAssets().then(setCustomBranding);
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

  const companionMeta = getCompanionCharacterMeta(companionId);
  const isCharacterActive = companionMeta.id !== "off";
  const themeSyncEnabled = loadCompanionThemeSync();
  const activeTheme =
    loadThemeCustomization() ??
    (themeSyncEnabled && companionMeta.theme ? companionMeta.theme : null);
  const effectiveBranding =
    brandingSync && isCharacterActive
      ? resolveEffectiveCompanionBranding(
          companionMeta.id,
          true,
          undefined,
          customBranding,
        )
      : null;
  void brandingTick;

  const sheetSurfaceStyle = activeTheme
    ? {
        background: activeTheme.gradientEnabled
          ? `linear-gradient(155deg, ${activeTheme.background} 0%, ${activeTheme.background} 52%, ${activeTheme.gradientEnd} 100%)`
          : activeTheme.background,
        borderColor: `${activeTheme.accent}52`,
      }
    : undefined;

  const bannerFadeColor = activeTheme?.background ?? "#121216";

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
        data-companion={companionMeta.id}
        style={sheetSurfaceStyle}
        className="relative z-10 max-h-[90dvh] w-full max-w-[440px] overflow-x-hidden overflow-y-auto rounded-t-[24px] sm:rounded-[24px] border border-border bg-card text-foreground shadow-2xl"
      >
        {effectiveBranding?.bannerSrc && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-32 overflow-hidden"
          >
            <img
              src={effectiveBranding.bannerSrc}
              alt=""
              className="h-full w-full object-cover opacity-40"
            />
            <div
              className="absolute inset-0"
              style={{
                background: `linear-gradient(180deg, transparent 0%, ${bannerFadeColor}b3 58%, ${bannerFadeColor} 100%)`,
              }}
            />
          </div>
        )}

        <FestiveTrim active={seasonalTheme.festiveActive} />
        <ChristmasSnowCanvas
          active={seasonalTheme.snowActive}
          intensity={seasonalTheme.snowIntensity}
          scoped
          className="z-20"
        />

        <div className="relative z-10 px-5 pt-2.5 pb-5">
          <div
            aria-hidden="true"
            className="mx-auto mb-3 h-1 w-10 rounded-full bg-primary/50"
          />

        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {effectiveBranding?.iconSrc ? (
              <img
                src={effectiveBranding.iconSrc}
                alt={companionMeta.name}
                className="h-7 w-7 shrink-0 rounded-lg border border-primary/45 object-cover shadow-xs"
              />
            ) : (
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: target?.accentColor ?? activeTheme?.accent ?? "#f97316",
                }}
              />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  id="fast-lane-sheet-title"
                  className="truncate text-xs font-bold text-foreground"
                >
                  {target?.label ?? "Unsupported Link"}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-primary/35 bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-primary uppercase">
                  <Sparkles className="h-2.5 w-2.5" />
                  {previewMeta?.isGif ? "Animated GIF" : "Fast Lane"}
                </span>
              </div>
              {isCharacterActive && (
                <p className="truncate text-[10px] font-semibold text-primary">
                  {companionMeta.name} theme
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            data-testid="fast-lane-close-btn"
            aria-label="Close Fast Lane sheet"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border/80 bg-secondary/80 text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground cursor-pointer backdrop-blur-xs"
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
                    : "border-border/80 bg-secondary/60 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Editable Shared URL bar */}
        <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-border/80 bg-secondary/60 px-3 py-1.5 backdrop-blur-xs">
          <Link2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            type="url"
            value={urlInput}
            onChange={(event) => setUrlInput(event.target.value)}
            aria-label="Shared video link"
            data-testid="fast-lane-url-input"
            placeholder="Paste a TikTok, Instagram, YouTube, or X link…"
            className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
        </div>

        {/* Compact Preview Card */}
        <div className="mt-3 flex items-center gap-3 rounded-2xl border border-primary/25 bg-card/75 p-2.5 backdrop-blur-xs">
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
            <p className="line-clamp-2 text-sm font-bold leading-snug text-foreground">
              {target
                ? previewMeta?.title ?? `${target.label} Link Ready`
                : "Paste a supported video or photo link"}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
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
            <p className="mb-2 text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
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
                        ? "border-primary bg-primary/15 text-foreground shadow-xs"
                        : "border-border/80 bg-secondary/65 text-foreground/85 hover:border-primary/40"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-xs font-bold leading-tight">
                        {option.isAudio && (
                          <Music className="h-3 w-3 shrink-0 text-primary" />
                        )}
                        <span className="truncate">{option.label}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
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
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-secondary/75 px-3.5 text-xs font-bold text-foreground transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-45 cursor-pointer"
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
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(content, document.body);
  }
  return content;
}
