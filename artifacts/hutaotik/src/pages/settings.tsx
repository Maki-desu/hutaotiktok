import { useCallback, useEffect, useState } from "react";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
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
  PictureInPicture2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sliders,
  Smile,
  Snowflake,
  Sparkles,
  Trash2,
  Type,
  Wand2,
  Zap,
} from "lucide-react";
import {
  clearTemporaryCache,
  formatStorageBytes,
  inspectCacheStorage,
  type CacheStorageInfo,
} from "@/lib/cache-storage";
import {
  ensureExtraFontFamiliesLoaded,
  FONT_STYLE_PRESETS,
  getFontStylePreset,
  loadFontStyle,
  saveFontStyle,
  type FontStyleId,
} from "@/lib/font-style";
import {
  COMPANION_CATEGORY_OPTIONS,
  COMPANION_CHARACTER_OPTIONS,
  COMPANION_POSES,
  getCompanionCharacterMeta,
  getCompanionPoseAsset,
  getCompanionsByCategory,
  getCompanionTheme,
  loadCompanionCharacter,
  loadCompanionThemeSync,
  onCompanionCharacterChanged,
  saveCompanionCharacter,
  saveCompanionThemeSync,
  type CompanionCategoryId,
  type CompanionCharacterId,
  type CompanionCharacterMeta,
} from "@/lib/companion-character";
import {
  addCustomCompanionBrandingAsset,
  getCompanionBrandingPack,
  getSelectedCompanionAsset,
  isActiveCompanionCharacterId,
  loadCompanionBrandingSelections,
  loadCompanionBrandingSync,
  loadCustomCompanionBrandingAssets,
  onCompanionBrandingChanged,
  removeCustomCompanionBrandingAsset,
  saveCompanionBrandingSelection,
  saveCompanionBrandingSync,
  type CompanionBrandingKind,
  type CompanionBrandingSelections,
  type CustomCompanionBrandingMap,
} from "@/lib/companion-branding";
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
import { useHutaoMediaPicker } from "@/components/hutaotik-media-picker";
import { saveSnowHiddenByUser, useSeasonalTheme } from "@/lib/seasonal-theme";
import {
  applyExternalAppIdentity,
  loadExternalIdentitySync,
  saveExternalIdentitySync,
  supportsNativeLauncherIdentity,
} from "@/lib/external-app-identity";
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SettingsAccordion } from "@/components/settings-accordion";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { isDesktopPcEdition, isWebEdition } from "@/lib/web-edition";
import {
  loadBounceAnimationEnabled,
  saveBounceAnimationEnabled,
} from "@/lib/bounce-animation";
import {
  loadScrollRevealEnabled,
  saveScrollRevealEnabled,
} from "@/lib/scroll-reveal";
import {
  getTapEffectOption,
  loadTapEffect,
  saveTapEffect,
  spawnTapEffectAt,
  TAP_EFFECT_OPTIONS,
  type TapEffectId,
} from "@/lib/tap-effects";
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
import {
  loadCompanionReactionsEnabled,
  saveCompanionReactionsEnabled,
} from "@/lib/companion-quotes";
import { requestOnboardingReplay } from "@/lib/onboarding";
import {
  FAST_LANE_DEFAULT_QUALITY_OPTIONS,
  loadShareFastLanePrefs,
  saveShareFastLanePrefs,
  syncShareFastLaneThemeToAndroid,
  type FastLaneDefaultQuality,
  type ShareFastLanePrefs,
} from "@/lib/share-fast-lane";
import {
  SHARE_FAST_LANE_PRESETS,
  ShareFastLaneSheet,
} from "@/components/share-fast-lane-sheet";
import {
  dispatchFloatingWindowPreviewToggle,
  getFloatingWindowPermissions,
  getFloatingWindowPlatformKind,
  launchFloatingBubbleTest,
  loadFloatingWindowPrefs,
  openFloatingAccessibilitySettings,
  requestFloatingBackgroundPopupPermission,
  requestFloatingOverlayPermission,
  resolveFloatingWindowIconMeta,
  saveFloatingWindowPrefs,
  syncFloatingWindowThemeToNative,
  type FloatingWindowIconMeta,
  type FloatingWindowPermissions,
  type FloatingWindowPrefs,
} from "@/lib/floating-window";
import { AppPermissionsChecklist } from "@/components/app-permissions-checklist";
import { subscribeAppPermissionsChanged } from "@/lib/app-permissions";
import {
  getSimpleModeAccentLabel,
  saveSimpleModeState,
  SIMPLE_MODE_ACCENT_PRESETS,
  useSimpleMode,
  type SimpleModePolarity,
} from "@/lib/simple-mode";

const COLOR_PRESETS: {
  id: string;
  name: string;
  colors: ThemeCustomization;
}[] = [
  {
    id: "default",
    name: "Ember",
    colors: {
      accent: "#eb833c",
      background: "#14161b",
      gradientEnabled: false,
      gradientEnd: "#5c2b18",
    },
  },
  {
    id: "soft-slate",
    name: "Soft Slate",
    colors: {
      accent: "#60a5fa",
      background: "#151820",
      gradientEnabled: false,
      gradientEnd: "#1e293b",
    },
  },
  {
    id: "warm-paper",
    name: "Warm Paper",
    colors: {
      accent: "#c26a3d",
      background: "#f5f1ea",
      gradientEnabled: false,
      gradientEnd: "#e8dfd2",
    },
  },
  {
    id: "midnight-control",
    name: "Midnight",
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
    colors: {
      accent: "#fbbf24",
      background: "#24120d",
      gradientEnabled: true,
      gradientEnd: "#be123c",
    },
  },
  {
    id: "matcha",
    name: "Matcha",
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
    "border-white/40 bg-gradient-to-br from-white/25 via-primary/20 to-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]",
  "soft-glow":
    "border-primary/50 bg-gradient-to-br from-primary/20 via-zinc-900/90 to-primary/10 shadow-[0_0_16px_-2px_hsl(var(--primary)/0.45)]",
  minimal: "border-border bg-card shadow-none",
  "cyber-neon":
    "border-primary/70 bg-slate-950 shadow-[inset_0_1.5px_0_hsl(var(--primary)),0_0_14px_-3px_hsl(var(--primary)/0.5)]",
  "velvet-matte":
    "border-white/10 bg-zinc-800/90 shadow-[inset_0_2px_2px_rgba(255,255,255,0.14),inset_0_-2px_3px_rgba(0,0,0,0.45)]",
  "frosted-aurora":
    "border-white/25 bg-gradient-to-tr from-primary/25 via-cyan-400/15 to-violet-500/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]",
};

type SettingsCategoryId = "appearance" | "display" | "tools" | "system";

const SETTINGS_CATEGORIES: {
  id: SettingsCategoryId;
  label: string;
}[] = [
  { id: "appearance", label: "Appearance" },
  { id: "display", label: "Display" },
  { id: "tools", label: "Tools" },
  { id: "system", label: "System" },
];

export default function Settings() {
  const simpleMode = useSimpleMode();
  const isSimple = simpleMode.enabled;
  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>("appearance");
  const seasonalTheme = useSeasonalTheme({ poll: false });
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
  const [appliedDisplayScale, setAppliedDisplayScale] = useState<number>(() =>
    loadDisplayScale(),
  );
  const [pendingDisplayScale, setPendingDisplayScale] = useState<number>(() =>
    loadDisplayScale(),
  );
  const [appliedTopBarOffset, setAppliedTopBarOffset] = useState<number>(() =>
    loadTopBarOffset(),
  );
  const [pendingTopBarOffset, setPendingTopBarOffset] = useState<number>(() =>
    loadTopBarOffset(),
  );
  const [fontStyle, setFontStyle] = useState<FontStyleId>(() =>
    loadFontStyle(),
  );
  const [companionCharacter, setCompanionCharacter] = useState<CompanionCharacterId>(() =>
    loadCompanionCharacter(),
  );
  const [companionCategoryFilter, setCompanionCategoryFilter] = useState<
    CompanionCategoryId | "all"
  >("all");
  const [companionThemeSync, setCompanionThemeSync] = useState<boolean>(() =>
    loadCompanionThemeSync(),
  );
  const [companionBrandingSync, setCompanionBrandingSync] = useState<boolean>(() =>
    loadCompanionBrandingSync(),
  );
  const [companionBrandingSelections, setCompanionBrandingSelections] =
    useState<CompanionBrandingSelections>(() => loadCompanionBrandingSelections());
  const [customCompanionAssets, setCustomCompanionAssets] =
    useState<CustomCompanionBrandingMap>({});
  const [savingCompanionAssetKind, setSavingCompanionAssetKind] =
    useState<CompanionBrandingKind | null>(null);
  const [bounceEnabled, setBounceEnabled] = useState<boolean>(() =>
    loadBounceAnimationEnabled(),
  );
  const [scrollRevealEnabled, setScrollRevealEnabled] = useState<boolean>(() =>
    loadScrollRevealEnabled(),
  );
  const [bounceError, setBounceError] = useState<string | null>(null);
  const [visualEffects, setVisualEffects] = useState<VisualEffectsPreferences>(
    () => loadVisualEffects(),
  );
  const [tapEffect, setTapEffect] = useState<TapEffectId>(() => loadTapEffect());
  const [dropdownAnimation, setDropdownAnimation] = useState<DropdownAnimation>(
    () => loadDropdownAnimation(),
  );
  const [dropdownAnimationError, setDropdownAnimationError] = useState<
    string | null
  >(null);
  const [dropdownSpeed, setDropdownSpeed] = useState<DropdownSpeed>(() =>
    loadDropdownSpeed(),
  );
  const [dropdownSpeedError, setDropdownSpeedError] = useState<string | null>(
    null,
  );
  const [brandingImages, setBrandingImages] = useState<BrandingImages>({
    banner: null,
    logo: null,
    launcherIcon: null,
  });
  const [brandingError, setBrandingError] = useState<string | null>(null);
  const [savingBrandingKey, setSavingBrandingKey] =
    useState<BrandingImageKey | null>(null);
  const [cacheInfo, setCacheInfo] = useState<CacheStorageInfo | null>(null);
  const [loadingCache, setLoadingCache] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [externalIdentitySync, setExternalIdentitySync] = useState<boolean>(() =>
    loadExternalIdentitySync(),
  );
  const [companionReactionsEnabled, setCompanionReactionsEnabled] = useState<boolean>(() =>
    loadCompanionReactionsEnabled(),
  );
  const [fastLanePrefs, setFastLanePrefs] = useState<ShareFastLanePrefs>(() =>
    loadShareFastLanePrefs(),
  );
  const [fastLanePreviewOpen, setFastLanePreviewOpen] = useState(false);
  const [fastLaneSampleUrl, setFastLaneSampleUrl] = useState<string>(
    SHARE_FAST_LANE_PRESETS[0].url,
  );
  const [floatingPrefs, setFloatingPrefs] = useState<FloatingWindowPrefs>(() =>
    loadFloatingWindowPrefs(),
  );
  const [floatingPerms, setFloatingPerms] = useState<FloatingWindowPermissions>(() =>
    getFloatingWindowPermissions(),
  );
  const [floatingIconMeta, setFloatingIconMeta] = useState<FloatingWindowIconMeta>(() =>
    resolveFloatingWindowIconMeta(),
  );
  const floatingPlatform = getFloatingWindowPlatformKind();
  const [floatingPreviewActive, setFloatingPreviewActive] = useState(false);
  const { toast } = useToast();
  const { openMediaPicker } = useHutaoMediaPicker();

  const refreshFloatingState = useCallback(() => {
    setFloatingPerms(getFloatingWindowPermissions());
    setFloatingIconMeta(resolveFloatingWindowIconMeta());
  }, []);

  useEffect(() => {
    const unsubPerms = subscribeAppPermissionsChanged(refreshFloatingState);
    const unsubChar = onCompanionCharacterChanged(() => {
      refreshFloatingState();
      syncFloatingWindowThemeToNative();
    });
    const unsubBranding = onCompanionBrandingChanged(() => {
      refreshFloatingState();
      syncFloatingWindowThemeToNative();
    });
    return () => {
      unsubPerms();
      unsubChar();
      unsubBranding();
    };
  }, [refreshFloatingState]);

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
    ensureExtraFontFamiliesLoaded();
    void refreshCacheInfo();
  }, [refreshCacheInfo]);

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      const beforeBytes = cacheInfo?.totalBytes ?? 0;
      const { freedBytes, clearedHistoryCount } = await clearTemporaryCache();
      const updated = await inspectCacheStorage();
      setCacheInfo(updated);
      const effectiveFreed = Math.max(
        freedBytes,
        Math.max(0, beforeBytes - updated.totalBytes),
      );
      const didClear = effectiveFreed > 0 || clearedHistoryCount > 0;
      const details: string[] = [];
      if (effectiveFreed > 0)
        details.push(`freed ${formatStorageBytes(effectiveFreed)}`);
      if (clearedHistoryCount > 0) {
        details.push(
          `cleared ${clearedHistoryCount} history item${clearedHistoryCount === 1 ? "" : "s"}`,
        );
      }
      toast({
        title: didClear ? "Cache cleared" : "Already clean",
        description: didClear
          ? `Successfully ${details.join(" and ")}.`
          : "No temporary files to remove.",
      });
    } catch (error) {
      toast({
        title: "Could not clear cache",
        description:
          error instanceof Error ? error.message : "Please try again.",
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
        if (mounted) setBrandingError("Could not load branding images.");
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    const refreshCustomCompanionAssets = () => {
      void loadCustomCompanionBrandingAssets().then((assets) => {
        if (!mounted) return;
        setCustomCompanionAssets(assets);
        setCompanionBrandingSelections(loadCompanionBrandingSelections(assets));
      });
    };
    refreshCustomCompanionAssets();
    const unsub = onCompanionBrandingChanged(refreshCustomCompanionAssets);
    return () => {
      mounted = false;
      unsub();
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
  const selectedPreset =
    selectedPresetObj?.id ?? (customization ? "custom" : "default");

  const updateCustomization = (next: ThemeCustomization) => {
    try {
      applyThemeCustomization(next);
      setCustomization(next);
      setSaveError(null);
      syncShareFastLaneThemeToAndroid();
    } catch (error) {
      console.error("Could not save the selected color theme.", error);
      setSaveError("Could not save theme.");
    }
  };

  const handleResetTheme = () => {
    try {
      clearThemeCustomization();
      setCustomization(null);
      setSaveError(null);
      syncShareFastLaneThemeToAndroid();
      toast({ title: "Theme reset to Ember" });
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
      setUiStyleError("Could not save style.");
    }
  };

  const handleApplyDisplayScale = () => {
    const saved = saveDisplayScale(pendingDisplayScale);
    setAppliedDisplayScale(saved);
    setPendingDisplayScale(saved);
    toast({ title: `Display size: ${saved}%` });
  };

  const handleResetDisplayScale = () => {
    const saved = saveDisplayScale(DEFAULT_DISPLAY_SCALE);
    setAppliedDisplayScale(saved);
    setPendingDisplayScale(saved);
    toast({ title: "Display size reset to 100%" });
  };

  const handleApplyTopBarOffset = () => {
    const saved = saveTopBarOffset(pendingTopBarOffset);
    setAppliedTopBarOffset(saved);
    setPendingTopBarOffset(saved);
    toast({ title: `Top bar height: ${saved}px` });
  };

  const handleResetTopBarOffset = () => {
    const saved = saveTopBarOffset(DEFAULT_TOP_BAR_OFFSET);
    setAppliedTopBarOffset(saved);
    setPendingTopBarOffset(saved);
    toast({ title: `Top bar reset to ${DEFAULT_TOP_BAR_OFFSET}px` });
  };

  const handleSelectFontStyle = (nextFont: FontStyleId) => {
    const preset = saveFontStyle(nextFont);
    setFontStyle(preset.id);
    toast({ title: `Font: ${preset.name}` });
  };

  const updateBounceAnimation = (enabled: boolean) => {
    try {
      saveBounceAnimationEnabled(enabled);
      setBounceEnabled(enabled);
      setBounceError(null);
    } catch (error) {
      console.error("Could not save the bounce animation setting.", error);
      setBounceError("Could not save setting.");
    }
  };

  const updateScrollReveal = (enabled: boolean) => {
    try {
      saveScrollRevealEnabled(enabled);
      setScrollRevealEnabled(enabled);
      setBounceError(null);
    } catch (error) {
      console.error("Could not save the scroll reveal setting.", error);
      setBounceError("Could not save setting.");
    }
  };

  const updateVisualEffectsPref = (
    patch: Partial<VisualEffectsPreferences>,
  ) => {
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
      setTransitionError("Could not save transition.");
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
      setDropdownAnimationError("Could not save animation.");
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
      setDropdownSpeedError("Could not save speed.");
    }
  };

  const updateBrandingImage = async (
    key: BrandingImageKey,
    file: File | null,
  ) => {
    setSavingBrandingKey(key);
    try {
      const image = await saveBrandingImage(key, file);
      setBrandingImages((current) => ({ ...current, [key]: image }));
      setBrandingError(null);
    } catch (error) {
      console.error(`Could not save the ${key} image.`, error);
      setBrandingError(
        error instanceof Error ? error.message : "Could not save image.",
      );
    } finally {
      setSavingBrandingKey(null);
    }
  };

  const renderBrandingControl = (
    key: BrandingImageKey,
    title: string,
    shape: "wide" | "square",
  ) => (
    <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-background/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">{title}</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={savingBrandingKey === key}
            onClick={() => {
              void openMediaPicker({
                accept: "image/png,image/jpeg,image/webp",
                multiple: false,
                title: `Choose ${title}`,
                subtitle: "PNG, JPG, or WebP image",
              }).then((files) => {
                if (files[0]) void updateBrandingImage(key, files[0]);
              });
            }}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium transition-colors hover:border-primary/50 hover:text-foreground disabled:pointer-events-none disabled:opacity-60`}
          >
            <ImagePlus className="h-3.5 w-3.5 text-primary" />
            {savingBrandingKey === key
              ? "Saving…"
              : brandingImages[key]
                ? "Change"
                : "Upload"}
          </button>
          {brandingImages[key] && (
            <button
              type="button"
              disabled={savingBrandingKey === key}
              onClick={() => void updateBrandingImage(key, null)}
              aria-label={`Reset ${title}`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:border-destructive/50 hover:text-destructive disabled:opacity-60"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
      {brandingImages[key] && (
        <img
          src={brandingImages[key] ?? undefined}
          alt={`${title} preview`}
          className={
            shape === "wide"
              ? "h-20 w-full rounded-lg border border-border object-cover"
              : "h-14 w-14 rounded-xl border border-border object-cover"
          }
        />
      )}
    </div>
  );

  const webMode = isWebEdition();

  const customBrandingCount = [
    brandingImages.banner,
    brandingImages.logo,
    ...(webMode ? [] : [brandingImages.launcherIcon]),
  ].filter(Boolean).length;

  const effectivePerf = resolveEffectivePerformance(
    visualEffects.performanceMode,
  );
  const activeStyleMeta = getUiStyleMeta(uiStyle);
  const activeCompanionMeta = getCompanionCharacterMeta(companionCharacter);
  const activeTapEffectMeta = getTapEffectOption(tapEffect);
  const activeDropdownMeta = getDropdownAnimationMeta(dropdownAnimation);
  const activeTransitionMeta = getScreenTransitionMeta(screenTransition);
  const activeThemeName = selectedPresetObj ? selectedPresetObj.name : "Custom";
  const updateCompanionCharacter = (nextId: CompanionCharacterId) => {
    saveCompanionCharacter(nextId);
    setCompanionCharacter(nextId);
    if (companionThemeSync) {
      const companionTheme = getCompanionTheme(nextId);
      if (companionTheme) {
        updateCustomization(companionTheme);
      } else {
        clearThemeCustomization();
        setCustomization(null);
        setSaveError(null);
      }
    }
    syncShareFastLaneThemeToAndroid();
  };
  const toggleCompanionThemeSync = (enabled: boolean) => {
    const saved = saveCompanionThemeSync(enabled);
    setCompanionThemeSync(saved);
    if (saved) {
      const companionTheme = getCompanionTheme(companionCharacter);
      if (companionTheme) {
        updateCustomization(companionTheme);
      }
    }
    syncShareFastLaneThemeToAndroid();
  };
  const toggleCompanionBrandingSync = (enabled: boolean) => {
    const saved = saveCompanionBrandingSync(enabled);
    setCompanionBrandingSync(saved);
    syncShareFastLaneThemeToAndroid();
  };
  const toggleExternalIdentitySync = (enabled: boolean) => {
    const saved = saveExternalIdentitySync(enabled);
    setExternalIdentitySync(saved);
    void applyExternalAppIdentity({
      characterId: companionCharacter,
      syncEnabled: saved,
      applyNativeLauncher: true,
    }).then((result) => {
      toast({
        title: saved
          ? `App identity synced to ${result.appName}`
          : "App identity reset to Taotik",
        description: result.nativeUpdated
          ? "Your Android home screen icon and app name will refresh momentarily."
          : supportsNativeLauncherIdentity()
            ? "Launcher icon is already up to date."
            : "Browser tab title, icon, and Home Screen shortcut manifest updated.",
      });
    });
  };
  const selectCompanionBrandingAsset = (
    kind: CompanionBrandingKind,
    assetId: string,
  ) => {
    if (!isActiveCompanionCharacterId(companionCharacter)) return;
    if (!companionBrandingSync) {
      const savedSync = saveCompanionBrandingSync(true);
      setCompanionBrandingSync(savedSync);
    }
    const nextSelections = saveCompanionBrandingSelection(
      companionCharacter,
      kind,
      assetId,
      customCompanionAssets,
    );
    setCompanionBrandingSelections(nextSelections);
    if (kind === "icon" && externalIdentitySync) {
      void applyExternalAppIdentity({
        characterId: companionCharacter,
        iconId: assetId,
        syncEnabled: true,
        applyNativeLauncher: !webMode,
      }).then((result) => {
        if (result.nativeUpdated) {
          toast({
            title: `${activeCompanionMeta.name} launcher icon updated`,
            description: "Your home screen and share menu icon will refresh momentarily.",
          });
        }
      });
    }
  };
  const handleAddCustomCompanionAsset = async (
    kind: CompanionBrandingKind,
    file: File,
  ) => {
    if (!isActiveCompanionCharacterId(companionCharacter)) return;
    setSavingCompanionAssetKind(kind);
    try {
      const { customAssets, selections } = await addCustomCompanionBrandingAsset(
        companionCharacter,
        kind,
        file,
      );
      setCustomCompanionAssets(customAssets);
      setCompanionBrandingSelections(selections);
      setCompanionBrandingSync(true);
      toast({
        title: `Added ${activeCompanionMeta.name} ${kind === "banner" ? "banner" : "icon"}`,
      });
    } catch (error) {
      toast({
        title: `Could not add ${kind}`,
        description: error instanceof Error ? error.message : "Please choose a valid image.",
        variant: "destructive",
      });
    } finally {
      setSavingCompanionAssetKind(null);
    }
  };
  const handleRemoveCustomCompanionAsset = async (
    kind: CompanionBrandingKind,
    assetId: string,
  ) => {
    if (!isActiveCompanionCharacterId(companionCharacter)) return;
    try {
      const { customAssets, selections } = await removeCustomCompanionBrandingAsset(
        companionCharacter,
        kind,
        assetId,
      );
      setCustomCompanionAssets(customAssets);
      setCompanionBrandingSelections(selections);
      toast({
        title: `Removed custom ${kind}`,
      });
    } catch (error) {
      toast({
        title: `Could not remove custom ${kind}`,
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    }
  };
  const activeCompanionBrandingPack = getCompanionBrandingPack(
    companionCharacter,
    customCompanionAssets,
  );
  const activeCompanionBanner = isActiveCompanionCharacterId(companionCharacter)
    ? getSelectedCompanionAsset(
        companionCharacter,
        "banner",
        companionBrandingSelections,
        customCompanionAssets,
      )
    : null;
  const activeCompanionIcon = isActiveCompanionCharacterId(companionCharacter)
    ? getSelectedCompanionAsset(
        companionCharacter,
        "icon",
        companionBrandingSelections,
        customCompanionAssets,
      )
    : null;
  const updateTapEffect = (
    nextId: TapEffectId,
    event: React.MouseEvent<HTMLButtonElement>,
  ) => {
    const nextOption = saveTapEffect(nextId);
    setTapEffect(nextOption.id);
    if (nextOption.id !== "off") {
      const rect = event.currentTarget.getBoundingClientRect();
      const x = event.clientX > 0 ? event.clientX : rect.left + rect.width / 2;
      const y = event.clientY > 0 ? event.clientY : rect.top + rect.height / 2;
      spawnTapEffectAt(x, y, nextOption.id);
    }
  };
  const perfSummaryLabel =
    visualEffects.performanceMode === "auto"
      ? `Auto (${effectivePerf === "lite" ? "Lite" : "High"})`
      : visualEffects.performanceMode === "lite"
        ? "Lite"
        : "High";

  const pcMode = isDesktopPcEdition();
  const visibleCategories = isSimple
    ? SETTINGS_CATEGORIES.filter((cat) => cat.id !== "display")
    : SETTINGS_CATEGORIES;
  const simpleAccentLabel = getSimpleModeAccentLabel(simpleMode.accent);
  const simplePolarityLabel =
    simpleMode.polarity === "light" ? "White & Black" : "Black & White";

  const handleToggleSimpleMode = (checked: boolean) => {
    saveSimpleModeState({ enabled: checked });
    if (checked && activeCategory === "display") {
      setActiveCategory("appearance");
    }
    toast({
      title: checked ? "Simple Mode on" : "Simple Mode off",
      description: checked
        ? "Minimal interface enabled. Your saved themes are hidden and safe."
        : "Full customization and themes restored.",
    });
  };

  const handleSetSimplePolarity = (polarity: SimpleModePolarity) => {
    saveSimpleModeState({ polarity });
  };

  const handleSetSimpleAccent = (accent: string) => {
    saveSimpleModeState({ accent });
  };

  return (
    <div className={pcMode ? "mx-auto max-w-2xl lg:max-w-none space-y-4" : "mx-auto max-w-2xl space-y-4"}>
      <header className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
              {!isSimple && <Palette className="h-5 w-5 text-primary shrink-0" />}
              <span>Settings</span>
            </h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {isSimple ? (
                <>
                  Simple Mode
                  <span aria-hidden="true" className="mx-1.5 opacity-50">
                    ·
                  </span>
                  {simplePolarityLabel}
                  <span aria-hidden="true" className="mx-1.5 opacity-50">
                    ·
                  </span>
                  {simpleAccentLabel}
                </>
              ) : (
                <>
                  {activeStyleMeta.shortLabel}
                  <span aria-hidden="true" className="mx-1.5 opacity-50">
                    ·
                  </span>
                  {activeThemeName}
                  <span aria-hidden="true" className="mx-1.5 opacity-50">
                    ·
                  </span>
                  {perfSummaryLabel}
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            data-testid="settings-open-taopreferences"
            onClick={() => {
              window.location.hash = "#/taopreferences";
            }}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:border-primary/45 hover:bg-secondary/60"
          >
            <Sliders className="h-3.5 w-3.5 text-primary" />
            <span>Taopreferences</span>
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
          </button>
        </div>

        {/* Simple Mode Master Toggle */}
        <div
          data-testid="simple-mode-card"
          className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3.5 shadow-sm"
        >
          <label
            htmlFor="simple-mode-switch"
            className="min-w-0 cursor-pointer space-y-0.5"
          >
            <span className="block text-sm font-semibold text-foreground">
              Simple Mode
            </span>
            <span className="block text-xs text-muted-foreground">
              {isSimple
                ? "Minimal black or white interface. Character themes and effects are hidden."
                : "Hide character themes, effects, and extra styles for a clean minimalist look."}
            </span>
          </label>
          <Switch
            id="simple-mode-switch"
            data-testid="simple-mode-switch"
            checked={isSimple}
            onCheckedChange={handleToggleSimpleMode}
            aria-label="Enable Simple Mode"
          />
        </div>

        {/* Category tab bar */}
        <div
          role="tablist"
          aria-label="Settings categories"
          className={`grid gap-1 rounded-2xl border border-border bg-card/90 p-1 shadow-sm ${
            isSimple
              ? "grid-cols-3"
              : "grid-cols-[1.28fr_0.94fr_0.78fr_0.92fr] sm:grid-cols-4"
          }`}
        >
          {visibleCategories.map((cat) => {
            const selected = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`settings-tab-${cat.id}`}
                onClick={() => setActiveCategory(cat.id)}
                className={`flex min-h-[38px] items-center justify-center rounded-xl border px-2 py-2 text-[11px] font-semibold transition-colors cursor-pointer sm:text-xs ${
                  selected
                    ? isSimple
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-primary/45 bg-primary/15 text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <span className="whitespace-nowrap">{cat.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {isSimple ? (
        <div
          className={activeCategory === "appearance" ? "space-y-4" : "hidden"}
          data-testid="simple-mode-appearance-panel"
        >
          {/* Polarity: Black & White vs White & Black */}
          <section className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Base Theme</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Choose between Black &amp; White or White &amp; Black.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  {
                    id: "dark" as SimpleModePolarity,
                    label: "Black & White",
                    hint: "Dark canvas, white text",
                    previewBg: "bg-[#0a0a0a] border-white/20",
                    previewBar: "bg-white",
                    previewLine: "bg-white/40",
                  },
                  {
                    id: "light" as SimpleModePolarity,
                    label: "White & Black",
                    hint: "White canvas, black text",
                    previewBg: "bg-white border-black/15",
                    previewBar: "bg-[#09090b]",
                    previewLine: "bg-black/30",
                  },
                ] as const
              ).map((opt) => {
                const selected = simpleMode.polarity === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`simple-polarity-${opt.id}`}
                    aria-pressed={selected}
                    onClick={() => handleSetSimplePolarity(opt.id)}
                    className={`flex flex-col items-start gap-2.5 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                      selected
                        ? "border-primary bg-secondary"
                        : "border-border bg-background hover:border-foreground/30"
                    }`}
                  >
                    <div
                      aria-hidden="true"
                      className={`flex h-12 w-full flex-col justify-between rounded-lg border p-2.5 ${opt.previewBg}`}
                    >
                      <span className={`h-1.5 w-10 rounded-full ${opt.previewBar}`} />
                      <span className={`h-1.5 w-16 rounded-full ${opt.previewLine}`} />
                    </div>
                    <div className="flex w-full items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-foreground">
                          {opt.label}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {opt.hint}
                        </span>
                      </div>
                      {selected && (
                        <Check className="h-4 w-4 shrink-0 text-primary" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Theme Color (accent only) */}
          <section className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Theme Color</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Applies to buttons and active controls only.
                </p>
              </div>
              {simpleMode.accent !== "monochrome" && (
                <button
                  type="button"
                  data-testid="simple-accent-reset"
                  onClick={() => handleSetSimpleAccent("monochrome")}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Mono
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {SIMPLE_MODE_ACCENT_PRESETS.map((preset) => {
                const selected = simpleMode.accent === preset.value;
                const swatch =
                  simpleMode.polarity === "light" ? preset.swatchLight : preset.swatchDark;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`simple-accent-${preset.id}`}
                    aria-pressed={selected}
                    onClick={() => handleSetSimpleAccent(preset.value)}
                    className={`flex min-h-[44px] items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      selected
                        ? "border-primary bg-secondary text-foreground"
                        : "border-border bg-background text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0 rounded-full border border-foreground/20"
                      style={{ backgroundColor: swatch }}
                    />
                    <span className="truncate text-xs font-medium">{preset.label}</span>
                  </button>
                );
              })}
            </div>

            <label className="flex min-h-[48px] items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2 cursor-pointer">
              <div className="min-w-0">
                <span className="block text-xs font-medium text-foreground">
                  Custom Color
                </span>
                <span className="block font-mono text-[11px] uppercase text-muted-foreground">
                  {simpleMode.accent === "monochrome"
                    ? simpleMode.polarity === "light"
                      ? "#09090B"
                      : "#FAFAFA"
                    : simpleMode.accent}
                </span>
              </div>
              <input
                type="color"
                data-testid="simple-accent-custom-input"
                aria-label="Custom theme color"
                value={
                  simpleMode.accent === "monochrome"
                    ? simpleMode.polarity === "light"
                      ? "#09090b"
                      : "#fafafa"
                    : simpleMode.accent
                }
                onChange={(e) => handleSetSimpleAccent(e.currentTarget.value)}
                className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent p-0"
              />
            </label>
          </section>
        </div>
      ) : (
      <div className={activeCategory === "appearance" ? "space-y-2.5" : "hidden"}>
        {/* 1. Interface Style */}
        <SettingsAccordion
          title="Interface Style"
          icon={<Layers className="h-4 w-4" />}
          iconMotion="lift"
          animationDelay="0ms"
          summary={
            <span className="text-xs text-muted-foreground">
              {activeStyleMeta.shortLabel}
            </span>
          }
        >
          <div className="space-y-3 pb-4 pt-1">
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
                        ? "border-primary bg-primary/12"
                        : "border-border bg-background/70 hover:border-primary/45"
                    }`}
                  >
                    <div
                      aria-hidden="true"
                      className={`w-full h-10 rounded-lg border p-2 flex flex-col justify-between ${UI_STYLE_PREVIEW_SWATCHES[option.id]}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="h-1.5 w-9 rounded-full bg-white/80" />
                        <span className="h-2 w-2 rounded-full bg-primary" />
                      </div>
                      <span className="h-1.5 w-12 rounded-full bg-white/45" />
                    </div>
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="truncate text-xs font-semibold text-foreground">
                        {option.shortLabel}
                      </span>
                      {selected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            {uiStyleError && (
              <p role="alert" className="text-xs text-destructive">
                {uiStyleError}
              </p>
            )}
          </div>
        </SettingsAccordion>

        {/* 1b. Character Themes */}
        <SettingsAccordion
          testId="settings-companion-section"
          title="Character Themes"
          icon={<Smile className="h-4 w-4" />}
          iconMotion="tilt"
          animationDelay="15ms"
          summary={
            <span className="text-xs text-muted-foreground">
              {activeCompanionMeta.name}
            </span>
          }
        >
          <div className="space-y-3 pb-4 pt-1">
            <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-border bg-background/70 px-3 py-2">
              <label
                htmlFor="companion-theme-sync-switch"
                className="cursor-pointer space-y-0.5"
              >
                <span className="block text-xs font-medium text-foreground">
                  Match theme to character color
                </span>
                <span className="block text-[11px] leading-tight text-muted-foreground">
                  Switch app accent &amp; glow when picking a character
                </span>
              </label>
              <Switch
                id="companion-theme-sync-switch"
                data-testid="companion-theme-sync-switch"
                checked={companionThemeSync}
                onCheckedChange={toggleCompanionThemeSync}
                aria-label="Match theme to character color"
              />
            </div>

            <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-border bg-background/70 px-3 py-2">
              <label
                htmlFor="companion-branding-sync-switch"
                className="cursor-pointer space-y-0.5"
              >
                <span className="block text-xs font-medium text-foreground">
                  Match banner &amp; icon to character
                </span>
                <span className="block text-[11px] leading-tight text-muted-foreground">
                  Sync app banner (16:9) &amp; icon (1:1) with your character
                </span>
              </label>
              <Switch
                id="companion-branding-sync-switch"
                data-testid="companion-branding-sync-switch"
                checked={companionBrandingSync}
                onCheckedChange={toggleCompanionBrandingSync}
                aria-label="Match banner and icon to character"
              />
            </div>

            {seasonalTheme.festiveActive && (
              <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-sky-400/25 bg-sky-500/[0.06] px-3 py-2">
                <label
                  htmlFor="seasonal-falling-snow-switch"
                  className="flex cursor-pointer items-start gap-2.5"
                >
                  <Snowflake className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
                  <span className="space-y-0.5">
                    <span className="block text-xs font-medium text-foreground">
                      Falling Snow
                    </span>
                    <span className="block text-[11px] leading-tight text-muted-foreground">
                      Hide or show falling snowflakes. Festive accents stay on while the admin Christmas event is active.
                    </span>
                  </span>
                </label>
                <Switch
                  id="seasonal-falling-snow-switch"
                  data-testid="seasonal-falling-snow-switch"
                  checked={!seasonalTheme.snowHiddenByUser}
                  onCheckedChange={(checked) => {
                    saveSnowHiddenByUser(!checked);
                    toast({
                      title: checked ? "Falling snow shown" : "Falling snow hidden",
                      description: checked
                        ? "Snowflakes are falling over your theme."
                        : "Festive accents remain active.",
                    });
                  }}
                  aria-label="Toggle falling snow"
                />
              </div>
            )}

            <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-border bg-background/70 px-3 py-2">
              <label
                htmlFor="companion-reactions-switch"
                className="cursor-pointer space-y-0.5"
              >
                <span className="block text-xs font-medium text-foreground">
                  Interactive mascot reactions &amp; tap quotes
                </span>
                <span className="block text-[11px] leading-tight text-muted-foreground">
                  Tap your pixel companion for cute tips, quotes, and download cheers
                </span>
              </label>
              <Switch
                id="companion-reactions-switch"
                data-testid="companion-reactions-switch"
                checked={companionReactionsEnabled}
                onCheckedChange={(checked) => {
                  const saved = saveCompanionReactionsEnabled(checked);
                  setCompanionReactionsEnabled(saved);
                  toast({
                    title: saved ? "Mascot reactions enabled" : "Mascot reactions muted",
                  });
                }}
                aria-label="Interactive mascot reactions and tap quotes"
              />
            </div>

            {!webMode && (
              <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-border bg-background/70 px-3 py-2">
                <label
                  htmlFor="companion-external-identity-switch"
                  className="cursor-pointer space-y-0.5"
                >
                  <span className="block text-xs font-medium text-foreground">
                    Match app icon &amp; name outside app
                  </span>
                  <span className="block text-[11px] leading-tight text-muted-foreground">
                    {companionCharacter === "off"
                      ? "Uses Taotik on home screen & browser tab"
                      : `Shows ${activeCompanionMeta.name} icon & name on Android home screen & browser tab`}
                  </span>
                </label>
                <Switch
                  id="companion-external-identity-switch"
                  data-testid="companion-external-identity-switch"
                  checked={externalIdentitySync}
                  onCheckedChange={toggleExternalIdentitySync}
                  aria-label="Match app icon and name outside app"
                />
              </div>
            )}

            <div
              role="tablist"
              aria-label="Character theme categories"
              data-testid="companion-category-tabs"
              className="flex flex-wrap gap-1.5"
            >
              {(
                [
                  {
                    id: "all" as const,
                    label: "All",
                    count: COMPANION_CHARACTER_OPTIONS.filter((o) => o.id !== "off").length,
                  },
                  ...COMPANION_CATEGORY_OPTIONS.map((cat) => ({
                    id: cat.id,
                    label: cat.shortLabel,
                    count: getCompanionsByCategory(cat.id).length,
                  })),
                ] as const
              ).map((tab) => {
                const isActive = companionCategoryFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    data-testid={`companion-category-tab-${tab.id}`}
                    onClick={() => setCompanionCategoryFilter(tab.id)}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-background/70 text-muted-foreground hover:border-primary/45 hover:text-foreground"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`text-[10px] font-medium tabular-nums ${
                        isActive ? "text-primary/90" : "text-muted-foreground/75"
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-3.5">
              {(companionCategoryFilter === "all"
                ? COMPANION_CATEGORY_OPTIONS
                : COMPANION_CATEGORY_OPTIONS.filter(
                    (cat) => cat.id === companionCategoryFilter,
                  )
              ).map((cat) => {
                const items: readonly CompanionCharacterMeta[] = getCompanionsByCategory(
                  cat.id,
                );
                if (items.length === 0) return null;
                return (
                  <div
                    key={cat.id}
                    data-testid={`companion-category-section-${cat.id}`}
                    className="space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {cat.label}
                      </span>
                      <span className="h-px flex-1 bg-border/60" aria-hidden="true" />
                      <span className="text-[10px] font-medium tabular-nums text-muted-foreground/80">
                        {items.length}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {items.map((option) => {
                        const selected = companionCharacter === option.id;
                        const previewSrc = selected ? option.gifPath : option.staticPath;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            data-testid={`companion-option-${option.id}`}
                            aria-pressed={selected}
                            onClick={() => updateCompanionCharacter(option.id)}
                            className={`group flex flex-col items-center justify-between gap-2 rounded-xl border p-2 text-center transition-colors cursor-pointer ${
                              selected
                                ? "border-primary bg-primary/12"
                                : "border-border bg-background/70 hover:border-primary/45"
                            }`}
                          >
                            <div className="flex h-14 w-14 items-end justify-center overflow-hidden rounded-lg bg-background/60 border border-border/60">
                              {previewSrc && (
                                <img
                                  src={previewSrc}
                                  alt={option.name}
                                  width={56}
                                  height={56}
                                  loading="lazy"
                                  decoding="async"
                                  draggable={false}
                                  className="companion-pixel-art h-12 w-12 object-contain object-bottom"
                                />
                              )}
                            </div>
                            <div className="flex w-full items-center justify-center gap-1">
                              {option.swatchColor && (
                                <span
                                  aria-hidden="true"
                                  className="h-2 w-2 shrink-0 rounded-full border border-white/25"
                                  style={{ backgroundColor: option.swatchColor }}
                                />
                              )}
                              <span className="truncate text-xs font-semibold text-foreground">
                                {option.name}
                              </span>
                              {selected && (
                                <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {(() => {
                const offOption = getCompanionCharacterMeta("off");
                const selected = companionCharacter === "off";
                return (
                  <button
                    type="button"
                    data-testid="companion-option-off"
                    aria-pressed={selected}
                    onClick={() => updateCompanionCharacter("off")}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                      selected
                        ? "border-primary bg-primary/12"
                        : "border-border bg-background/70 hover:border-primary/45"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex h-8 w-14 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-background/60 text-[10px] font-bold tracking-tight text-muted-foreground">
                        Taotik
                      </span>
                      <div className="min-w-0">
                        <span className="block text-xs font-semibold text-foreground">
                          {offOption.name}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          Hide character theme &amp; use default Taotik title
                        </span>
                      </div>
                    </div>
                    {selected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                  </button>
                );
              })()}
            </div>

            {companionCharacter !== "off" && (
              <div
                data-testid="companion-poses-preview"
                className="rounded-xl border border-border/70 bg-background/55 px-3 py-2.5 space-y-2"
              >
                <p className="text-[11px] font-medium text-muted-foreground">
                  Included poses around the app
                </p>
                <div className="grid grid-cols-5 gap-1.5">
                  {COMPANION_POSES.map((pose) => {
                    const poseAsset = getCompanionPoseAsset(companionCharacter, pose);
                    if (!poseAsset) return null;
                    return (
                      <div
                        key={pose}
                        className="flex flex-col items-center gap-1 rounded-lg border border-border/50 bg-card/70 py-1.5 px-1"
                      >
                        <img
                          src={poseAsset.staticPath}
                          alt={`${activeCompanionMeta.name} ${poseAsset.label}`}
                          width={36}
                          height={36}
                          loading="lazy"
                          decoding="async"
                          draggable={false}
                          className="companion-pixel-art h-9 w-9 object-contain object-bottom"
                        />
                        <span className="text-[10px] font-medium text-muted-foreground leading-none">
                          {poseAsset.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {activeCompanionBrandingPack && (
              <div
                data-testid="companion-branding-pickers"
                className={`space-y-3 rounded-xl border border-border/70 bg-background/55 px-3 py-3 transition-opacity ${
                  companionBrandingSync ? "opacity-100" : "opacity-65"
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {activeCompanionMeta.name} Banners (16:9)
                      </p>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {activeCompanionBrandingPack.banners.length}
                      </span>
                    </div>
                    <div className="flex items-center">
                      <button
                        type="button"
                        data-testid="add-companion-banner-button"
                        disabled={savingCompanionAssetKind === "banner"}
                        onClick={() => {
                          void openMediaPicker({
                            accept: "image/png,image/jpeg,image/webp,image/gif",
                            multiple: false,
                            title: `Add ${activeCompanionMeta.name} Banner`,
                            subtitle: "Recommended 16:9 PNG, JPG, WebP, or GIF",
                          }).then((files) => {
                            if (files[0]) void handleAddCustomCompanionAsset("banner", files[0]);
                          });
                        }}
                        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2 text-[11px] font-medium text-foreground transition-colors hover:border-primary/60 hover:text-primary disabled:pointer-events-none disabled:opacity-60"
                      >
                        {savingCompanionAssetKind === "banner" ? (
                          <Loader2 className="h-3 w-3 animate-spin text-primary" />
                        ) : (
                          <ImagePlus className="h-3 w-3 text-primary" />
                        )}
                        <span>{savingCompanionAssetKind === "banner" ? "Adding…" : "Add Banner"}</span>
                      </button>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        data-testid="add-companion-banner-input"
                        aria-label={`Add custom banner for ${activeCompanionMeta.name}`}
                        className="sr-only"
                        disabled={savingCompanionAssetKind === "banner"}
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0];
                          if (file) void handleAddCustomCompanionAsset("banner", file);
                          event.currentTarget.value = "";
                        }}
                      />
                    </div>
                  </div>
                  <div
                    data-testid="companion-banner-picker"
                    className="grid grid-cols-2 sm:grid-cols-3 gap-2"
                  >
                    {activeCompanionBrandingPack.banners.map((banner) => {
                      const isSelected = activeCompanionBanner?.id === banner.id;
                      return (
                        <div key={banner.id} className="relative">
                          <button
                            type="button"
                            data-testid={`companion-banner-${banner.id}`}
                            aria-pressed={isSelected}
                            aria-label={`${activeCompanionMeta.name} ${banner.label}`}
                            onClick={() =>
                              selectCompanionBrandingAsset("banner", banner.id)
                            }
                            className={`group relative block w-full aspect-video overflow-hidden rounded-lg border-2 bg-card/80 text-left transition-all cursor-pointer ${
                              isSelected
                                ? "border-primary ring-2 ring-primary/35"
                                : "border-border/70 hover:border-primary/50"
                            }`}
                          >
                            <img
                              src={banner.src}
                              alt={`${activeCompanionMeta.name} ${banner.label}`}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                            />
                            {banner.isDefault && (
                              <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-white/95 backdrop-blur-sm">
                                Default
                              </span>
                            )}
                            {banner.isCustom && (
                              <span className="absolute bottom-1 left-1 rounded bg-primary/90 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-primary-foreground shadow">
                                Custom
                              </span>
                            )}
                            {isSelected && (
                              <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow">
                                <Check className="h-3 w-3" />
                              </span>
                            )}
                          </button>
                          {banner.isCustom && (
                            <button
                              type="button"
                              data-testid={`remove-companion-banner-${banner.id}`}
                              aria-label={`Remove ${activeCompanionMeta.name} ${banner.label}`}
                              onClick={() =>
                                void handleRemoveCustomCompanionAsset("banner", banner.id)
                              }
                              className="absolute bottom-1.5 right-1.5 z-10 flex h-6 w-6 items-center justify-center rounded-md border border-white/20 bg-black/75 text-white/90 shadow transition-colors hover:border-destructive/70 hover:bg-destructive hover:text-destructive-foreground cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2 border-t border-border/50 pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {activeCompanionMeta.name} Icons (1:1)
                      </p>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {activeCompanionBrandingPack.icons.length}
                      </span>
                    </div>
                    <div className="flex items-center">
                      <button
                        type="button"
                        data-testid="add-companion-icon-button"
                        disabled={savingCompanionAssetKind === "icon"}
                        onClick={() => {
                          void openMediaPicker({
                            accept: "image/png,image/jpeg,image/webp,image/gif",
                            multiple: false,
                            title: `Add ${activeCompanionMeta.name} Icon`,
                            subtitle: "Recommended 1:1 square PNG, JPG, WebP, or GIF",
                          }).then((files) => {
                            if (files[0]) void handleAddCustomCompanionAsset("icon", files[0]);
                          });
                        }}
                        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2 text-[11px] font-medium text-foreground transition-colors hover:border-primary/60 hover:text-primary disabled:pointer-events-none disabled:opacity-60"
                      >
                        {savingCompanionAssetKind === "icon" ? (
                          <Loader2 className="h-3 w-3 animate-spin text-primary" />
                        ) : (
                          <ImagePlus className="h-3 w-3 text-primary" />
                        )}
                        <span>{savingCompanionAssetKind === "icon" ? "Adding…" : "Add Icon"}</span>
                      </button>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        data-testid="add-companion-icon-input"
                        aria-label={`Add custom icon for ${activeCompanionMeta.name}`}
                        className="sr-only"
                        disabled={savingCompanionAssetKind === "icon"}
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0];
                          if (file) void handleAddCustomCompanionAsset("icon", file);
                          event.currentTarget.value = "";
                        }}
                      />
                    </div>
                  </div>
                  <div
                    data-testid="companion-icon-picker"
                    className="grid grid-cols-4 sm:grid-cols-5 gap-2"
                  >
                    {activeCompanionBrandingPack.icons.map((icon) => {
                      const isSelected = activeCompanionIcon?.id === icon.id;
                      return (
                        <div key={icon.id} className="relative">
                          <button
                            type="button"
                            data-testid={`companion-icon-${icon.id}`}
                            aria-pressed={isSelected}
                            aria-label={`${activeCompanionMeta.name} ${icon.label}`}
                            onClick={() =>
                              selectCompanionBrandingAsset("icon", icon.id)
                            }
                            className={`group relative block w-full aspect-square overflow-hidden rounded-xl border-2 bg-card/80 transition-all cursor-pointer ${
                              isSelected
                                ? "border-primary ring-2 ring-primary/35"
                                : "border-border/70 hover:border-primary/50"
                            }`}
                          >
                            <img
                              src={icon.src}
                              alt={`${activeCompanionMeta.name} ${icon.label}`}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                            />
                            {icon.isDefault && (
                              <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1 py-0.5 text-[8px] font-semibold uppercase tracking-wide text-white/95 backdrop-blur-sm">
                                Def
                              </span>
                            )}
                            {icon.isCustom && (
                              <span className="absolute bottom-1 left-1 rounded bg-primary/90 px-1 py-0.5 text-[8px] font-semibold uppercase tracking-wide text-primary-foreground shadow">
                                Custom
                              </span>
                            )}
                            {isSelected && (
                              <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground shadow">
                                <Check className="h-2.5 w-2.5" />
                              </span>
                            )}
                          </button>
                          {icon.isCustom && (
                            <button
                              type="button"
                              data-testid={`remove-companion-icon-${icon.id}`}
                              aria-label={`Remove ${activeCompanionMeta.name} ${icon.label}`}
                              onClick={() =>
                                void handleRemoveCustomCompanionAsset("icon", icon.id)
                              }
                              className="absolute bottom-1 right-1 z-10 flex h-5 w-5 items-center justify-center rounded-md border border-white/20 bg-black/75 text-white/90 shadow transition-colors hover:border-destructive/70 hover:bg-destructive hover:text-destructive-foreground cursor-pointer"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </SettingsAccordion>

        {/* 2. Themes */}
        <SettingsAccordion
          title="Themes"
          icon={<Palette className="h-4 w-4" />}
          iconMotion="tilt"
          animationDelay="25ms"
          summary={
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: colors.accent }}
              />
              {activeThemeName}
            </span>
          }
        >
          <div className="space-y-3 pb-4 pt-1">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {COLOR_PRESETS.map((preset) => {
                const isSelected = selectedPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`theme-card-${preset.id}`}
                    onClick={() => updateCustomization(preset.colors)}
                    className={`group flex items-center gap-2 rounded-xl border p-2 text-left transition-all cursor-pointer ${
                      isSelected
                        ? "border-primary bg-primary/12"
                        : "border-border bg-background/70 hover:border-primary/45"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="theme-preset-swatch h-6 w-6 shrink-0 rounded-md border border-white/20"
                      style={{
                        background: preset.colors.gradientEnabled
                          ? `linear-gradient(135deg, ${preset.colors.accent} 0%, ${preset.colors.gradientEnd} 60%, ${preset.colors.background} 100%)`
                          : `linear-gradient(135deg, ${preset.colors.accent} 0%, ${preset.colors.background} 100%)`,
                      }}
                    />
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
                      {preset.name}
                    </span>
                    {isSelected && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2.5 border-t border-border/60 pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">
                  Custom Colors
                </span>
                {customization && (
                  <button
                    type="button"
                    onClick={handleResetTheme}
                    className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground hover:border-primary/40 hover:text-foreground cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background/70 px-3 py-2 cursor-pointer">
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-foreground">
                      Accent
                    </span>
                    <span className="block font-mono text-[10px] uppercase text-muted-foreground">
                      {colors.accent}
                    </span>
                  </span>
                  <input
                    type="color"
                    aria-label="Custom accent color"
                    value={colors.accent}
                    onChange={(e) =>
                      updateCustomization({
                        ...colors,
                        accent: e.currentTarget.value,
                      })
                    }
                    className="h-7 w-8 cursor-pointer rounded border border-white/20 bg-transparent p-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background/70 px-3 py-2 cursor-pointer">
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-foreground">
                      Background
                    </span>
                    <span className="block font-mono text-[10px] uppercase text-muted-foreground">
                      {colors.background}
                    </span>
                  </span>
                  <input
                    type="color"
                    aria-label="Custom background color"
                    value={colors.background}
                    onChange={(e) =>
                      updateCustomization({
                        ...colors,
                        background: e.currentTarget.value,
                      })
                    }
                    className="h-7 w-8 cursor-pointer rounded border border-white/20 bg-transparent p-0"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between gap-3 pt-0.5">
                <label
                  htmlFor="theme-gradient-switch"
                  className="cursor-pointer text-xs font-medium text-foreground"
                >
                  Ambient Gradient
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
        </SettingsAccordion>

        {/* Font Style (Appearance) */}
        <SettingsAccordion
          title="Font Style"
          icon={<Type className="h-4 w-4" />}
          iconMotion="nod"
          animationDelay="50ms"
          summary={
            <span className="text-xs text-muted-foreground">
              {getFontStylePreset(fontStyle).name}
            </span>
          }
        >
          <div className="pb-4 pt-1">
            <div className="grid grid-cols-2 gap-2">
              {FONT_STYLE_PRESETS.map((preset) => {
                const selected = fontStyle === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`font-option-${preset.id}`}
                    onClick={() => handleSelectFontStyle(preset.id)}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer ${
                      selected
                        ? "border-primary bg-primary/12"
                        : "border-border bg-background/70 hover:border-primary/45"
                    }`}
                  >
                    <span className="min-w-0">
                      <span
                        className="block truncate text-sm font-bold text-foreground leading-tight"
                        style={{ fontFamily: preset.display }}
                      >
                        {preset.name}
                      </span>
                      <span
                        className="mt-0.5 block truncate text-[11px] text-muted-foreground"
                        style={{ fontFamily: preset.sans }}
                      >
                        Taotik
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
        </SettingsAccordion>

        {/* App Branding (Appearance) */}
        <SettingsAccordion
          title="App Branding"
          icon={<ImagePlus className="h-4 w-4" />}
          iconMotion="nod"
          animationDelay="75ms"
          summary={
            <span className="text-xs text-muted-foreground">
              {customBrandingCount > 0
                ? `${customBrandingCount} custom`
                : "Default"}
            </span>
          }
        >
          <div className="space-y-2 pb-4 pt-1">
            {renderBrandingControl("banner", "Lobby Banner", "wide")}
            {renderBrandingControl("logo", "App Logo", "square")}
            {!webMode && renderBrandingControl("launcherIcon", "Launcher Icon", "square")}
            {brandingError && (
              <p role="alert" className="text-xs text-destructive">
                {brandingError}
              </p>
            )}
          </div>
        </SettingsAccordion>
      </div>
      )}

      {!isSimple && (
      <div className={activeCategory === "display" ? "space-y-2.5" : "hidden"}>
        {/* 3. Performance & Visual Effects */}
        <SettingsAccordion
          title="Performance & Effects"
          icon={<Gauge className="h-4 w-4" />}
          iconMotion="dial"
          animationDelay="50ms"
          summary={
            <span className="text-xs text-muted-foreground">
              {perfSummaryLabel}
            </span>
          }
        >
          <div className="space-y-3 pb-4 pt-1">
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-background/70 p-1">
              {(
                [
                  { id: "auto" as PerformanceMode, label: "Auto" },
                  { id: "high" as PerformanceMode, label: "High" },
                  { id: "lite" as PerformanceMode, label: "Lite" },
                ] as const
              ).map((mode) => {
                const active = visualEffects.performanceMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    data-testid={`perf-mode-${mode.id}`}
                    onClick={() =>
                      updateVisualEffectsPref({ performanceMode: mode.id })
                    }
                    className={`h-9 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>

            <div className="divide-y divide-border/60 rounded-xl border border-border bg-background/70 px-3">
              <div className="flex min-h-[44px] items-center justify-between gap-4 py-2">
                <label
                  htmlFor="bounce-animations-switch"
                  className="cursor-pointer text-xs font-medium text-foreground"
                >
                  Bounce Animations
                </label>
                <Switch
                  id="bounce-animations-switch"
                  checked={bounceEnabled}
                  onCheckedChange={updateBounceAnimation}
                  aria-label="Bounce animations"
                />
              </div>

              <div className="flex min-h-[44px] items-center justify-between gap-4 py-2">
                <label
                  htmlFor="scroll-reveal-switch"
                  className="cursor-pointer text-xs font-medium text-foreground"
                >
                  Scroll Reveal
                </label>
                <Switch
                  id="scroll-reveal-switch"
                  checked={scrollRevealEnabled}
                  onCheckedChange={updateScrollReveal}
                  aria-label="Scroll reveal animations"
                />
              </div>

              <div className="flex min-h-[44px] items-center justify-between gap-4 py-2">
                <label
                  htmlFor="press-sheen-switch"
                  className="cursor-pointer text-xs font-medium text-foreground"
                >
                  Tap Sheen
                </label>
                <Switch
                  id="press-sheen-switch"
                  checked={visualEffects.pressSheen}
                  onCheckedChange={(checked) =>
                    updateVisualEffectsPref({ pressSheen: checked })
                  }
                  aria-label="Interactive tap sheen"
                />
              </div>

              <div className="flex min-h-[44px] items-center justify-between gap-4 py-2">
                <label
                  htmlFor="ambient-glow-switch"
                  className="cursor-pointer text-xs font-medium text-foreground"
                >
                  Backdrop Orbs
                </label>
                <Switch
                  id="ambient-glow-switch"
                  checked={visualEffects.ambientGlow}
                  onCheckedChange={(checked) =>
                    updateVisualEffectsPref({ ambientGlow: checked })
                  }
                  aria-label="Ambient backdrop orbs"
                />
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-border bg-background/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">
                  Tap Effects
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {activeTapEffectMeta.name}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {TAP_EFFECT_OPTIONS.map((option) => {
                  const selected = tapEffect === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      data-tap-effect-picker="true"
                      data-testid={`tap-effect-option-${option.id}`}
                      aria-pressed={selected}
                      onClick={(event) => updateTapEffect(option.id, event)}
                      className={`group flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-all cursor-pointer ${
                        selected
                          ? "border-primary bg-primary/10 text-foreground shadow-xs"
                          : "border-border/70 bg-card/60 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                      }`}
                    >
                      <span className="flex w-full items-center justify-between gap-1 text-xs font-semibold">
                        <span className="truncate">{option.name}</span>
                        {selected && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                        )}
                      </span>
                      <span className="mt-0.5 line-clamp-1 text-[10px] leading-tight text-muted-foreground">
                        {option.subtitle}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {bounceError && (
              <p role="alert" className="text-xs text-destructive">
                {bounceError}
              </p>
            )}
          </div>
        </SettingsAccordion>

        {/* 4. Dropdown Animation */}
        <SettingsAccordion
          title="Dropdowns"
          icon={<Sparkles className="h-4 w-4" />}
          iconMotion="spin"
          animationDelay="75ms"
          summary={
            <span className="text-xs capitalize text-muted-foreground">
              {activeDropdownMeta.shortLabel} · {dropdownSpeed}
            </span>
          }
        >
          <div className="space-y-3 pb-4 pt-1">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {DROPDOWN_ANIMATION_OPTIONS.map((option) => {
                const selected = dropdownAnimation === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => updateDropdownAnimation(option.id)}
                    className={`flex h-9 items-center justify-between gap-1 rounded-xl border px-2.5 text-xs font-semibold transition-all cursor-pointer ${
                      selected
                        ? "border-primary bg-primary/12 text-foreground"
                        : "border-border bg-background/70 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    }`}
                  >
                    <span className="truncate">{option.shortLabel}</span>
                    {selected && (
                      <Check className="h-3 w-3 shrink-0 text-primary" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="grid flex-1 grid-cols-3 gap-1 rounded-xl border border-border bg-background/70 p-1">
                {(
                  [
                    { id: "slow" as DropdownSpeed, label: "Slow" },
                    { id: "normal" as DropdownSpeed, label: "Normal" },
                    { id: "fast" as DropdownSpeed, label: "Fast" },
                  ] as const
                ).map((spd) => {
                  const selected = dropdownSpeed === spd.id;
                  return (
                    <button
                      key={spd.id}
                      type="button"
                      onClick={() => updateDropdownSpeed(spd.id)}
                      className={`h-8 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        selected
                          ? "bg-primary/15 text-primary"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {spd.label}
                    </button>
                  );
                })}
              </div>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="group inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-sm cursor-pointer"
                  >
                    <Wand2 className="h-3.5 w-3.5 transition-transform duration-200 ease-out group-data-[state=open]:-rotate-12 group-data-[state=open]:scale-110" />
                    Test
                    <ChevronDown className="h-3.5 w-3.5 transition-transform duration-200 ease-out group-data-[state=open]:rotate-180" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem>
                    <Sparkles className="h-4 w-4 text-primary" />
                    <span>HD Video</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Wand2 className="h-4 w-4 text-primary" />
                    <span>MP3 Audio</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Layers className="h-4 w-4 text-primary" />
                    <span>Slideshow ZIP</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {(dropdownAnimationError || dropdownSpeedError) && (
              <p role="alert" className="text-xs text-destructive">
                {dropdownAnimationError || dropdownSpeedError}
              </p>
            )}
          </div>
        </SettingsAccordion>

        {/* 5. Screen Transitions */}
        <SettingsAccordion
          title="Screen Transitions"
          icon={<Film className="h-4 w-4" />}
          iconMotion="slide"
          animationDelay="100ms"
          summary={
            <span className="text-xs text-muted-foreground">
              {activeTransitionMeta.shortLabel}
            </span>
          }
        >
          <div className="space-y-3 pb-4 pt-1">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {SCREEN_TRANSITION_OPTIONS.map((option) => {
                const selected = screenTransition === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => updateScreenTransition(option.id)}
                    className={`flex h-9 items-center justify-between gap-1 rounded-xl border px-2.5 text-xs font-semibold transition-all cursor-pointer ${
                      selected
                        ? "border-primary bg-primary/12 text-primary"
                        : "border-border bg-background/70 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    }`}
                  >
                    <span className="truncate">{option.shortLabel}</span>
                    {selected && <Check className="h-3 w-3 shrink-0" />}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-border bg-background/70 p-2.5 overflow-hidden">
              <div
                key={`${screenTransition}-${transitionPreviewNonce}`}
                className={`flex flex-1 items-center justify-between rounded-lg border border-primary/30 bg-card px-3 py-2 ${
                  screenTransition === "none"
                    ? ""
                    : `screen-transition screen-transition--${screenTransition}`
                }`}
              >
                <span className="text-xs font-semibold text-foreground">
                  {activeTransitionMeta.shortLabel}
                </span>
                <span className="text-[11px] text-primary font-semibold">
                  Taotik
                </span>
              </div>
              <button
                type="button"
                onClick={() => setTransitionPreviewNonce((n) => n + 1)}
                aria-label="Replay transition preview"
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-primary/35 bg-primary/10 px-2.5 text-xs font-semibold text-primary hover:bg-primary/20 cursor-pointer"
              >
                <Play className="h-3 w-3 fill-current" />
                Replay
              </button>
            </div>

            {transitionError && (
              <p role="alert" className="text-xs text-destructive">
                {transitionError}
              </p>
            )}
          </div>
        </SettingsAccordion>

        {/* 6. Display Size & Top Bar */}
        <SettingsAccordion
          title={webMode ? "Display Size" : "Display & Top Bar"}
          icon={<MonitorSmartphone className="h-4 w-4" />}
          iconMotion="lift"
          animationDelay="125ms"
          summary={
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {appliedDisplayScale}%
              {!webMode && appliedTopBarOffset !== DEFAULT_TOP_BAR_OFFSET
                ? ` · ${appliedTopBarOffset}px`
                : ""}
            </span>
          }
        >
          <div className="space-y-4 pb-4 pt-1">
            {/* Display Scale */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground">
                  Display Size
                </span>
                <span className="font-mono tabular-nums text-muted-foreground">
                  {pendingDisplayScale}% ·{" "}
                  {describeDisplayScale(pendingDisplayScale)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Decrease display size"
                  disabled={pendingDisplayScale <= MIN_DISPLAY_SCALE}
                  onClick={() =>
                    setPendingDisplayScale((current) =>
                      clampDisplayScale(current - DISPLAY_SCALE_STEP),
                    )
                  }
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background/70 text-foreground hover:border-primary/50 hover:text-primary disabled:opacity-40"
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
                    if (typeof next === "number")
                      setPendingDisplayScale(clampDisplayScale(next));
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
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background/70 text-foreground hover:border-primary/50 hover:text-primary disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-1">
                {[65, 75, 85, 100, 110].map((mark) => (
                  <button
                    key={mark}
                    type="button"
                    onClick={() => setPendingDisplayScale(mark)}
                    className={`rounded-md px-2 py-1 font-mono text-[11px] font-medium tabular-nums transition-colors ${
                      pendingDisplayScale === mark
                        ? "bg-primary/15 text-primary"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {mark}%
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="apply-display-scale"
                  onClick={handleApplyDisplayScale}
                  disabled={pendingDisplayScale === appliedDisplayScale}
                  className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {pendingDisplayScale === appliedDisplayScale
                    ? "Applied"
                    : `Apply ${pendingDisplayScale}%`}
                </button>
                {(appliedDisplayScale !== DEFAULT_DISPLAY_SCALE ||
                  pendingDisplayScale !== DEFAULT_DISPLAY_SCALE) && (
                  <button
                    type="button"
                    onClick={handleResetDisplayScale}
                    className="inline-flex h-9 items-center justify-center gap-1 rounded-xl border border-border bg-background/70 px-3 text-xs font-medium text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* Top Bar Offset (Android status bar / notch adjustment only) */}
            {!webMode && (
              <div className="space-y-2.5 border-t border-border/60 pt-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                    <ArrowUpDown className="h-3.5 w-3.5 text-primary" />
                    Top Bar Height
                  </span>
                  <span className="font-mono tabular-nums text-muted-foreground">
                    {pendingTopBarOffset}px ·{" "}
                    {describeTopBarOffset(pendingTopBarOffset)}
                  </span>
                </div>

                <div className="relative h-24 rounded-xl border border-border/70 bg-gradient-to-b from-primary/15 via-background/80 to-background overflow-hidden">
                  <div
                    className="flex items-center justify-between px-3 transition-[padding] duration-150"
                    style={{
                      paddingTop: `${Math.round((pendingTopBarOffset / MAX_TOP_BAR_OFFSET) * 52 + 8)}px`,
                    }}
                  >
                    <span className="font-syne text-xs font-bold text-foreground">
                      Taotik
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-black/50 px-2 py-0.5 text-[10px] font-medium text-white">
                      <MenuIcon className="h-3 w-3 text-primary" />
                      Menu
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Move top buttons higher"
                    disabled={pendingTopBarOffset <= MIN_TOP_BAR_OFFSET}
                    onClick={() =>
                      setPendingTopBarOffset((current) =>
                        clampTopBarOffset(current - TOP_BAR_OFFSET_STEP),
                      )
                    }
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background/70 text-foreground hover:border-primary/50 hover:text-primary disabled:opacity-40"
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
                      if (typeof next === "number")
                        setPendingTopBarOffset(clampTopBarOffset(next));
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
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background/70 text-foreground hover:border-primary/50 hover:text-primary disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="apply-top-bar-offset"
                    onClick={handleApplyTopBarOffset}
                    disabled={pendingTopBarOffset === appliedTopBarOffset}
                    className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {pendingTopBarOffset === appliedTopBarOffset
                      ? "Applied"
                      : `Apply ${pendingTopBarOffset}px`}
                  </button>
                  {(appliedTopBarOffset !== DEFAULT_TOP_BAR_OFFSET ||
                    pendingTopBarOffset !== DEFAULT_TOP_BAR_OFFSET) && (
                    <button
                      type="button"
                      onClick={handleResetTopBarOffset}
                      className="inline-flex h-9 items-center justify-center gap-1 rounded-xl border border-border bg-background/70 px-3 text-xs font-medium text-muted-foreground hover:text-foreground"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </SettingsAccordion>
      </div>
      )}

      <div className={activeCategory === "tools" ? "space-y-2.5" : "hidden"}>
        {/* 8.5. Share-Sheet Fast Lane */}
        <SettingsAccordion
          title="Share-Sheet Fast Lane"
          icon={<Zap className="h-4 w-4" />}
          iconMotion="nod"
          animationDelay="185ms"
          summary={
            <span className="text-xs text-muted-foreground">
              {fastLanePrefs.enabled
                ? fastLanePrefs.autoSaveOnShare
                  ? "Instant Save"
                  : `Mini-Sheet · ${
                      FAST_LANE_DEFAULT_QUALITY_OPTIONS.find(
                        (opt) => opt.id === fastLanePrefs.defaultQuality,
                      )?.label ?? fastLanePrefs.defaultQuality
                    }`
                : "Off"}
            </span>
          }
        >
          <div className="space-y-3 pb-4 pt-1">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/70 px-3 py-2.5">
              <div className="min-w-0">
                <label
                  htmlFor="fast-lane-enabled-switch"
                  className="block text-xs font-semibold text-foreground"
                >
                  Fast-Lane Mini-Sheet Overlay
                </label>
                <p className="text-[11px] text-muted-foreground">
                  Share from TikTok, IG, or YouTube to pick quality and save in
                  the background without leaving the app.
                </p>
              </div>
              <Switch
                id="fast-lane-enabled-switch"
                data-testid="fast-lane-enabled-switch"
                checked={fastLanePrefs.enabled}
                onCheckedChange={(checked) => {
                  const next = saveShareFastLanePrefs({ enabled: checked });
                  setFastLanePrefs(next);
                  toast({
                    title: checked
                      ? "Share-Sheet Fast Lane enabled"
                      : "Share-Sheet Fast Lane disabled",
                    description: checked
                      ? "Sharing links opens the compact overlay."
                      : "Sharing links opens the full Taotik app instead.",
                  });
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/70 px-3 py-2.5">
              <div className="min-w-0">
                <label
                  htmlFor="fast-lane-autosave-switch"
                  className="block text-xs font-semibold text-foreground"
                >
                  Instant 1-Tap Auto-Save
                </label>
                <p className="text-[11px] text-muted-foreground">
                  Skip the quality sheet and save immediately at your preferred
                  quality.
                </p>
              </div>
              <Switch
                id="fast-lane-autosave-switch"
                data-testid="fast-lane-autosave-switch"
                disabled={!fastLanePrefs.enabled}
                checked={fastLanePrefs.autoSaveOnShare}
                onCheckedChange={(checked) => {
                  const next = saveShareFastLanePrefs({
                    autoSaveOnShare: checked,
                  });
                  setFastLanePrefs(next);
                }}
              />
            </div>

            <div className="space-y-2 rounded-xl border border-border bg-background/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  Preferred Default Quality
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {FAST_LANE_DEFAULT_QUALITY_OPTIONS.find(
                    (opt) => opt.id === fastLanePrefs.defaultQuality,
                  )?.hint ?? "Best HD / Original"}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
                {FAST_LANE_DEFAULT_QUALITY_OPTIONS.map((option) => {
                  const selected = fastLanePrefs.defaultQuality === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      data-testid={`fast-lane-default-quality-${option.id}`}
                      aria-pressed={selected}
                      onClick={() => {
                        const next = saveShareFastLanePrefs({
                          defaultQuality: option.id as FastLaneDefaultQuality,
                        });
                        setFastLanePrefs(next);
                      }}
                      className={`flex h-9 items-center justify-between gap-1 rounded-xl border px-2.5 text-xs font-semibold transition-all cursor-pointer ${
                        selected
                          ? "border-primary bg-primary/15 text-primary"
                          : "border-border bg-card/70 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                      }`}
                    >
                      <span className="truncate">{option.label}</span>
                      {selected && <Check className="h-3 w-3 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="fast-lane-preview-btn"
                onClick={() => {
                  setFastLaneSampleUrl(SHARE_FAST_LANE_PRESETS[0].url);
                  setFastLanePreviewOpen(true);
                }}
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-primary/40 bg-primary/12 px-3 text-xs font-semibold text-primary transition-colors hover:bg-primary/20 cursor-pointer"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>Preview Mini-Sheet</span>
              </button>

              {typeof window !== "undefined" &&
                Boolean(
                  (
                    window as Window & {
                      AndroidStorageBridge?: {
                        launchShareFastLaneSample?: (url: string) => boolean;
                      };
                    }
                  ).AndroidStorageBridge?.launchShareFastLaneSample,
                ) && (
                  <button
                    type="button"
                    data-testid="fast-lane-native-test-btn"
                    onClick={() => {
                      syncShareFastLaneThemeToAndroid();
                      const launched = (
                        window as Window & {
                          AndroidStorageBridge?: {
                            launchShareFastLaneSample?: (url: string) => boolean;
                          };
                        }
                      ).AndroidStorageBridge?.launchShareFastLaneSample?.(
                        SHARE_FAST_LANE_PRESETS[0].url,
                      );
                      if (!launched) {
                        setFastLanePreviewOpen(true);
                      }
                    }}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 cursor-pointer"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    <span>Launch Android Overlay</span>
                  </button>
                )}
            </div>
          </div>
        </SettingsAccordion>

        {/* 8b. Floating Window */}
        <SettingsAccordion
          title="Floating Window"
          icon={<PictureInPicture2 className="h-4 w-4" />}
          iconMotion="lift"
          animationDelay="190ms"
          summary={
            <span className="text-xs text-muted-foreground">
              {floatingPrefs.enabled
                ? `${floatingIconMeta.characterName} · On`
                : "Off"}
            </span>
          }
        >
          <div className="space-y-3 pb-4 pt-1">
            {/* Active Character Theme icon preview */}
            <div className="flex items-center gap-3 rounded-xl border border-border bg-background/70 px-3 py-2.5">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-background p-[2px]"
                style={{ border: `2.5px solid ${floatingIconMeta.accent}` }}
              >
                <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-card">
                  {floatingIconMeta.iconSrc ? (
                    <img
                      src={floatingIconMeta.iconSrc}
                      alt={floatingIconMeta.characterName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-sm font-bold text-foreground">
                      {floatingIconMeta.characterName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-foreground">
                  {floatingIconMeta.characterName} Floating Icon
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {isSimple
                    ? "Uses a clean minimal icon while Simple Mode is active."
                    : "Automatically matches your selected Character Theme icon."}
                </p>
              </div>
              <span
                className="shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold"
                style={{
                  color: floatingIconMeta.accent,
                  backgroundColor: `${floatingIconMeta.accent}22`,
                }}
              >
                {floatingPlatform === "android"
                  ? "Android"
                  : floatingPlatform === "windows"
                    ? "Windows PC"
                    : "Preview"}
              </span>
            </div>

            {/* Master optional toggle */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/70 px-3 py-2.5">
              <div className="min-w-0">
                <label
                  htmlFor="floating-window-enabled-switch"
                  className="block text-xs font-semibold text-foreground"
                >
                  Enable Floating Icon
                </label>
                <p className="text-[11px] text-muted-foreground">
                  Keep a draggable icon over apps like X (Twitter). Tap it to
                  detect the video and open the download sheet without copying
                  links.
                </p>
              </div>
              <Switch
                id="floating-window-enabled-switch"
                data-testid="floating-window-enabled-switch"
                checked={floatingPrefs.enabled}
                onCheckedChange={(checked) => {
                  syncFloatingWindowThemeToNative();
                  const next = saveFloatingWindowPrefs({ enabled: checked });
                  setFloatingPrefs(next);
                  if (floatingPlatform === "android" && checked) {
                    const perms = getFloatingWindowPermissions();
                    setFloatingPerms(perms);
                    if (!perms.overlayGranted) {
                      requestFloatingOverlayPermission();
                      toast({
                        title: "Allow Display over other apps",
                        description:
                          "Allow Display over other apps so the floating icon can appear over Facebook, X, and other apps.",
                      });
                    } else if (perms.isXiaomi && !perms.backgroundPopupGranted) {
                      toast({
                        title: "Allow Background pop-up windows",
                        description:
                          "Tap Allow next to Background pop-up windows below so tapping the floating icon opens the download sheet.",
                      });
                    } else if (
                      next.onlyInSupportedApps &&
                      !perms.accessibilityGranted
                    ) {
                      toast({
                        title: "Enable Screen Detection",
                        description:
                          "Enable Screen Detection below so the floating icon only appears inside supported apps.",
                      });
                    }
                  } else if (floatingPlatform === "web") {
                    setFloatingPreviewActive(checked);
                    dispatchFloatingWindowPreviewToggle(checked);
                  } else {
                    refreshFloatingState();
                    toast({
                      title: checked
                        ? "Floating Window enabled"
                        : "Floating Window disabled",
                      description: checked
                        ? `Showing ${floatingIconMeta.characterName} floating icon.`
                        : "Floating icon hidden.",
                    });
                  }
                }}
              />
            </div>

            {/* Auto-detect URL toggle */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/70 px-3 py-2.5">
              <div className="min-w-0">
                <label
                  htmlFor="floating-window-autodetect-switch"
                  className="block text-xs font-semibold text-foreground"
                >
                  Auto-Detect Video on Tap
                </label>
                <p className="text-[11px] text-muted-foreground">
                  {floatingPlatform === "windows"
                    ? "Checks your active browser address bar and clipboard when clicked."
                    : "Reads visible video links (with clipboard fallback) when tapped."}
                </p>
              </div>
              <Switch
                id="floating-window-autodetect-switch"
                data-testid="floating-window-autodetect-switch"
                checked={floatingPrefs.autoDetectOnTap}
                onCheckedChange={(checked) => {
                  const next = saveFloatingWindowPrefs({
                    autoDetectOnTap: checked,
                  });
                  setFloatingPrefs(next);
                }}
              />
            </div>

            {/* Auto-hide to side edge toggle */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/70 px-3 py-2.5">
              <div className="min-w-0">
                <label
                  htmlFor="floating-window-autohide-switch"
                  className="block text-xs font-semibold text-foreground"
                >
                  Hide to Side When Idle
                </label>
                <p className="text-[11px] text-muted-foreground">
                  Tucks the icon partially off the left or right edge so it stays
                  out of your way. Tap or hover to bring it back out.
                </p>
              </div>
              <Switch
                id="floating-window-autohide-switch"
                data-testid="floating-window-autohide-switch"
                checked={floatingPrefs.autoHideToEdge}
                onCheckedChange={(checked) => {
                  const next = saveFloatingWindowPrefs({
                    autoHideToEdge: checked,
                  });
                  setFloatingPrefs(next);
                }}
              />
            </div>

            {/* Only appear in supported apps toggle */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/70 px-3 py-2.5">
              <div className="min-w-0">
                <label
                  htmlFor="floating-window-supported-only-switch"
                  className="block text-xs font-semibold text-foreground"
                >
                  Only Show in Supported Apps
                </label>
                <p className="text-[11px] text-muted-foreground">
                  {floatingPlatform === "android"
                    ? "Shows only when X, TikTok, YouTube, Instagram, Facebook, Reddit, Pinterest, Threads, Spotify, or TeraBox is open (requires Screen Detection permission)."
                    : "Shows only when a supported app or browser tab (X, TikTok, YouTube, Instagram, etc.) is active."}
                </p>
              </div>
              <Switch
                id="floating-window-supported-only-switch"
                data-testid="floating-window-supported-only-switch"
                checked={floatingPrefs.onlyInSupportedApps}
                onCheckedChange={(checked) => {
                  const next = saveFloatingWindowPrefs({
                    onlyInSupportedApps: checked,
                  });
                  setFloatingPrefs(next);
                }}
              />
            </div>

            {/* Android permissions checklist */}
            {floatingPlatform === "android" && (
              <div className="space-y-2 rounded-xl border border-border bg-background/70 p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                  <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                  <span>Android Permissions</span>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      Display over other apps
                    </p>
                    <p className="text-muted-foreground">
                      Required for the floating bubble
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="floating-overlay-perm-btn"
                    onClick={() => {
                      requestFloatingOverlayPermission();
                      setTimeout(refreshFloatingState, 600);
                    }}
                    className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
                      floatingPerms.overlayGranted
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-primary text-primary-foreground"
                    }`}
                  >
                    {floatingPerms.overlayGranted ? "Granted" : "Allow"}
                  </button>
                </div>

                {floatingPerms.isXiaomi && (
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">
                        Background pop-up windows
                      </p>
                      <p className="text-muted-foreground">
                        Required on Xiaomi/Redmi/POCO so tapping opens the download sheet
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid="floating-bg-popup-perm-btn"
                      onClick={() => {
                        requestFloatingBackgroundPopupPermission();
                        setTimeout(refreshFloatingState, 600);
                      }}
                      className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
                        floatingPerms.backgroundPopupGranted
                          ? "bg-emerald-500/15 text-emerald-400"
                          : "bg-primary text-primary-foreground"
                      }`}
                    >
                      {floatingPerms.backgroundPopupGranted ? "Allowed" : "Allow"}
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      Screen Detection (Accessibility)
                    </p>
                    <p className="text-muted-foreground">
                      Controls Only Show in Supported Apps &amp; detects video links on screen
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="floating-accessibility-perm-btn"
                    onClick={() => {
                      openFloatingAccessibilitySettings();
                      setTimeout(refreshFloatingState, 600);
                    }}
                    className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
                      floatingPerms.accessibilityGranted
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "border border-border bg-card text-foreground hover:border-primary/40"
                    }`}
                  >
                    {floatingPerms.accessibilityGranted
                      ? floatingPerms.accessibilityConnected
                        ? "Active"
                        : "Enabled"
                      : "Enable"}
                  </button>
                </div>
              </div>
            )}

            {/* Preview / Test row */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="floating-window-preview-btn"
                onClick={() => {
                  const next = !floatingPreviewActive;
                  setFloatingPreviewActive(next);
                  dispatchFloatingWindowPreviewToggle(next);
                }}
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-primary/40 bg-primary/12 px-3 text-xs font-semibold text-primary transition-colors hover:bg-primary/20 cursor-pointer"
              >
                <PictureInPicture2 className="h-3.5 w-3.5" />
                <span>
                  {floatingPreviewActive
                    ? "Hide Preview Icon"
                    : "Preview Floating Icon"}
                </span>
              </button>

              {floatingPlatform !== "web" && (
                <button
                  type="button"
                  data-testid="floating-window-test-btn"
                  onClick={() => {
                    syncFloatingWindowThemeToNative();
                    launchFloatingBubbleTest(
                      SHARE_FAST_LANE_PRESETS.find((p) => p.id === "twitter")
                        ?.url ?? "",
                    );
                  }}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 cursor-pointer"
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>
                    {floatingPlatform === "windows"
                      ? "Test Floating Sheet"
                      : "Test Detect"}
                  </span>
                </button>
              )}
            </div>

            {floatingPlatform === "web" && (
              <p className="text-[11px] text-muted-foreground">
                System-wide floating overlay works inside Taotik APK (Android)
                and Taotik PC (Windows). Use Preview above to try the icon
                inside this browser.
              </p>
            )}
          </div>
        </SettingsAccordion>
      </div>

      <div className={activeCategory === "system" ? "space-y-2.5" : "hidden"}>
        {isSimple && (
          <SettingsAccordion
            title={webMode ? "Display Size" : "Display & Top Bar"}
            icon={<MonitorSmartphone className="h-4 w-4" />}
            iconMotion="lift"
            animationDelay="0ms"
            summary={
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {appliedDisplayScale}%
                {!webMode && appliedTopBarOffset !== DEFAULT_TOP_BAR_OFFSET
                  ? ` · ${appliedTopBarOffset}px`
                  : ""}
              </span>
            }
          >
            <div className="space-y-4 pb-4 pt-1">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-foreground">Display Size</span>
                  <span className="font-mono tabular-nums text-muted-foreground">
                    {pendingDisplayScale}% · {describeDisplayScale(pendingDisplayScale)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease display size"
                    disabled={pendingDisplayScale <= MIN_DISPLAY_SCALE}
                    onClick={() =>
                      setPendingDisplayScale((current) =>
                        clampDisplayScale(current - DISPLAY_SCALE_STEP),
                      )
                    }
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:border-primary disabled:opacity-40 cursor-pointer"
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
                      if (typeof next === "number")
                        setPendingDisplayScale(clampDisplayScale(next));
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
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:border-primary disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleApplyDisplayScale}
                    disabled={pendingDisplayScale === appliedDisplayScale}
                    className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {pendingDisplayScale === appliedDisplayScale
                      ? "Applied"
                      : `Apply ${pendingDisplayScale}%`}
                  </button>
                  {(appliedDisplayScale !== DEFAULT_DISPLAY_SCALE ||
                    pendingDisplayScale !== DEFAULT_DISPLAY_SCALE) && (
                    <button
                      type="button"
                      onClick={handleResetDisplayScale}
                      className="inline-flex h-9 items-center justify-center gap-1 rounded-lg border border-border bg-background px-3 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </button>
                  )}
                </div>
              </div>
              {!webMode && (
                <div className="space-y-2.5 border-t border-border pt-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-foreground">Top Bar Height</span>
                    <span className="font-mono tabular-nums text-muted-foreground">
                      {pendingTopBarOffset}px · {describeTopBarOffset(pendingTopBarOffset)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Move top buttons higher"
                      disabled={pendingTopBarOffset <= MIN_TOP_BAR_OFFSET}
                      onClick={() =>
                        setPendingTopBarOffset((current) =>
                          clampTopBarOffset(current - TOP_BAR_OFFSET_STEP),
                        )
                      }
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground disabled:opacity-40 cursor-pointer"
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
                        if (typeof next === "number")
                          setPendingTopBarOffset(clampTopBarOffset(next));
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
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyTopBarOffset}
                    disabled={pendingTopBarOffset === appliedTopBarOffset}
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50 cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {pendingTopBarOffset === appliedTopBarOffset
                      ? "Applied"
                      : `Apply ${pendingTopBarOffset}px`}
                  </button>
                </div>
              )}
            </div>
          </SettingsAccordion>
        )}

        {/* 9. Storage & Cache */}
        <SettingsAccordion
          title="Storage & Cache"
          icon={<HardDrive className="h-4 w-4" />}
          iconMotion="slide"
          animationDelay="200ms"
          summary={
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {cacheInfo
                ? cacheInfo.totalBytes > 0
                  ? formatStorageBytes(cacheInfo.totalBytes)
                  : "Clean"
                : "—"}
            </span>
          }
        >
          <div className="space-y-3 pb-4 pt-1">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/70 px-3 py-2.5">
              <div>
                <p className="font-mono text-base font-bold tabular-nums text-foreground">
                  {loadingCache && !cacheInfo
                    ? "Scanning…"
                    : formatStorageBytes(cacheInfo?.totalBytes ?? 0)}
                </p>
                {cacheInfo && (
                  <p className="text-[11px] text-muted-foreground">
                    {cacheInfo.historyCount} history item
                    {cacheInfo.historyCount === 1 ? "" : "s"}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void refreshCacheInfo()}
                disabled={loadingCache || clearingCache}
                aria-label="Refresh cache storage size"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingCache ? "animate-spin" : ""}`}
                />
              </button>
            </div>

            {cacheInfo && (
              <div className="grid grid-cols-2 gap-1.5 text-xs">
                <div className="flex items-center justify-between rounded-lg border border-border/70 bg-background/50 px-2.5 py-2">
                  <span className="text-muted-foreground">Compressed</span>
                  <span className="font-mono font-semibold tabular-nums text-foreground">
                    {formatStorageBytes(cacheInfo.breakdown.compressedVideos)}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border/70 bg-background/50 px-2.5 py-2">
                  <span className="text-muted-foreground">Temp</span>
                  <span className="font-mono font-semibold tabular-nums text-foreground">
                    {formatStorageBytes(cacheInfo.breakdown.tempDownloads)}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border/70 bg-background/50 px-2.5 py-2">
                  <span className="text-muted-foreground">Update APKs</span>
                  <span className="font-mono font-semibold tabular-nums text-foreground">
                    {formatStorageBytes(cacheInfo.breakdown.updateApks)}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border/70 bg-background/50 px-2.5 py-2">
                  <span className="text-muted-foreground">History</span>
                  <span className="font-mono font-semibold tabular-nums text-foreground">
                    {formatStorageBytes(cacheInfo.breakdown.historyBytes)}
                  </span>
                </div>
              </div>
            )}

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
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-primary/40 bg-primary/10 px-4 text-xs font-semibold text-primary transition-colors hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {clearingCache ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Clearing…
                </>
              ) : (
                <>
                  <Trash2 className="h-4 w-4" />
                  Clear Cache &amp; History
                </>
              )}
            </button>
          </div>
        </SettingsAccordion>

        {floatingPlatform === "android" && (
          <div className="rounded-2xl border border-border/80 bg-card p-4 shadow-sm">
            <AppPermissionsChecklist />
          </div>
        )}

        <div className="flex items-center justify-between gap-3 rounded-2xl border border-border/80 bg-card px-4 py-3 shadow-sm">
          <div className="min-w-0">
            <p className="text-xs font-bold text-foreground">First-Time Welcome Guide</p>
            <p className="text-[11px] text-muted-foreground">
              Replay the welcome setup guide anytime.
            </p>
          </div>
          <button
            type="button"
            data-testid="btn-replay-onboarding"
            onClick={() => requestOnboardingReplay()}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-3 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Replay Tour</span>
          </button>
        </div>
      </div>

      <ShareFastLaneSheet
        open={fastLanePreviewOpen}
        onClose={() => setFastLanePreviewOpen(false)}
        defaultQuality={fastLanePrefs.defaultQuality}
        initialUrl={fastLaneSampleUrl}
      />
    </div>
  );
}
