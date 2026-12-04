import { useCallback, useEffect, useState } from "react";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  Film,
  Gauge,
  HardDrive,
  ImagePlus,
  Layers,
  Loader2,
  Menu as MenuIcon,
  Minus,
  MonitorSmartphone,
  Palette,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Type,
  Wand2,
} from "lucide-react";
import {
  clearTemporaryCache,
  formatStorageBytes,
  inspectCacheStorage,
  type CacheStorageInfo,
} from "@/lib/cache-storage";
import {
  FONT_STYLE_PRESETS,
  getFontStylePreset,
  loadFontStyle,
  saveFontStyle,
  type FontStyleId,
} from "@/lib/font-style";
import {
  clampDisplayScale,
  clampTopBarOffset,
  DEFAULT_DISPLAY_SCALE,
  DEFAULT_TOP_BAR_OFFSET,
  describeDisplayScale,
  describeTopBarOffset,
  DISPLAY_SCALE_STEP,
  loadDisplayScale,
  loadTopBarOffset,
  MAX_DISPLAY_SCALE,
  MAX_TOP_BAR_OFFSET,
  MIN_DISPLAY_SCALE,
  MIN_TOP_BAR_OFFSET,
  saveDisplayScale,
  saveTopBarOffset,
  TOP_BAR_OFFSET_STEP,
} from "@/lib/display-scale";
import { useToast } from "@/hooks/use-toast";
import {
  applyThemeCustomization,
  clearThemeCustomization,
  loadThemeCustomization,
  type ThemeCustomization,
} from "@/lib/theme-customization";
import {
  getUiStyleMeta,
  isUiStyle,
  loadUiStyle,
  saveUiStyle,
  UI_STYLE_OPTIONS,
  type UiStyle,
} from "@/lib/ui-style";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  loadBounceAnimationEnabled,
  saveBounceAnimationEnabled,
} from "@/lib/bounce-animation";
import {
  getScreenTransitionMeta,
  isScreenTransition,
  loadScreenTransition,
  saveScreenTransition,
  SCREEN_TRANSITION_OPTIONS,
  type ScreenTransition,
} from "@/lib/screen-transitions";
import {
  DROPDOWN_ANIMATION_OPTIONS,
  getDropdownAnimationMeta,
  isDropdownAnimation,
  loadDropdownAnimation,
  loadDropdownSpeed,
  saveDropdownAnimation,
  saveDropdownSpeed,
  type DropdownAnimation,
  type DropdownSpeed,
} from "@/lib/dropdown-animations";
import {
  loadBrandingImages,
  saveBrandingImage,
  type BrandingImageKey,
  type BrandingImages,
} from "@/lib/app-branding";
import {
  loadVisualEffects,
  resolveEffectivePerformance,
  saveVisualEffects,
  type PerformanceMode,
  type VisualEffectsPreferences,
} from "@/lib/visual-effects";

const COLOR_PRESETS: {
  id: string;
  name: string;
  subtitle: string;
  colors: ThemeCustomization;
}[] = [
  {
    id: "default",
    name: "Ember (Default)",
    subtitle: "Warm signature orange on deep onyx",
    colors: {
      accent: "#f97316",
      background: "#0a0a0a",
      gradientEnabled: false,
      gradientEnd: "#7c2d12",
    },
  },
  {
    id: "midnight-control",
    name: "Midnight Control",
    subtitle: "iOS slate-teal frost & sky blue",
    colors: {
      accent: "#38bdf8",
      background: "#0c1824",
      gradientEnabled: true,
      gradientEnd: "#134e4a",
    },
  },
  {
    id: "ocean",
    name: "Ocean",
    subtitle: "Deep marine blue & cyan tide",
    colors: {
      accent: "#38bdf8",
      background: "#071a2e",
      gradientEnabled: true,
      gradientEnd: "#0e7490",
    },
  },
  {
    id: "forest",
    name: "Forest",
    subtitle: "Lush emerald canopy & moss",
    colors: {
      accent: "#4ade80",
      background: "#0b1b12",
      gradientEnabled: true,
      gradientEnd: "#166534",
    },
  },
  {
    id: "sakura",
    name: "Sakura",
    subtitle: "Soft rose blossom & plum dusk",
    colors: {
      accent: "#fb7185",
      background: "#24121b",
      gradientEnabled: true,
      gradientEnd: "#9d174d",
    },
  },
  {
    id: "violet",
    name: "Violet",
    subtitle: "Royal amethyst & twilight glow",
    colors: {
      accent: "#c084fc",
      background: "#171126",
      gradientEnabled: true,
      gradientEnd: "#5b21b6",
    },
  },
  {
    id: "sunset",
    name: "Sunset",
    subtitle: "Golden amber & crimson horizon",
    colors: {
      accent: "#fbbf24",
      background: "#24120d",
      gradientEnabled: true,
      gradientEnd: "#be123c",
    },
  },
  {
    id: "matcha",
    name: "Matcha Zen",
    subtitle: "Calm mint jade & charcoal",
    colors: {
      accent: "#34d399",
      background: "#0d1715",
      gradientEnabled: true,
      gradientEnd: "#115e59",
    },
  },
];

const UI_STYLE_PREVIEW_SWATCHES: Record<UiStyle, string> = {
  normal:
    "border-white/15 bg-zinc-900/90 shadow-[0_6px_14px_-4px_rgba(0,0,0,0.65)]",
  "liquid-glass":
    "border-white/40 bg-gradient-to-br from-white/25 via-slate-400/15 to-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]",
  "soft-glow":
    "border-primary/50 bg-gradient-to-br from-primary/20 via-zinc-900/90 to-primary/10 shadow-[0_0_16px_-2px_hsl(var(--primary)/0.45)]",
  minimal:
    "border-border bg-card shadow-none",
  "cyber-neon":
    "border-primary/70 bg-slate-950 shadow-[inset_0_1.5px_0_hsl(var(--primary)),0_0_14px_-3px_hsl(var(--primary)/0.5)]",
  "velvet-matte":
    "border-white/10 bg-zinc-800/90 shadow-[inset_0_2px_2px_rgba(255,255,255,0.14),inset_0_-2px_3px_rgba(0,0,0,0.45)]",
  "frosted-aurora":
    "border-white/25 bg-gradient-to-tr from-primary/25 via-cyan-400/15 to-violet-500/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]",
};

export default function Settings() {
  const [customization, setCustomization] = useState<ThemeCustomization | null>(
    () => loadThemeCustomization(),
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [screenTransition, setScreenTransition] = useState<ScreenTransition>(
    () => loadScreenTransition(),
  );
  const [transitionPreviewNonce, setTransitionPreviewNonce] = useState(0);
  const [transitionError, setTransitionError] = useState<string | null>(null);
  const [uiStyle, setUiStyle] = useState<UiStyle>(() => loadUiStyle());
  const [uiStyleError, setUiStyleError] = useState<string | null>(null);
  const [appliedDisplayScale, setAppliedDisplayScale] = useState<number>(() => loadDisplayScale());
  const [pendingDisplayScale, setPendingDisplayScale] = useState<number>(() => loadDisplayScale());
  const [appliedTopBarOffset, setAppliedTopBarOffset] = useState<number>(() => loadTopBarOffset());
  const [pendingTopBarOffset, setPendingTopBarOffset] = useState<number>(() => loadTopBarOffset());
  const [fontStyle, setFontStyle] = useState<FontStyleId>(() => loadFontStyle());
  const [bounceEnabled, setBounceEnabled] = useState<boolean>(() =>
    loadBounceAnimationEnabled(),
  );
  const [bounceError, setBounceError] = useState<string | null>(null);
  const [visualEffects, setVisualEffects] = useState<VisualEffectsPreferences>(() =>
    loadVisualEffects(),
  );
  const [dropdownAnimation, setDropdownAnimation] = useState<DropdownAnimation>(
    () => loadDropdownAnimation(),
  );
  const [dropdownAnimationError, setDropdownAnimationError] = useState<string | null>(null);
  const [dropdownSpeed, setDropdownSpeed] = useState<DropdownSpeed>(() => loadDropdownSpeed());
  const [dropdownSpeedError, setDropdownSpeedError] = useState<string | null>(null);
  const [brandingImages, setBrandingImages] = useState<BrandingImages>({
    banner: null,
    logo: null,
    launcherIcon: null,
  });
  const [brandingError, setBrandingError] = useState<string | null>(null);
  const [savingBrandingKey, setSavingBrandingKey] = useState<BrandingImageKey | null>(null);
  const [cacheInfo, setCacheInfo] = useState<CacheStorageInfo | null>(null);
  const [loadingCache, setLoadingCache] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const { toast } = useToast();

  const refreshCacheInfo = useCallback(async () => {
    setLoadingCache(true);
    try {
      const info = await inspectCacheStorage();
      setCacheInfo(info);
    } catch (error) {
      console.error("Could not inspect app cache.", error);
    } finally {
      setLoadingCache(false);
    }
  }, []);

  useEffect(() => {
    void refreshCacheInfo();
  }, [refreshCacheInfo]);

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      const beforeBytes = cacheInfo?.totalBytes ?? 0;
      const { freedBytes, clearedHistoryCount } = await clearTemporaryCache();
      const updated = await inspectCacheStorage();
      setCacheInfo(updated);
      const effectiveFreed = Math.max(freedBytes, Math.max(0, beforeBytes - updated.totalBytes));
      const didClear = effectiveFreed > 0 || clearedHistoryCount > 0;
      const details: string[] = [];
      if (effectiveFreed > 0) details.push(`freed ${formatStorageBytes(effectiveFreed)}`);
      if (clearedHistoryCount > 0) {
        details.push(
          `cleared ${clearedHistoryCount} history item${clearedHistoryCount === 1 ? "" : "s"}`,
        );
      }
      toast({
        title: didClear ? "Cache & history cleared" : "Cache is already clean",
        description: didClear
          ? `Successfully ${details.join(" and ")} without touching your saved videos or photos.`
          : "No temporary files or download history needed to be removed.",
      });
    } catch (error) {
      toast({
        title: "Could not clear cache",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setClearingCache(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    loadBrandingImages()
      .then((images) => {
        if (mounted) setBrandingImages(images);
      })
      .catch((error: unknown) => {
        console.error("Could not load app branding images.", error);
        if (mounted) setBrandingError("Could not load saved branding images. Image storage may be unavailable.");
      });
    return () => {
      mounted = false;
    };
  }, []);

  const colors = customization ?? {
    accent: "#f97316",
    background: "#0a0a0a",
    gradientEnabled: false,
    gradientEnd: "#7c2d12",
  };

  const selectedPresetObj = COLOR_PRESETS.find(
    ({ colors: preset }) =>
      preset.accent.toLowerCase() === colors.accent.toLowerCase() &&
      preset.background.toLowerCase() === colors.background.toLowerCase() &&
      preset.gradientEnabled === colors.gradientEnabled &&
      preset.gradientEnd.toLowerCase() === colors.gradientEnd.toLowerCase(),
  );
  const selectedPreset = selectedPresetObj?.id ?? (customization ? "custom" : "default");

  const updateCustomization = (next: ThemeCustomization) => {
    try {
      applyThemeCustomization(next);
      setCustomization(next);
      setSaveError(null);
    } catch (error) {
      console.error("Could not save the selected color theme.", error);
      setSaveError("Could not save the selected theme. Check that storage is available and try again.");
    }
  };

  const handleResetTheme = () => {
    try {
      clearThemeCustomization();
      setCustomization(null);
      setSaveError(null);
      toast({
        title: "Theme reset to Ember",
        description: "Restored default colors across HutaoTik.",
      });
    } catch (error) {
      console.error("Could not reset color theme.", error);
    }
  };

  const updateUiStyle = (value: string) => {
    if (!isUiStyle(value)) return;
    try {
      saveUiStyle(value);
      setUiStyle(value);
      setUiStyleError(null);
    } catch (error) {
      console.error("Could not save the UI style.", error);
      setUiStyleError("Could not save this UI style. Check that storage is available and try again.");
    }
  };

  const handleApplyDisplayScale = () => {
    const saved = saveDisplayScale(pendingDisplayScale);
    setAppliedDisplayScale(saved);
    setPendingDisplayScale(saved);
    toast({
      title: `Display size set to ${saved}%`,
      description:
        saved === DEFAULT_DISPLAY_SCALE
          ? "Restored standard layout sizing across HutaoTik."
          : `Layout scaled to ${saved}% (${describeDisplayScale(saved)}) for this device.`,
    });
  };

  const handleResetDisplayScale = () => {
    const saved = saveDisplayScale(DEFAULT_DISPLAY_SCALE);
    setAppliedDisplayScale(saved);
    setPendingDisplayScale(saved);
    toast({
      title: "Display size reset to 100%",
      description: "Restored default display sizing across HutaoTik.",
    });
  };

  const handleApplyTopBarOffset = () => {
    const saved = saveTopBarOffset(pendingTopBarOffset);
    setAppliedTopBarOffset(saved);
    setPendingTopBarOffset(saved);
    toast({
      title: `Top bar height set to ${saved}px`,
      description:
        saved === DEFAULT_TOP_BAR_OFFSET
          ? "Restored standard top position for HutaoTik & Menu."
          : `Moved HutaoTik & Menu buttons to ${saved}px from the top (${describeTopBarOffset(saved)}).`,
    });
  };

  const handleResetTopBarOffset = () => {
    const saved = saveTopBarOffset(DEFAULT_TOP_BAR_OFFSET);
    setAppliedTopBarOffset(saved);
    setPendingTopBarOffset(saved);
    toast({
      title: `Top bar height reset to ${DEFAULT_TOP_BAR_OFFSET}px`,
      description: "Restored default top header position.",
    });
  };

  const handleSelectFontStyle = (nextFont: FontStyleId) => {
    const preset = saveFontStyle(nextFont);
    setFontStyle(preset.id);
    toast({
      title: `Font changed to ${preset.name}`,
      description: preset.tagline,
    });
  };

  const updateBounceAnimation = (enabled: boolean) => {
    try {
      saveBounceAnimationEnabled(enabled);
      setBounceEnabled(enabled);
      setBounceError(null);
    } catch (error) {
      console.error("Could not save the bounce animation setting.", error);
      setBounceError("Could not save this animation setting. Check that storage is available and try again.");
    }
  };

  const updateVisualEffectsPref = (patch: Partial<VisualEffectsPreferences>) => {
    const saved = saveVisualEffects({ ...visualEffects, ...patch });
    setVisualEffects(saved);
  };

  const updateScreenTransition = (value: string) => {
    if (!isScreenTransition(value)) return;
    try {
      saveScreenTransition(value);
      setScreenTransition(value);
      setTransitionPreviewNonce((n) => n + 1);
      setTransitionError(null);
    } catch (error) {
      console.error("Could not save the screen transition.", error);
      setTransitionError("Could not save this transition. Check that storage is available and try again.");
    }
  };

  const updateDropdownAnimation = (value: string) => {
    if (!isDropdownAnimation(value)) return;
    try {
      saveDropdownAnimation(value);
      setDropdownAnimation(value);
      setDropdownAnimationError(null);
    } catch (error) {
      console.error("Could not save the dropdown animation.", error);
      setDropdownAnimationError("Could not save this dropdown animation. Check that storage is available and try again.");
    }
  };

  const updateDropdownSpeed = (value: string) => {
    if (value !== "slow" && value !== "normal" && value !== "fast") return;
    try {
      saveDropdownSpeed(value);
      setDropdownSpeed(value);
      setDropdownSpeedError(null);
    } catch (error) {
      console.error("Could not save the dropdown speed.", error);
      setDropdownSpeedError("Could not save this dropdown speed. Check that storage is available and try again.");
    }
  };

  const updateBrandingImage = async (key: BrandingImageKey, file: File | null) => {
    setSavingBrandingKey(key);
    try {
      const image = await saveBrandingImage(key, file);
      setBrandingImages((current) => ({ ...current, [key]: image }));
      setBrandingError(null);
    } catch (error) {
      console.error(`Could not save the ${key} image.`, error);
      setBrandingError(error instanceof Error ? error.message : "Could not save this image.");
    } finally {
      setSavingBrandingKey(null);
    }
  };

  const renderBrandingControl = (
    key: BrandingImageKey,
    title: string,
    description: string,
    shape: "wide" | "square",
  ) => (
    <div className="space-y-2 rounded-xl border border-border bg-background p-3">
      <div>
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {brandingImages[key] && (
        <img
          src={brandingImages[key] ?? undefined}
          alt={`${title} preview`}
          className={
            shape === "wide"
              ? "h-24 w-full rounded-lg border border-border object-cover"
              : "h-16 w-16 rounded-xl border border-border object-cover"
          }
        />
      )}
      <div className="flex flex-wrap gap-2">
        <label
          className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold transition-colors hover:border-primary/50 hover:text-foreground ${
            savingBrandingKey === key ? "pointer-events-none opacity-60" : ""
          }`}
        >
          <ImagePlus className="h-4 w-4 text-primary" />
          {savingBrandingKey === key ? "Saving…" : brandingImages[key] ? "Choose image" : "Upload image"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            disabled={savingBrandingKey === key}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) void updateBrandingImage(key, file);
              event.currentTarget.value = "";
            }}
          />
        </label>
        {brandingImages[key] && (
          <button
            type="button"
            disabled={savingBrandingKey === key}
            onClick={() => void updateBrandingImage(key, null)}
            className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:border-destructive/50 hover:text-destructive disabled:opacity-60"
          >
            <Trash2 className="h-4 w-4" />
            Reset
          </button>
        )}
      </div>
    </div>
  );

  const customBrandingCount = [
    brandingImages.banner,
    brandingImages.logo,
    brandingImages.launcherIcon,
  ].filter(Boolean).length;

  const effectivePerf = resolveEffectivePerformance(visualEffects.performanceMode);
  const activeStyleMeta = getUiStyleMeta(uiStyle);
  const activeDropdownMeta = getDropdownAnimationMeta(dropdownAnimation);
  const activeTransitionMeta = getScreenTransitionMeta(screenTransition);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <header className="space-y-2.5">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-2xl font-bold font-syne">
            <Palette className="h-6 w-6 text-primary" />
            Settings
          </h1>
          <p className="text-sm text-muted-foreground">
            Personalize appearance, animations, and device performance across HutaoTik.
          </p>
        </div>

        {/* Active Setup Summary Strip */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/35 bg-primary/12 px-2.5 py-1 text-[11px] font-semibold text-foreground">
            <Layers className="h-3 w-3 text-primary" />
            {activeStyleMeta.shortLabel}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/80 px-2.5 py-1 text-[11px] font-semibold text-foreground">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: colors.accent }}
            />
            {selectedPresetObj ? selectedPresetObj.name.replace(" (Default)", "") : "Custom Theme"}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/80 px-2.5 py-1 text-[11px] font-semibold text-foreground">
            <Gauge className="h-3 w-3 text-primary" />
            {effectivePerf === "lite" ? "Lite Smooth" : "High Visuals"}
          </span>
        </div>
      </header>

      <div className="space-y-3">
        {/* 1. Interface Style */}
        <details
          open
          className="animate-card-bounce-in settings-disclosure rounded-2xl border border-border bg-card px-4 shadow-sm"
          style={{ animationDelay: "0ms" }}
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span>
              <span className="flex flex-wrap items-center gap-2 text-base font-semibold text-card-foreground">
                <Layers className="h-4 w-4 text-primary" />
                Interface Style
                <span className="rounded-full border border-primary/30 bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
                  {activeStyleMeta.shortLabel}
                </span>
              </span>
              <span className="mt-1 block text-left text-xs font-normal text-muted-foreground">
                Choose how cards, menus, and glass surfaces render throughout the app.
              </span>
            </span>
            <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300" />
          </summary>
          <div className="space-y-3 pb-4">
            {/* Visual Interface Style Gallery */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {UI_STYLE_OPTIONS.map((option) => {
                const selected = uiStyle === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    data-testid={`ui-style-card-${option.id}`}
                    onClick={() => updateUiStyle(option.id)}
                    className={`group flex flex-col items-start gap-2 rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                      selected
                        ? "border-primary bg-primary/14 shadow-[0_6px_18px_-6px_hsl(var(--primary)/0.45)]"
                        : "border-border bg-background hover:border-primary/45"
                    }`}
                  >
                    <div
                      aria-hidden="true"
                      className={`w-full h-11 rounded-lg border p-2 flex flex-col justify-between ${UI_STYLE_PREVIEW_SWATCHES[option.id]}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="h-2 w-10 rounded-full bg-white/80" />
                        <span className="h-2.5 w-2.5 rounded-full bg-primary" />
                      </div>
                      <span className="h-1.5 w-14 rounded-full bg-white/45" />
                    </div>
                    <div className="w-full min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-bold text-foreground">
                          {option.shortLabel}
                        </span>
                        {selected && (
                          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground animate-pill-pop">
                            <Check className="h-2.5 w-2.5 stroke-[3]" />
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-muted-foreground">
                        {option.tagline}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <Select value={uiStyle} onValueChange={updateUiStyle}>
              <SelectTrigger aria-label="Interface style" className="h-10 rounded-xl bg-background">
                <SelectValue placeholder="Choose an interface style" />
              </SelectTrigger>
              <SelectContent>
                {UI_STYLE_OPTIONS.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {uiStyleError && (
              <p role="alert" className="text-xs text-destructive">
                {uiStyleError}
              </p>
            )}
          </div>
        </details>

        {/* 2. Themes & Custom Color Studio */}
        <details
          className="animate-card-bounce-in settings-disclosure rounded-2xl border border-border bg-card px-4 shadow-sm"
          style={{ animationDelay: "30ms" }}
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span>
              <span className="flex flex-wrap items-center gap-2 text-base font-semibold text-card-foreground">
                <Palette className="h-4 w-4 text-primary" />
                Themes
                <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: colors.accent }}
                  />
                  {selectedPresetObj ? selectedPresetObj.name.replace(" (Default)", "") : "Custom"}
                </span>
              </span>
              <span className="mt-1 block text-left text-xs font-normal text-muted-foreground">
                Choose a curated color palette or craft your own custom accent and surface colors.
              </span>
            </span>
            <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300" />
          </summary>
          <div className="space-y-3.5 pb-4">
            {/* Visual Theme Swatch Grid */}
            <div className="grid grid-cols-2 gap-2">
              {COLOR_PRESETS.map((preset) => {
                const isSelected = selectedPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`theme-card-${preset.id}`}
                    onClick={() => updateCustomization(preset.colors)}
                    className={`group flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                      isSelected
                        ? "border-primary bg-primary/14 shadow-[0_6px_18px_-6px_hsl(var(--primary)/0.45)]"
                        : "border-border bg-background hover:border-primary/45"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="theme-preset-swatch h-8 w-8 shrink-0 rounded-lg border border-white/20 shadow-inner group-hover:scale-105"
                      style={{
                        background: preset.colors.gradientEnabled
                          ? `linear-gradient(135deg, ${preset.colors.accent} 0%, ${preset.colors.gradientEnd} 58%, ${preset.colors.background} 100%)`
                          : `linear-gradient(135deg, ${preset.colors.accent} 0%, ${preset.colors.background} 100%)`,
                      }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-bold text-foreground">
                        {preset.name.replace(" (Default)", "")}
                      </span>
                      <span className="block truncate text-[10px] text-muted-foreground">
                        {preset.subtitle}
                      </span>
                    </span>
                    {isSelected && (
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground animate-pill-pop">
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div>
              <label htmlFor="theme-preset" className="mb-1.5 block text-xs font-semibold text-foreground">
                Color theme preset
              </label>
              <Select
                value={selectedPreset}
                onValueChange={(value) => {
                  if (value === "custom") return;
                  const preset = COLOR_PRESETS.find((item) => item.id === value);
                  if (preset) updateCustomization(preset.colors);
                }}
              >
                <SelectTrigger id="theme-preset" aria-label="Color theme" className="h-10 rounded-xl bg-background">
                  <SelectValue placeholder="Choose a theme" />
                </SelectTrigger>
                <SelectContent>
                  {selectedPreset === "custom" && <SelectItem value="custom" disabled>Custom theme</SelectItem>}
                  {COLOR_PRESETS.map(({ id, name, colors: preset }) => (
                    <SelectItem key={id} value={id}>
                      <span className="inline-flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="theme-preset-swatch h-3.5 w-3.5 rounded-full border border-border"
                          style={{
                            background: preset.gradientEnabled
                              ? `linear-gradient(135deg, ${preset.accent}, ${preset.gradientEnd})`
                              : preset.accent,
                          }}
                        />
                        {name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Custom Accent & Surface Color Studio */}
            <div className="space-y-3 rounded-xl border border-border bg-background p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-foreground">Custom Palette Mixer</span>
                {customization && (
                  <button
                    type="button"
                    onClick={handleResetTheme}
                    className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[10px] font-semibold text-muted-foreground hover:border-primary/40 hover:text-foreground cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset default
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card/70 px-2.5 py-2 cursor-pointer">
                  <span className="min-w-0">
                    <span className="block text-[11px] font-semibold text-foreground">Accent</span>
                    <span className="block font-mono text-[10px] uppercase text-muted-foreground">
                      {colors.accent}
                    </span>
                  </span>
                  <input
                    type="color"
                    aria-label="Custom accent color"
                    value={colors.accent}
                    onChange={(e) =>
                      updateCustomization({ ...colors, accent: e.currentTarget.value })
                    }
                    className="h-7 w-9 cursor-pointer rounded border border-white/20 bg-transparent p-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card/70 px-2.5 py-2 cursor-pointer">
                  <span className="min-w-0">
                    <span className="block text-[11px] font-semibold text-foreground">Surface</span>
                    <span className="block font-mono text-[10px] uppercase text-muted-foreground">
                      {colors.background}
                    </span>
                  </span>
                  <input
                    type="color"
                    aria-label="Custom background color"
                    value={colors.background}
                    onChange={(e) =>
                      updateCustomization({ ...colors, background: e.currentTarget.value })
                    }
                    className="h-7 w-9 cursor-pointer rounded border border-white/20 bg-transparent p-0"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between gap-3 pt-0.5">
                <label htmlFor="theme-gradient-switch" className="cursor-pointer">
                  <span className="block text-xs font-semibold text-foreground">Ambient Gradient Blend</span>
                  <span className="block text-[10px] text-muted-foreground">
                    Infuse subtle dual-tone color depth into the backdrop.
                  </span>
                </label>
                <Switch
                  id="theme-gradient-switch"
                  checked={colors.gradientEnabled}
                  onCheckedChange={(checked) =>
                    updateCustomization({ ...colors, gradientEnabled: checked })
                  }
                  aria-label="Ambient gradient blend"
                />
              </div>
            </div>

            {saveError && (
              <p role="alert" className="text-xs text-destructive">
                {saveError}
              </p>
            )}
          </div>
        </details>

        {/* 3. Performance, Bounce & Subtle Visual Effects */}
        <div
          className="animate-card-bounce-in rounded-2xl border border-border bg-card p-4 shadow-sm space-y-3.5"
          style={{ animationDelay: "55ms" }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-card-foreground">
                <Gauge className="h-4 w-4 text-primary" />
                Performance &amp; Visual Effects
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Keep animations silky-smooth on every device or reduce GPU blur on older phones.
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-primary/30 bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
              {visualEffects.performanceMode === "auto"
                ? `Auto (${effectivePerf === "lite" ? "Lite" : "60fps"})`
                : visualEffects.performanceMode === "lite"
                  ? "Lite Smooth"
                  : "High Visuals"}
            </span>
          </div>

          {/* 3-Way Performance Mode Selector */}
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-background p-1">
            {(
              [
                { id: "auto" as PerformanceMode, label: "Auto Smooth", hint: "Smart detect" },
                { id: "high" as PerformanceMode, label: "High Visuals", hint: "Full glass & glow" },
                { id: "lite" as PerformanceMode, label: "Low-End Saver", hint: "Zero lag mode" },
              ]
            ).map((mode) => {
              const active = visualEffects.performanceMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  data-testid={`perf-mode-${mode.id}`}
                  onClick={() => updateVisualEffectsPref({ performanceMode: mode.id })}
                  className={`rounded-lg px-2 py-2 text-center transition-all cursor-pointer ${
                    active
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span className="block text-[11px] font-bold leading-tight">{mode.label}</span>
                  <span
                    className={`mt-0.5 block text-[9px] leading-tight ${
                      active ? "text-primary-foreground/85" : "text-muted-foreground"
                    }`}
                  >
                    {mode.hint}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="space-y-2.5 divide-y divide-border/60 rounded-xl border border-border bg-background p-3">
            <div className="flex items-center justify-between gap-4">
              <label htmlFor="bounce-animations-switch" className="cursor-pointer">
                <span className="block text-sm font-semibold text-foreground">Bounce Animations</span>
                <span className="mt-0.5 block text-left text-[11px] font-normal text-muted-foreground">
                  Tactile spring physics on cards, buttons, popups, menus, and screens.
                </span>
              </label>
              <Switch
                id="bounce-animations-switch"
                checked={bounceEnabled}
                onCheckedChange={updateBounceAnimation}
                aria-label="Bounce animations"
              />
            </div>

            <div className="flex items-center justify-between gap-4 pt-2.5">
              <label htmlFor="press-sheen-switch" className="cursor-pointer">
                <span className="block text-sm font-semibold text-foreground">Interactive Tap Sheen</span>
                <span className="mt-0.5 block text-left text-[11px] font-normal text-muted-foreground">
                  Subtle luminous highlight under your finger when tapping controls.
                </span>
              </label>
              <Switch
                id="press-sheen-switch"
                checked={visualEffects.pressSheen}
                onCheckedChange={(checked) => updateVisualEffectsPref({ pressSheen: checked })}
                aria-label="Interactive tap sheen"
              />
            </div>

            <div className="flex items-center justify-between gap-4 pt-2.5">
              <label htmlFor="ambient-glow-switch" className="cursor-pointer">
                <span className="block text-sm font-semibold text-foreground">Ambient Backdrop Orbs</span>
                <span className="mt-0.5 block text-left text-[11px] font-normal text-muted-foreground">
                  Soft floating color depth behind Liquid Glass surfaces.
                </span>
              </label>
              <Switch
                id="ambient-glow-switch"
                checked={visualEffects.ambientGlow}
                onCheckedChange={(checked) => updateVisualEffectsPref({ ambientGlow: checked })}
                aria-label="Ambient backdrop orbs"
              />
            </div>
          </div>

          {bounceError && (
            <p role="alert" className="text-xs text-destructive">
              {bounceError}
            </p>
          )}
        </div>

        {/* 4. Dropdown Animation & Live Menu Playground */}
        <details
          className="animate-card-bounce-in settings-disclosure rounded-2xl border border-border bg-card px-4 shadow-sm"
          style={{ animationDelay: "80ms" }}
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span>
              <span className="flex flex-wrap items-center gap-2 text-base font-semibold text-card-foreground">
                <Sparkles className="h-4 w-4 text-primary" />
                Dropdown Animation
                <span className="rounded-full border border-primary/30 bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
                  {activeDropdownMeta.shortLabel} · {dropdownSpeed}
                </span>
              </span>
              <span className="mt-1 block text-left text-xs font-normal text-muted-foreground">
                Customize how menus unfold, stagger items, and respond to taps.
              </span>
            </span>
            <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300" />
          </summary>
          <div className="space-y-3 pb-4">
            {/* Quick Chip Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {DROPDOWN_ANIMATION_OPTIONS.map((option) => {
                const selected = dropdownAnimation === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => updateDropdownAnimation(option.id)}
                    className={`rounded-xl border px-2.5 py-2 text-left transition-all cursor-pointer ${
                      selected
                        ? "border-primary bg-primary/14 text-foreground"
                        : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-1 text-xs font-bold">
                      <span>{option.shortLabel}</span>
                      {selected && <Check className="h-3 w-3 text-primary" />}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                      {option.description}
                    </span>
                  </button>
                );
              })}
            </div>

            <Select value={dropdownAnimation} onValueChange={updateDropdownAnimation}>
              <SelectTrigger aria-label="Dropdown animation" className="h-10 rounded-xl bg-background">
                <SelectValue placeholder="Choose a dropdown animation" />
              </SelectTrigger>
              <SelectContent>
                {DROPDOWN_ANIMATION_OPTIONS.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {!bounceEnabled && dropdownAnimation === "bounce" && (
              <p className="text-xs text-muted-foreground">
                Using smooth fade while Bounce Animations is turned off.
              </p>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-foreground" id="dropdown-speed-label">
                Animation speed
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: "slow" as DropdownSpeed, label: "Slow", detail: "Floaty" },
                    { id: "normal" as DropdownSpeed, label: "Normal", detail: "Balanced" },
                    { id: "fast" as DropdownSpeed, label: "Fast", detail: "Snappy" },
                  ]
                ).map((spd) => {
                  const selected = dropdownSpeed === spd.id;
                  return (
                    <button
                      key={spd.id}
                      type="button"
                      onClick={() => updateDropdownSpeed(spd.id)}
                      className={`rounded-xl border py-2 px-2 text-center transition-all cursor-pointer ${
                        selected
                          ? "border-primary bg-primary/14 text-primary font-bold"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <span className="block text-xs font-bold">{spd.label}</span>
                      <span className="block text-[10px] text-muted-foreground">{spd.detail}</span>
                    </button>
                  );
                })}
              </div>
              <Select value={dropdownSpeed} onValueChange={updateDropdownSpeed}>
                <SelectTrigger
                  aria-labelledby="dropdown-speed-label"
                  aria-label="Dropdown animation speed"
                  className="h-10 rounded-xl bg-background"
                >
                  <SelectValue placeholder="Choose animation speed" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="slow">Slow — relaxed and floaty</SelectItem>
                  <SelectItem value="normal">Normal — balanced</SelectItem>
                  <SelectItem value="fast">Fast — quick and snappy</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Interactive Live Dropdown Test Playground */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/8 p-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground">Live Menu Playground</p>
                <p className="text-[11px] text-muted-foreground">
                  Tap Preview Menu to test {activeDropdownMeta.shortLabel} ({dropdownSpeed}).
                </p>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="group inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-primary-foreground shadow-sm cursor-pointer"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    Preview Menu
                    <ChevronDown className="h-3.5 w-3.5 transition-transform duration-200 group-data-[state=open]:rotate-180" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                    Sample Menu Items
                  </DropdownMenuLabel>
                  <DropdownMenuItem>
                    <Sparkles className="h-4 w-4 text-primary" />
                    <span>HD Video No Watermark</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Wand2 className="h-4 w-4 text-primary" />
                    <span>Convert to MP3 Audio</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Layers className="h-4 w-4 text-primary" />
                    <span>Save Slideshow ZIP</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {dropdownAnimationError && (
              <p role="alert" className="text-xs text-destructive">
                {dropdownAnimationError}
              </p>
            )}
            {dropdownSpeedError && (
              <p role="alert" className="text-xs text-destructive">
                {dropdownSpeedError}
              </p>
            )}
          </div>
        </details>

        {/* 5. Screen Transitions & Live Preview Stage */}
        <details
          className="animate-card-bounce-in settings-disclosure rounded-2xl border border-border bg-card px-4 shadow-sm"
          style={{ animationDelay: "110ms" }}
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span>
              <span className="flex flex-wrap items-center gap-2 text-base font-semibold text-card-foreground">
                <Film className="h-4 w-4 text-primary" />
                Screen Transitions
                <span className="rounded-full border border-primary/30 bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
                  {activeTransitionMeta.shortLabel}
                </span>
              </span>
              <span className="mt-1 block text-left text-xs font-normal text-muted-foreground">
                Choose how pages animate when navigating between sections.
              </span>
            </span>
            <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300" />
          </summary>
          <div className="space-y-3 pb-4">
            {/* Live Transition Stage */}
            <div className="rounded-xl border border-border bg-background p-3 space-y-2.5 overflow-hidden">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-foreground">
                  Preview: {activeTransitionMeta.shortLabel}
                </span>
                <button
                  type="button"
                  onClick={() => setTransitionPreviewNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/12 px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-primary/20 cursor-pointer"
                >
                  <Play className="h-3 w-3 fill-current" />
                  Replay
                </button>
              </div>
              <div className="relative h-20 rounded-lg border border-border/70 bg-card/50 p-2.5 overflow-hidden flex items-center">
                <div
                  key={`${screenTransition}-${transitionPreviewNonce}`}
                  className={`w-full rounded-lg border border-primary/35 bg-card p-2.5 shadow-sm flex items-center justify-between ${
                    screenTransition === "none"
                      ? ""
                      : `screen-transition screen-transition--${screenTransition}`
                  }`}
                >
                  <div className="space-y-1">
                    <span className="block h-2 w-24 rounded-full bg-primary/70" />
                    <span className="block h-1.5 w-36 rounded-full bg-muted-foreground/40" />
                  </div>
                  <span className="rounded-md bg-primary/20 px-2 py-1 text-[10px] font-bold text-primary">
                    HutaoTik
                  </span>
                </div>
              </div>
            </div>

            {/* Transition Chip Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {SCREEN_TRANSITION_OPTIONS.map((option) => {
                const selected = screenTransition === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => updateScreenTransition(option.id)}
                    className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition-all cursor-pointer flex items-center justify-between gap-1 ${
                      selected
                        ? "border-primary bg-primary/14 text-primary"
                        : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    }`}
                  >
                    <span className="truncate">{option.shortLabel}</span>
                    {selected && <Check className="h-3 w-3 shrink-0" />}
                  </button>
                );
              })}
            </div>

            <Select value={screenTransition} onValueChange={updateScreenTransition}>
              <SelectTrigger aria-label="Screen transition" className="h-10 rounded-xl bg-background">
                <SelectValue placeholder="Choose a transition" />
              </SelectTrigger>
              <SelectContent>
                {SCREEN_TRANSITION_OPTIONS.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {!bounceEnabled && (screenTransition === "bounce" || screenTransition === "elastic") && (
              <p className="text-xs text-muted-foreground">
                Using Fade while Bounce Animations is turned off.
              </p>
            )}

            {transitionError && (
              <p role="alert" className="text-xs text-destructive">
                {transitionError}
              </p>
            )}
          </div>
        </details>

        {/* 6. Display Size & Top Bar */}
        <details
          className="animate-card-bounce-in settings-disclosure rounded-2xl border border-border bg-card px-4 shadow-sm"
          style={{ animationDelay: "140ms" }}
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span>
              <span className="flex flex-wrap items-center gap-2 text-base font-semibold text-card-foreground">
                <MonitorSmartphone className="h-4 w-4 text-primary" />
                Display Size &amp; Top Bar
                <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-bold text-primary">
                  {appliedDisplayScale}%
                </span>
                {appliedTopBarOffset !== DEFAULT_TOP_BAR_OFFSET && (
                  <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-bold text-primary">
                    Top {appliedTopBarOffset}px
                  </span>
                )}
              </span>
              <span className="mt-1 block text-left text-xs font-normal text-muted-foreground">
                Adjust layout scale and the vertical height of the top HutaoTik &amp; Menu buttons.
              </span>
            </span>
            <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300" />
          </summary>
          <div className="space-y-3 pb-4">
            <div className="rounded-xl border border-border bg-background p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-base font-extrabold text-foreground">
                    {pendingDisplayScale}%
                  </span>
                  <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    {describeDisplayScale(pendingDisplayScale)}
                  </span>
                </div>
                {pendingDisplayScale !== appliedDisplayScale ? (
                  <span className="rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                    Preview · Tap Apply
                  </span>
                ) : (
                  <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                    Active
                  </span>
                )}
              </div>

              <div
                className="rounded-lg border border-border/70 bg-card/60 p-2.5 overflow-hidden"
                style={{ fontSize: `${(16 * pendingDisplayScale) / 100}px` }}
              >
                <div className="flex items-center justify-between gap-[0.5em]">
                  <span className="font-syne font-bold text-foreground" style={{ fontSize: "0.95em" }}>
                    Hutao<span className="text-primary">Tik</span>
                  </span>
                  <span
                    className="inline-flex items-center gap-[0.25em] rounded-md border border-primary/40 bg-primary/15 px-[0.55em] py-[0.2em] font-semibold text-primary"
                    style={{ fontSize: "0.68em" }}
                  >
                    Menu ▾
                  </span>
                </div>
                <p className="mt-[0.45em] text-muted-foreground" style={{ fontSize: "0.75em", lineHeight: 1.35 }}>
                  Sample layout text and buttons at {pendingDisplayScale}% display scale.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  aria-label="Decrease display size"
                  disabled={pendingDisplayScale <= MIN_DISPLAY_SCALE}
                  onClick={() =>
                    setPendingDisplayScale((current) =>
                      clampDisplayScale(current - DISPLAY_SCALE_STEP),
                    )
                  }
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <Slider
                  aria-label="Display size slider"
                  min={MIN_DISPLAY_SCALE}
                  max={MAX_DISPLAY_SCALE}
                  step={DISPLAY_SCALE_STEP}
                  value={[pendingDisplayScale]}
                  onValueChange={(values) => {
                    const next = values[0];
                    if (typeof next === "number") {
                      setPendingDisplayScale(clampDisplayScale(next));
                    }
                  }}
                  className="flex-1 py-2"
                />
                <button
                  type="button"
                  aria-label="Increase display size"
                  disabled={pendingDisplayScale >= MAX_DISPLAY_SCALE}
                  onClick={() =>
                    setPendingDisplayScale((current) =>
                      clampDisplayScale(current + DISPLAY_SCALE_STEP),
                    )
                  }
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-1 px-1">
                {[65, 75, 85, 100, 110].map((mark) => (
                  <button
                    key={mark}
                    type="button"
                    onClick={() => setPendingDisplayScale(mark)}
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                      pendingDisplayScale === mark
                        ? "bg-primary/20 text-primary"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {mark}%
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                data-testid="apply-display-scale"
                onClick={handleApplyDisplayScale}
                disabled={pendingDisplayScale === appliedDisplayScale}
                className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {pendingDisplayScale === appliedDisplayScale
                  ? `Applied (${appliedDisplayScale}%)`
                  : `Apply Display Size (${pendingDisplayScale}%)`}
              </button>
              {(appliedDisplayScale !== DEFAULT_DISPLAY_SCALE ||
                pendingDisplayScale !== DEFAULT_DISPLAY_SCALE) && (
                <button
                  type="button"
                  onClick={handleResetDisplayScale}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset 100%
                </button>
              )}
            </div>

            <div className="border-t border-border/70 pt-4 mt-2 space-y-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-card-foreground">
                  <ArrowUpDown className="h-3.5 w-3.5 text-primary" />
                  Top Buttons Height
                </div>
                <p className="text-xs text-muted-foreground">
                  Move the top HutaoTik &amp; Menu buttons higher or lower to clear notches and status bars.
                </p>
              </div>

              <div className="rounded-xl border border-border bg-background p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-base font-extrabold text-foreground">
                      {pendingTopBarOffset}px
                    </span>
                    <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                      {describeTopBarOffset(pendingTopBarOffset)}
                    </span>
                  </div>
                  {pendingTopBarOffset !== appliedTopBarOffset ? (
                    <span className="rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                      Preview · Tap Apply
                    </span>
                  ) : (
                    <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                      Active
                    </span>
                  )}
                </div>

                <div className="relative h-28 rounded-lg border border-border/70 bg-gradient-to-b from-primary/20 via-card/85 to-background overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1.5 left-1/2 -translate-x-1/2 h-1.5 w-14 rounded-full bg-white/20"
                  />
                  <div
                    className="flex items-center justify-between px-3 transition-[padding] duration-150"
                    style={{
                      paddingTop: `${Math.round((pendingTopBarOffset / MAX_TOP_BAR_OFFSET) * 62 + 8)}px`,
                    }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-5 w-5 rounded-md border border-white/25 bg-primary/35 inline-block" />
                      <span className="font-syne text-xs font-bold text-foreground">HutaoTik</span>
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg border border-white/25 bg-black/55 px-2 py-1 text-[10px] font-semibold text-white">
                      <MenuIcon className="h-3 w-3 text-primary" />
                      Menu
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    aria-label="Move top buttons higher"
                    disabled={pendingTopBarOffset <= MIN_TOP_BAR_OFFSET}
                    onClick={() =>
                      setPendingTopBarOffset((current) =>
                        clampTopBarOffset(current - TOP_BAR_OFFSET_STEP),
                      )
                    }
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-40"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <Slider
                    aria-label="Top buttons height slider"
                    min={MIN_TOP_BAR_OFFSET}
                    max={MAX_TOP_BAR_OFFSET}
                    step={TOP_BAR_OFFSET_STEP}
                    value={[pendingTopBarOffset]}
                    onValueChange={(values) => {
                      const next = values[0];
                      if (typeof next === "number") {
                        setPendingTopBarOffset(clampTopBarOffset(next));
                      }
                    }}
                    className="flex-1 py-2"
                  />
                  <button
                    type="button"
                    aria-label="Move top buttons lower"
                    disabled={pendingTopBarOffset >= MAX_TOP_BAR_OFFSET}
                    onClick={() =>
                      setPendingTopBarOffset((current) =>
                        clampTopBarOffset(current + TOP_BAR_OFFSET_STEP),
                      )
                    }
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-1 px-1">
                  {[0, 16, 32, 48, 72, 96].map((mark) => (
                    <button
                      key={mark}
                      type="button"
                      onClick={() => setPendingTopBarOffset(mark)}
                      className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                        pendingTopBarOffset === mark
                          ? "bg-primary/20 text-primary"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {mark}px
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  data-testid="apply-top-bar-offset"
                  onClick={handleApplyTopBarOffset}
                  disabled={pendingTopBarOffset === appliedTopBarOffset}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Check className="h-4 w-4" />
                  {pendingTopBarOffset === appliedTopBarOffset
                    ? `Applied (${appliedTopBarOffset}px)`
                    : `Apply Top Height (${pendingTopBarOffset}px)`}
                </button>
                {(appliedTopBarOffset !== DEFAULT_TOP_BAR_OFFSET ||
                  pendingTopBarOffset !== DEFAULT_TOP_BAR_OFFSET) && (
                  <button
                    type="button"
                    onClick={handleResetTopBarOffset}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset {DEFAULT_TOP_BAR_OFFSET}px
                  </button>
                )}
              </div>
            </div>
          </div>
        </details>

        {/* 7. Font Style */}
        <details
          className="animate-card-bounce-in settings-disclosure rounded-2xl border border-border bg-card px-4 shadow-sm"
          style={{ animationDelay: "165ms" }}
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span>
              <span className="flex flex-wrap items-center gap-2 text-base font-semibold text-card-foreground">
                <Type className="h-4 w-4 text-primary" />
                Font Style
                <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                  {getFontStylePreset(fontStyle).name}
                </span>
              </span>
              <span className="mt-1 block text-left text-xs font-normal text-muted-foreground">
                Switch between multiple modern font pairings across the entire app.
              </span>
            </span>
            <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300" />
          </summary>
          <div className="space-y-2.5 pb-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {FONT_STYLE_PRESETS.map((preset) => {
                const selected = fontStyle === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`font-option-${preset.id}`}
                    onClick={() => handleSelectFontStyle(preset.id)}
                    className={`group flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all cursor-pointer ${
                      selected
                        ? "border-primary bg-primary/12 shadow-[0_6px_18px_-6px_hsl(var(--primary)/0.45)]"
                        : "border-border bg-background hover:border-primary/45 hover:bg-card/80"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span
                        className="text-sm font-bold text-foreground leading-tight"
                        style={{ fontFamily: preset.display }}
                      >
                        {preset.name}
                      </span>
                      {selected && (
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm animate-pill-pop">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <span
                      className="text-xs font-medium text-foreground/85"
                      style={{ fontFamily: preset.display }}
                    >
                      Download anything.
                    </span>
                    <span
                      className="text-[11px] leading-snug text-muted-foreground"
                      style={{ fontFamily: preset.sans }}
                    >
                      {preset.tagline}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </details>

        {/* 8. App Branding */}
        <details
          className="animate-card-bounce-in settings-disclosure rounded-2xl border border-border bg-card px-4 shadow-sm"
          style={{ animationDelay: "190ms" }}
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span>
              <span className="flex flex-wrap items-center gap-2 text-base font-semibold text-card-foreground">
                <ImagePlus className="h-4 w-4 text-primary" />
                App Branding
                <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                  {customBrandingCount > 0 ? `${customBrandingCount} Custom` : "Default"}
                </span>
              </span>
              <span className="mt-1 block text-left text-xs font-normal text-muted-foreground">
                Customize the lobby artwork and in-app logos.
              </span>
            </span>
            <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300" />
          </summary>
          <div className="space-y-3 pb-4">
            <div className="space-y-3">
              {renderBrandingControl("banner", "Lobby banner", "Wide image displayed behind the lobby header.", "wide")}
              {renderBrandingControl("logo", "In-app logo", "Used in the app header and startup screen.", "square")}
              {renderBrandingControl(
                "launcherIcon",
                "APK launcher icon",
                "Saved as your desired launcher artwork. Changing an installed Android app icon requires a new APK build.",
                "square",
              )}
            </div>
            {brandingError && (
              <p role="alert" className="text-xs text-destructive">
                {brandingError}
              </p>
            )}
          </div>
        </details>

        {/* 9. Storage & Cache */}
        <details
          className="animate-card-bounce-in settings-disclosure rounded-2xl border border-border bg-card px-4 shadow-sm"
          style={{ animationDelay: "215ms" }}
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span>
              <span className="flex items-center gap-2 text-base font-semibold text-card-foreground">
                <HardDrive className="h-4 w-4 text-primary" />
                Storage &amp; Cache
                {cacheInfo && (
                  <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-bold text-primary">
                    {cacheInfo.totalBytes > 0 ? formatStorageBytes(cacheInfo.totalBytes) : "Clean"}
                  </span>
                )}
              </span>
              <span className="mt-1 block text-left text-xs font-normal text-muted-foreground">
                Inspect and clear temporary cache files and saved download history.
              </span>
            </span>
            <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300" />
          </summary>
          <div className="space-y-3 pb-4">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background p-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Cache &amp; History Size
                </p>
                <p className="mt-0.5 font-mono text-lg font-extrabold text-foreground">
                  {loadingCache && !cacheInfo
                    ? "Scanning…"
                    : formatStorageBytes(cacheInfo?.totalBytes ?? 0)}
                </p>
                {cacheInfo && (
                  <p className="text-[11px] text-muted-foreground">
                    {cacheInfo.isNative
                      ? `${cacheInfo.fileCount} temp file${cacheInfo.fileCount === 1 ? "" : "s"} · `
                      : ""}
                    {cacheInfo.historyCount} history item{cacheInfo.historyCount === 1 ? "" : "s"}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void refreshCacheInfo()}
                disabled={loadingCache || clearingCache}
                aria-label="Refresh cache storage size"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${loadingCache ? "animate-spin" : ""}`} />
              </button>
            </div>

            {cacheInfo && (
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-border bg-background/70 p-2.5">
                  <p className="text-[10px] font-semibold text-muted-foreground">TaoCompress</p>
                  <p className="mt-0.5 font-mono text-xs font-bold text-foreground">
                    {formatStorageBytes(cacheInfo.breakdown.compressedVideos)}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-background/70 p-2.5">
                  <p className="text-[10px] font-semibold text-muted-foreground">Temp Downloads</p>
                  <p className="mt-0.5 font-mono text-xs font-bold text-foreground">
                    {formatStorageBytes(cacheInfo.breakdown.tempDownloads)}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-background/70 p-2.5">
                  <p className="text-[10px] font-semibold text-muted-foreground">Update APKs</p>
                  <p className="mt-0.5 font-mono text-xs font-bold text-foreground">
                    {formatStorageBytes(cacheInfo.breakdown.updateApks)}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-background/70 p-2.5">
                  <p className="text-[10px] font-semibold text-muted-foreground">Download History</p>
                  <p className="mt-0.5 font-mono text-xs font-bold text-foreground">
                    {cacheInfo.historyCount} item{cacheInfo.historyCount === 1 ? "" : "s"} (
                    {formatStorageBytes(cacheInfo.breakdown.historyBytes)})
                  </p>
                </div>
              </div>
            )}

            <p className="text-xs leading-relaxed text-muted-foreground">
              Clears temporary working files and your Download History list. Your saved videos, photos, preferences, and built-in downloader tools stay untouched.
            </p>

            <button
              type="button"
              onClick={() => void handleClearCache()}
              disabled={
                clearingCache ||
                (cacheInfo !== null &&
                  cacheInfo.totalBytes === 0 &&
                  cacheInfo.fileCount === 0 &&
                  cacheInfo.historyCount === 0)
              }
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-primary/40 bg-primary/10 px-4 text-xs font-bold text-primary transition-colors hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {clearingCache ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Clearing Cache &amp; History…
                </>
              ) : (
                <>
                  <Trash2 className="h-4 w-4" />
                  Clear Cache &amp; Download History
                </>
              )}
            </button>
          </div>
        </details>
      </div>
    </div>
  );
}
