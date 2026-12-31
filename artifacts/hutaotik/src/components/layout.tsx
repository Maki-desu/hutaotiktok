import { memo, ReactNode, useState, useCallback, useEffect, useRef, type MouseEvent } from "react";
import {
  useGetPublicSettings,
  getGetPublicSettingsQueryKey,
} from "@workspace/api-client-react";
import {
  Check,
  ChevronDown,
  Coffee,
  Copy,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  History as HistoryIcon,
  Home as HomeIcon,
  Lightbulb,
  Menu,
  Settings as SettingsIcon,
  Sliders,
  Smartphone,
  Snowflake,
  Sparkles,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { apiUrl } from "@/lib/api-url";
import { loadBrandingImages, onBrandingChanged } from "@/lib/app-branding";
import {
  getCompanionDisplayTitle,
  loadCompanionCharacter,
  onCompanionCharacterChanged,
  type CompanionCharacterId,
} from "@/lib/companion-character";
import {
  loadCustomCompanionBrandingAssets,
  onCompanionBrandingChanged,
  resolveEffectiveCompanionBranding,
  type CustomCompanionBrandingMap,
  type EffectiveCompanionBranding,
} from "@/lib/companion-branding";
import {
  GHOST_FALLBACK_SVG,
  getCompanionOrbitSpec,
} from "@/lib/companion-orbit-motifs";
import { CompanionFooterPair, CompanionMascot } from "@/components/companion-mascot";
import {
  ReplyNotificationsMenu,
  SuggestionsUnreadBadge,
} from "@/components/reply-notifications-menu";
import { OptCloudMenu } from "@/components/opt-cloud-menu";
import { DatabaseInactiveBanner } from "@/components/database-inactive-banner";
import {
  WebAppDownloadBanner,
  useResolvedWebAppDownload,
} from "@/components/web-app-download-banner";
import { ScheduledEventBanner } from "@/components/scheduled-event-banner";
import { FestiveTrim } from "@/components/christmas-snow-overlay";
import { saveSnowHiddenByUser, useSeasonalTheme } from "@/lib/seasonal-theme";
import { FirstTimeOnboarding } from "@/components/first-time-onboarding";
import { FirstLaunchPermissionsPrompt } from "@/components/app-permissions-checklist";
import {
  canOpenPcDownloadsFolder,
  isDesktopPcEdition,
  isWebEdition,
  openPcDownloadsFolder,
} from "@/lib/web-edition";
import {
  applyExternalAppIdentity,
  onExternalIdentityChanged,
} from "@/lib/external-app-identity";
import { useSimpleMode } from "@/lib/simple-mode";
import logoFallback from "@assets/b52ef5e5af44af36517e4b1568bff58a_1780063742037.jpg";
import bannerFallback from "@assets/4fb7478f6043ee9849d2fbb866bc6489_1780063761840.jpg";

function normalizeUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  if (/^https?:\/\//i.test(url)) return url;
  return `https://${url}`;
}

const prefetchedRouteChunks = new Set<string>();
const ROUTE_CHUNK_PREFETCHERS: Record<string, () => Promise<unknown>> = {
  "/downloads": () => import("@/pages/downloads"),
  "/taopreferences": () => import("@/pages/taopreferences"),
  "/history": () => import("@/pages/history"),
  "/taotools": () => import("@/pages/taotools"),
  "/updates": () => import("@/pages/updates"),
  "/suggestions": () => import("@/pages/suggestions"),
  "/settings": () => import("@/pages/settings"),
  "/database": () => import("@/pages/database-connection"),
};

function prefetchRouteChunk(path: string): void {
  if (prefetchedRouteChunks.has(path)) return;
  const loader = ROUTE_CHUNK_PREFETCHERS[path];
  if (!loader) return;
  prefetchedRouteChunks.add(path);
  void loader().catch(() => {
    prefetchedRouteChunks.delete(path);
  });
}

const ORBIT_SLOTS = [
  { anim: "ghost-orbit-0", dur: 8,  delay: 0,  size: 13, opacity: 0.62, bob: 2.0 },
  { anim: "ghost-orbit-1", dur: 13, delay: -5, size: 11, opacity: 0.46, bob: 2.6 },
  { anim: "ghost-orbit-2", dur: 10, delay: -3, size: 14, opacity: 0.55, bob: 1.8 },
  { anim: "ghost-orbit-3", dur: 16, delay: -9, size: 10, opacity: 0.38, bob: 3.1 },
];

const GhostOrbit = memo(function GhostOrbit({
  logoSrc,
  companionId,
}: {
  logoSrc: string;
  companionId: CompanionCharacterId;
}) {
  const [ghostSrc, setGhostSrc] = useState("/ghost.png");
  const onGhostError = useCallback(() => setGhostSrc(GHOST_FALLBACK_SVG), []);
  const orbitSpec = getCompanionOrbitSpec(companionId);

  return (
    <div className="relative shrink-0 w-9 h-9">
      {/* Orbit layer — overflows this box intentionally (paused automatically in Lite performance mode) */}
      <div
        data-testid="companion-orbit-layer"
        data-orbit-character={companionId}
        className="ghost-orbit-layer absolute pointer-events-none w-20 h-20"
        style={{ top: "50%", left: "50%", transform: "translate(-50%,-50%)" }}
      >
        {ORBIT_SLOTS.map(({ anim, dur, delay, size, opacity, bob }, i) => {
          const motif = orbitSpec.motifs[i];
          const isGhost = orbitSpec.useGhostAsset;
          const renderedSize = isGhost ? size : size + (motif.sizeBoost ?? 0);
          const renderedOpacity = isGhost ? opacity : Math.min(0.92, opacity + 0.28);
          const src = isGhost ? ghostSrc : motif.src;

          return (
            <div
              key={`${companionId}-${i}`}
              className="absolute"
              style={{
                top: "50%",
                left: "50%",
                marginTop: `-${renderedSize / 2}px`,
                marginLeft: `-${renderedSize / 2}px`,
                animation: `${anim} ${dur}s linear infinite`,
                animationDelay: `${delay}s`,
              }}
            >
              <img
                src={src}
                onError={isGhost ? onGhostError : undefined}
                alt=""
                data-orbit-motif={motif.label}
                width={renderedSize}
                height={renderedSize}
                decoding="async"
                style={{
                  opacity: renderedOpacity,
                  filter:
                    !isGhost && motif.glowColor
                      ? `drop-shadow(0 0 3px ${motif.glowColor})`
                      : undefined,
                  animation: `ghost-bob ${bob}s ease-in-out infinite alternate`,
                  animationDelay: `${i * 0.45}s`,
                }}
              />
            </div>
          );
        })}
      </div>
      {/* Actual logo above orbit layer */}
      <img
        src={logoSrc}
        alt="logo"
        data-testid="app-header-logo"
        decoding="async"
        className="relative z-10 w-9 h-9 rounded-lg object-cover border border-white/20 shadow transition-transform duration-300 ease-[var(--spring-bounce)] group-hover:scale-110 group-active:scale-95"
      />
    </div>
  );
});

const LobbyHintPill = memo(function LobbyHintPill({
  location,
  onNavigate,
}: {
  location: string;
  onNavigate: (path: string) => void;
}) {
  const [showLobbyHint, setShowLobbyHint] = useState(false);
  const initialHintDoneRef = useRef(false);

  // Isolated from Layout so toggling this hint never re-renders the active page.
  // Only remind users on sub-pages so the Home screen stays calm and distraction-free.
  useEffect(() => {
    if (location === "/") {
      setShowLobbyHint(false);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const showCycle = () => {
      if (cancelled) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        timer = setTimeout(showCycle, 12_000);
        return;
      }
      setShowLobbyHint(true);
      timer = setTimeout(() => {
        if (cancelled) return;
        setShowLobbyHint(false);
        timer = setTimeout(showCycle, 14_000);
      }, 3_000);
    };

    const initialDelay = !initialHintDoneRef.current ? 2_550 : 240;
    initialHintDoneRef.current = true;
    timer = setTimeout(showCycle, initialDelay);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [location]);

  return (
    <button
      type="button"
      data-testid="lobby-hint-pill"
      onClick={() => onNavigate("/")}
      aria-hidden={!showLobbyHint}
      tabIndex={showLobbyHint ? 0 : -1}
      className={`absolute left-0 top-full mt-2 z-20 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/25 bg-black/75 px-2.5 py-1 text-[0.65rem] font-semibold text-white/95 shadow-[0_6px_16px_rgba(0,0,0,0.62)] backdrop-blur-md transition-[opacity,transform] duration-300 ease-[var(--spring-bounce)] cursor-pointer ${
        showLobbyHint
          ? "opacity-100 translate-y-0 scale-100"
          : "opacity-0 -translate-y-1.5 scale-90 pointer-events-none"
      }`}
    >
      <span
        aria-hidden="true"
        className="absolute -top-1 left-3.5 h-2 w-2 rotate-45 border-l border-t border-white/25 bg-black/80"
      />
      <HomeIcon className="h-3 w-3 shrink-0 text-primary" />
      <span>Tap logo for Lobby</span>
    </button>
  );
});

function CoffeeSupportDialogContent({ onCopy }: { onCopy: () => Promise<void> }) {
  return (
    <DialogContent className="max-w-sm rounded-2xl border-border bg-card p-5 sm:p-6">
      <DialogHeader className="items-center text-center">
        <span className="mb-1 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
          <Coffee className="h-6 w-6" />
        </span>
        <DialogTitle className="break-words">Thank you for your support!</DialogTitle>
        <DialogDescription className="break-words">
          Send a little support through GCash. Open GCash and choose Send Money.
        </DialogDescription>
      </DialogHeader>
      <div className="min-w-0 rounded-xl border border-primary/25 bg-primary/5 px-3 py-3 text-center sm:px-4">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
          GCash number
        </p>
        <p className="mt-1 select-all break-words font-mono text-base font-bold tracking-wide text-primary sm:text-lg">
          +63 951 842 0452
        </p>
      </div>
      <Button type="button" variant="outline" onClick={onCopy} className="w-full max-w-full overflow-hidden">
        <Copy className="h-4 w-4 shrink-0" />
        <span className="min-w-0 truncate">Copy number</span>
      </Button>
    </DialogContent>
  );
}

export const USER_NAV_ITEMS = [
  {
    path: "/",
    label: "Home",
    description: "Download videos, audio & photos",
    icon: HomeIcon,
    testId: "nav-home",
  },
  {
    path: "/downloads",
    label: "Downloads",
    description: "View & delete saved files",
    icon: HardDrive,
    testId: "nav-downloads",
  },
  {
    path: "/taopreferences",
    label: "Taopreferences",
    description: "Themes, presets, subfolders & floating icon",
    icon: Sliders,
    testId: "nav-taopreferences",
  },
  {
    path: "/history",
    label: "History",
    description: "Past downloads & re-download",
    icon: HistoryIcon,
    testId: "nav-history",
  },
  {
    path: "/taotools",
    label: "Taotools",
    description: "Convert, crop, compress & edit audio tags/metadata",
    icon: Wand2,
    testId: "nav-taotools",
  },
  {
    path: "/updates",
    label: "Updates",
    description: "New releases & changelog",
    icon: Sparkles,
    testId: "nav-updates",
  },
  {
    path: "/suggestions",
    label: "Bug Report & Suggestions",
    description: "Report bugs & upvote ideas",
    icon: Lightbulb,
    testId: "nav-suggestions",
  },
  {
    path: "/database",
    label: "Database Connection",
    description: "Switch or recover your database link",
    icon: Database,
    testId: "nav-database",
  },
] as const;

export function Layout({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState(
    () =>
      typeof window !== "undefined"
        ? (window.location.hash.replace("#", "") || "/").split("?")[0]
        : "/",
  );
  const { toast } = useToast();
  const simpleMode = useSimpleMode();
  const isSimple = simpleMode.enabled;
  const seasonalTheme = useSeasonalTheme({ poll: false });

  useEffect(() => {
    const syncHash = () => {
      setLocation((window.location.hash.replace("#", "") || "/").split("?")[0]);
    };
    window.addEventListener("hashchange", syncHash);
    syncHash();
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  const { data: publicSettings } = useGetPublicSettings({
    query: {
      queryKey: getGetPublicSettingsQueryKey(),
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
    },
  });

  const [brandingImages, setBrandingImages] = useState<{ logo: string | null; banner: string | null }>({
    logo: null,
    banner: null,
  });
  useEffect(() => {
    let mounted = true;
    const refreshBranding = () => {
      void loadBrandingImages()
        .then((images) => {
          if (mounted) setBrandingImages({ logo: images.logo, banner: images.banner });
        })
        .catch((error: unknown) => {
          console.error("Could not load saved app branding images.", error);
        });
    };
    refreshBranding();
    const unsubscribe = onBrandingChanged(refreshBranding);
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const [activeCompanionId, setActiveCompanionId] = useState<CompanionCharacterId>(() =>
    loadCompanionCharacter(),
  );
  const [companionBranding, setCompanionBranding] = useState<EffectiveCompanionBranding>(() =>
    resolveEffectiveCompanionBranding(),
  );
  useEffect(() => {
    let mounted = true;
    const syncCompanionBranding = (customAssets?: CustomCompanionBrandingMap) => {
      const nextChar = loadCompanionCharacter();
      setActiveCompanionId(nextChar);
      setCompanionBranding(
        resolveEffectiveCompanionBranding(nextChar, undefined, undefined, customAssets),
      );
    };
    const refreshWithCustom = () => {
      syncCompanionBranding();
      void loadCustomCompanionBrandingAssets().then((customAssets) => {
        if (mounted) syncCompanionBranding(customAssets);
      });
    };
    refreshWithCustom();
    const unsubChar = onCompanionCharacterChanged(refreshWithCustom);
    const unsubBrand = onCompanionBrandingChanged(refreshWithCustom);
    return () => {
      mounted = false;
      unsubChar();
      unsubBrand();
    };
  }, []);

  const rawSiteTitle = publicSettings?.siteTitle;
  const resolvedSiteTitle =
    !rawSiteTitle || rawSiteTitle.toLowerCase() === "hutaotik" ? "Taotik" : rawSiteTitle;
  const brandTitle = isSimple
    ? resolvedSiteTitle
    : getCompanionDisplayTitle(activeCompanionId, resolvedSiteTitle);

  const logoSrc =
    companionBranding.iconSrc || brandingImages.logo || publicSettings?.logoUrl || logoFallback;
  const bannerSrc =
    companionBranding.bannerSrc || brandingImages.banner || publicSettings?.bannerUrl || bannerFallback;

  const webMode = isWebEdition();
  const pcMode = isDesktopPcEdition();
  const canOpenNativePcFolder = canOpenPcDownloadsFolder();

  useEffect(() => {
    const syncIdentity = () => {
      void applyExternalAppIdentity({
        characterId: activeCompanionId,
        iconSrc: isSimple ? null : logoSrc,
        iconId: isSimple ? null : companionBranding.iconId,
        defaultTitle: resolvedSiteTitle,
        applyNativeLauncher: !webMode,
      });
    };
    syncIdentity();
    const unsubExternal = onExternalIdentityChanged(syncIdentity);
    return () => {
      unsubExternal();
    };
  }, [activeCompanionId, logoSrc, companionBranding.iconId, publicSettings?.siteTitle, webMode, isSimple, simpleMode.polarity, simpleMode.accent, resolvedSiteTitle]);

  const profileUrl = normalizeUrl(publicSettings?.tiktokProfileUrl);

  const profileRedirectUrl = profileUrl
    ? apiUrl(`/api/redirect?url=${encodeURIComponent(profileUrl)}`)
    : undefined;

  const handleProfileClick = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    if (!profileRedirectUrl) return;
    const w = window.open(profileRedirectUrl, "_blank", "noopener,noreferrer");
    if (!w) window.location.href = profileRedirectUrl;
  };

  const navigateTo = useCallback((path: string) => {
    window.location.hash = path;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }, []);

  const handleCopyGcashNumber = async () => {
    const numberToCopy = "+639518420452";
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(numberToCopy);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = numberToCopy;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        textarea.style.pointerEvents = "none";
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand("copy");
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      toast({
        title: "GCash number copied",
        description: "Open GCash and send your support to +63 951 842 0452.",
      });
    } else {
      toast({
        title: "Could not copy the number",
        description: "Please copy +63 951 842 0452 manually.",
        variant: "destructive",
      });
    }
  };

  const { target: webAppTarget, openAppDownload } = useResolvedWebAppDownload();
  const navItems: ReadonlyArray<(typeof USER_NAV_ITEMS)[number]> = webMode
    ? USER_NAV_ITEMS.filter(
        (item) =>
          item.path !== "/taotools" &&
          item.path !== "/updates" &&
          item.path !== "/database",
      )
    : USER_NAV_ITEMS;

  const settingsNavItem = {
    path: "/settings",
    label: "Settings",
    description: webMode
      ? "Display size, fonts, theme & branding"
      : "Display size, fonts, theme & cache",
    icon: SettingsIcon,
    testId: "nav-settings",
  } as const;

  const activeSubItem =
    location === "/settings"
      ? settingsNavItem
      : location === "/taomotion"
        ? navItems.find((item) => item.path === "/taotools")
        : navItems.find((item) => item.path !== "/" && item.path === location);
  const ActiveTriggerIcon = activeSubItem ? activeSubItem.icon : Menu;

  const desktopSectionTitle =
    location === "/"
      ? "Media Downloader"
      : location === "/taomotion"
        ? "TaoMotion Studio"
        : location === "/taotools"
          ? "Taotools Studio"
          : activeSubItem?.label || brandTitle;
  const desktopSectionSubtitle =
    location === "/"
      ? "Paste any supported link for fast HD video, photo & audio downloads"
      : location === "/taomotion"
        ? "Velocity graph, song sync & beat marks"
        : activeSubItem?.description || "Download videos, audio & photos";

  return (
    <div
      className={`app-shell relative min-h-[100dvh] flex flex-col bg-background text-foreground ${
        pcMode ? "lg:flex-row" : ""
      }`}
    >
      {!isSimple && (
        <div aria-hidden="true" className="liquid-glass-backdrop pointer-events-none">
          <img
            src={bannerSrc}
            alt=""
            loading="lazy"
            decoding="async"
            className="liquid-glass-wallpaper"
          />
          <span className="liquid-glass-orb liquid-glass-orb--primary" />
          <span className="liquid-glass-orb liquid-glass-orb--cool" />
          <span className="liquid-glass-orb liquid-glass-orb--warm" />
        </div>
      )}

      {/* ── Desktop Studio Left Sidebar (Taotik PC only) ── */}
      {pcMode && (
      <aside
        data-testid="desktop-sidebar"
        className={`hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:sticky lg:top-0 lg:h-[100dvh] border-r border-border z-20 ${
          isSimple ? "bg-background" : "bg-card/85 backdrop-blur-xl"
        }`}
      >
        {/* Brand Lockup */}
        <div className="px-4 pt-5 pb-4 border-b border-border/60">
          <button
            type="button"
            onClick={() => navigateTo("/")}
            className="w-full flex items-center gap-3 group bg-transparent border-none cursor-pointer text-left"
          >
            {isSimple ? (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-foreground">
                <Download className="h-4 w-4" />
              </span>
            ) : (
              <GhostOrbit logoSrc={logoSrc} companionId={activeCompanionId} />
            )}
            <div className="min-w-0 flex-1">
              <span className="block text-foreground font-bold text-base font-syne tracking-tight leading-tight truncate transition-colors duration-200 group-hover:text-primary">
                {brandTitle}
              </span>
              <span className="block text-[11px] font-medium text-muted-foreground leading-tight mt-0.5 truncate">
                {webMode ? "Web Edition" : pcMode ? "PC Edition" : "Desktop Studio"}
              </span>
            </div>
          </button>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Desktop navigation" className="flex-1 overflow-y-auto px-3 py-3.5 space-y-1">
          <p className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/75">
            Workspace
          </p>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = location === item.path;
            return (
              <button
                key={item.path}
                type="button"
                data-testid={`desktop-${item.testId}`}
                aria-current={isActive ? "page" : undefined}
                onMouseEnter={() => prefetchRouteChunk(item.path)}
                onFocus={() => prefetchRouteChunk(item.path)}
                onClick={() => navigateTo(item.path)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all duration-150 cursor-pointer border text-left ${
                  isActive
                    ? "bg-primary/14 text-foreground border-primary/35 shadow-sm"
                    : "border-transparent text-muted-foreground hover:bg-secondary/65 hover:text-foreground"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? "text-primary" : "text-muted-foreground"
                  }`}
                />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.path === "/suggestions" && <SuggestionsUnreadBadge />}
              </button>
            );
          })}

          <div className="my-2.5 border-t border-border/60" />

          <button
            type="button"
            data-testid={`desktop-${settingsNavItem.testId}`}
            aria-current={location === settingsNavItem.path ? "page" : undefined}
            onMouseEnter={() => prefetchRouteChunk(settingsNavItem.path)}
            onFocus={() => prefetchRouteChunk(settingsNavItem.path)}
            onClick={() => navigateTo(settingsNavItem.path)}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all duration-150 cursor-pointer border text-left ${
              location === settingsNavItem.path
                ? "bg-primary/14 text-foreground border-primary/35 shadow-sm"
                : "border-transparent text-muted-foreground hover:bg-secondary/65 hover:text-foreground"
            }`}
          >
            <SettingsIcon
              className={`h-4 w-4 shrink-0 ${
                location === settingsNavItem.path ? "text-primary" : "text-muted-foreground"
              }`}
            />
            <span className="min-w-0 flex-1 truncate">{settingsNavItem.label}</span>
          </button>

          {webMode && (
            <button
              type="button"
              data-testid="desktop-nav-download-full-app"
              onClick={() => openAppDownload()}
              className="mt-2 w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold bg-primary/12 text-primary border border-primary/30 hover:bg-primary/20 transition-colors cursor-pointer text-left"
            >
              <Smartphone className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">Full App (No Ads)</span>
              <Download className="h-3.5 w-3.5 shrink-0" />
            </button>
          )}
        </nav>

        {/* Sidebar Footer Actions */}
        <div className="px-3 py-3 border-t border-border/60 space-y-1.5">
          {!webMode && canOpenNativePcFolder && (
            <button
              type="button"
              data-testid="desktop-open-downloads-folder"
              onClick={() => openPcDownloadsFolder()}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-foreground bg-secondary/65 hover:bg-secondary border border-border/75 hover:border-primary/40 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FolderOpen className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate">Open Downloads Folder</span>
            </button>
          )}

          <Dialog>
            <DialogTrigger asChild>
              <button
                type="button"
                data-testid="desktop-coffee-btn"
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-muted-foreground hover:bg-secondary/60 hover:text-foreground transition-colors cursor-pointer whitespace-nowrap"
              >
                <Coffee className="h-4 w-4 shrink-0 text-primary" />
                <span className="truncate">Buy me a coffee</span>
              </button>
            </DialogTrigger>
            <CoffeeSupportDialogContent onCopy={handleCopyGcashNumber} />
          </Dialog>

          <p className="px-3 pt-1 text-[11px] text-muted-foreground/75 truncate">
            {publicSettings?.footerText || "Powered by Makisensei"}
          </p>
        </div>
      </aside>
      )}

      {/* ── Main Right Column (PC Desktop) / Full Column (Taotik Android & Web) ── */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* ── Hero / Banner (always shown on Android & Web; hidden on lg+ in PC mode) ── */}
        {isSimple ? (
          <header
            data-testid="app-top-header"
            className={`${pcMode ? "lg:hidden " : ""}sticky top-0 z-30 border-b border-border bg-background/95 px-4 pb-3 transition-[padding] duration-200`}
            style={{ paddingTop: "max(12px, var(--top-bar-offset, 12px))" }}
          >
            <div className="mx-auto flex w-full max-w-[700px] items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => navigateTo("/")}
                className="flex min-w-0 items-center gap-2.5 bg-transparent border-none p-0 text-left cursor-pointer"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-foreground">
                  <Download className="h-4 w-4" />
                </span>
                <span
                  data-testid="app-brand-title"
                  className="text-base font-bold tracking-tight text-foreground truncate"
                >
                  {brandTitle}
                </span>
              </button>

              <nav className="flex items-center justify-end gap-2 shrink-0">
                <ReplyNotificationsMenu onNavigate={navigateTo} />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      data-testid="nav-menu-trigger"
                      aria-label="Open navigation menu"
                      className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        activeSubItem
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground hover:bg-secondary"
                      }`}
                    >
                      <ActiveTriggerIcon className="h-4 w-4 shrink-0" />
                      <span>{activeSubItem ? activeSubItem.label : "Menu"}</span>
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-75" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    sideOffset={8}
                    className="w-60 rounded-xl border border-border bg-popover p-1.5"
                  >
                    <DropdownMenuLabel className="px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground">
                      Navigation
                    </DropdownMenuLabel>
                    {navItems.map((item) => {
                      const Icon = item.icon;
                      const isActive = location === item.path;
                      return (
                        <DropdownMenuItem
                          key={item.path}
                          data-testid={item.testId}
                          onMouseEnter={() => prefetchRouteChunk(item.path)}
                          onFocus={() => prefetchRouteChunk(item.path)}
                          onTouchStart={() => prefetchRouteChunk(item.path)}
                          onSelect={() => navigateTo(item.path)}
                          className={`cursor-pointer rounded-lg px-2.5 py-2 gap-2.5 transition-colors ${
                            isActive ? "bg-secondary text-foreground font-semibold" : "focus:bg-secondary"
                          }`}
                        >
                          <Icon className={`h-4 w-4 shrink-0 ${isActive ? "text-primary" : "text-muted-foreground"}`} />
                          <span className="min-w-0 flex-1 text-xs font-medium text-foreground truncate">
                            {item.label}
                          </span>
                          {item.path === "/suggestions" && <SuggestionsUnreadBadge />}
                          {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                        </DropdownMenuItem>
                      );
                    })}
                    <DropdownMenuSeparator className="my-1.5 bg-border" />
                    <DropdownMenuItem
                      data-testid={settingsNavItem.testId}
                      onMouseEnter={() => prefetchRouteChunk(settingsNavItem.path)}
                      onFocus={() => prefetchRouteChunk(settingsNavItem.path)}
                      onTouchStart={() => prefetchRouteChunk(settingsNavItem.path)}
                      onSelect={() => navigateTo(settingsNavItem.path)}
                      className={`cursor-pointer rounded-lg px-2.5 py-2 gap-2.5 transition-colors ${
                        location === settingsNavItem.path ? "bg-secondary text-foreground font-semibold" : "focus:bg-secondary"
                      }`}
                    >
                      <SettingsIcon className={`h-4 w-4 shrink-0 ${location === settingsNavItem.path ? "text-primary" : "text-muted-foreground"}`} />
                      <span className="min-w-0 flex-1 text-xs font-medium text-foreground truncate">
                        {settingsNavItem.label}
                      </span>
                      {location === settingsNavItem.path && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                    </DropdownMenuItem>
                    {webMode && (
                      <>
                        <DropdownMenuSeparator className="my-1.5 bg-border" />
                        <DropdownMenuItem
                          data-testid="nav-download-full-app"
                          onSelect={() => openAppDownload()}
                          className="cursor-pointer rounded-lg px-2.5 py-2 gap-2.5 focus:bg-secondary"
                        >
                          <Smartphone className="h-4 w-4 shrink-0 text-primary" />
                          <span className="min-w-0 flex-1 text-xs font-semibold text-foreground truncate">
                            Full App (No Ads)
                          </span>
                          <Download className="h-3.5 w-3.5 shrink-0 text-primary" />
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </nav>
            </div>
          </header>
        ) : (
        <div
          className={`${pcMode ? "lg:hidden " : ""}relative w-full min-h-[12rem] sm:min-h-[14rem]`}
          style={{ overflow: "visible" }}
        >
          <div className="hero-banner-frame absolute inset-0 overflow-hidden">
            <img
              src={bannerSrc}
              alt="banner"
              data-testid="app-hero-banner"
              loading="eager"
              fetchPriority="high"
              decoding="async"
              className="w-full h-full object-cover object-center"
            />
            <div aria-hidden="true" className="hero-banner-depth absolute inset-0" />
            <div aria-hidden="true" className="hero-banner-scrim absolute inset-0" />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/15 to-transparent"
            />
            <div
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-24"
              style={{
                background:
                  "linear-gradient(to top, hsl(var(--background)) 0%, hsl(var(--background) / 0.8) 42%, transparent 100%)",
              }}
            />
            <FestiveTrim active={seasonalTheme.festiveActive} />
          </div>

          <header
            data-testid="app-top-header"
            className="relative z-10 px-4 pb-2 transition-[padding] duration-200"
            style={{ paddingTop: "max(14px, var(--top-bar-offset, 14px))" }}
          >
            <div className="flex w-full items-center justify-between gap-2.5">
              <div className="relative min-w-0">
                <button
                  type="button"
                  onClick={() => navigateTo("/")}
                  className="flex min-w-0 items-center gap-2.5 sm:gap-3 group bg-transparent border-none p-0 text-left cursor-pointer"
                >
                  <GhostOrbit logoSrc={logoSrc} companionId={activeCompanionId} />
                  <span
                    data-testid="app-brand-title"
                    className="hero-text-shadow text-white font-bold text-base sm:text-lg tracking-tight leading-none truncate transition-colors duration-200 group-hover:text-primary"
                  >
                    {brandTitle}
                  </span>
                </button>
                <LobbyHintPill location={location} onNavigate={navigateTo} />
              </div>

              <nav className="flex items-center justify-end gap-2 shrink-0">
                <ReplyNotificationsMenu overBanner onNavigate={navigateTo} />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      data-testid="nav-menu-trigger"
                      aria-label="Open navigation menu"
                      className={`group inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 backdrop-blur-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
                        activeSubItem
                          ? "border-primary/55 bg-black/60 text-white hover:bg-black/75"
                          : "border-white/25 bg-black/50 text-white/95 hover:border-primary/50 hover:bg-black/65"
                      }`}
                    >
                      <ActiveTriggerIcon className="h-4 w-4 shrink-0 text-primary" />
                      <span>{activeSubItem ? activeSubItem.label : "Menu"}</span>
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-white/80 transition-transform duration-150 group-data-[state=open]:rotate-180" />
                    </button>
                  </DropdownMenuTrigger>

                  <DropdownMenuContent
                    align="end"
                    sideOffset={8}
                    className="w-60 rounded-xl border border-border/80 bg-popover p-1.5 shadow-lg"
                  >
                    <DropdownMenuLabel className="px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground">
                      Navigation
                    </DropdownMenuLabel>

                    {navItems.map((item) => {
                      const Icon = item.icon;
                      const isActive = location === item.path;
                      return (
                        <DropdownMenuItem
                          key={item.path}
                          data-testid={item.testId}
                          onMouseEnter={() => prefetchRouteChunk(item.path)}
                          onFocus={() => prefetchRouteChunk(item.path)}
                          onTouchStart={() => prefetchRouteChunk(item.path)}
                          onSelect={() => navigateTo(item.path)}
                          className={`cursor-pointer rounded-lg px-2.5 py-2 gap-2.5 transition-colors ${
                            isActive
                              ? "bg-primary/12 text-foreground focus:bg-primary/16"
                              : "focus:bg-secondary/80"
                          }`}
                        >
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive ? "text-primary" : "text-muted-foreground"
                            }`}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-semibold leading-tight text-foreground">
                              {item.label}
                            </span>
                            <span className="mt-0.5 block truncate text-[11px] leading-tight text-muted-foreground">
                              {item.description}
                            </span>
                          </span>
                          {item.path === "/suggestions" && <SuggestionsUnreadBadge />}
                          {isActive && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                          )}
                        </DropdownMenuItem>
                      );
                    })}

                    <DropdownMenuSeparator className="my-1.5 bg-border/60" />

                    <DropdownMenuItem
                      data-testid={settingsNavItem.testId}
                      onMouseEnter={() => prefetchRouteChunk(settingsNavItem.path)}
                      onFocus={() => prefetchRouteChunk(settingsNavItem.path)}
                      onTouchStart={() => prefetchRouteChunk(settingsNavItem.path)}
                      onSelect={() => navigateTo(settingsNavItem.path)}
                      className={`cursor-pointer rounded-lg px-2.5 py-2 gap-2.5 transition-colors ${
                        location === settingsNavItem.path
                          ? "bg-primary/12 text-foreground focus:bg-primary/16"
                          : "focus:bg-secondary/80"
                      }`}
                    >
                      <SettingsIcon
                        className={`h-4 w-4 shrink-0 ${
                          location === settingsNavItem.path
                            ? "text-primary"
                            : "text-muted-foreground"
                        }`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold leading-tight text-foreground">
                          {settingsNavItem.label}
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] leading-tight text-muted-foreground">
                          {settingsNavItem.description}
                        </span>
                      </span>
                      {location === settingsNavItem.path && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                      )}
                    </DropdownMenuItem>

                    {seasonalTheme.festiveActive && (
                      <>
                        <DropdownMenuSeparator className="my-1.5 bg-border/60" />
                        <DropdownMenuItem
                          data-testid="nav-falling-snow-toggle"
                          onSelect={(event) => {
                            event.preventDefault();
                            saveSnowHiddenByUser(!seasonalTheme.snowHiddenByUser);
                          }}
                          className="cursor-pointer rounded-lg px-2.5 py-2 gap-2.5 min-h-[40px] focus:bg-secondary/80"
                        >
                          <Snowflake
                            className={`h-4 w-4 shrink-0 ${
                              seasonalTheme.snowActive
                                ? "text-sky-400"
                                : "text-muted-foreground"
                            }`}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-semibold leading-tight text-foreground">
                              Falling Snow
                            </span>
                          </span>
                          <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
                            {seasonalTheme.snowActive ? "On" : "Off"}
                          </span>
                        </DropdownMenuItem>
                      </>
                    )}

                    {webMode && (
                      <>
                        <DropdownMenuSeparator className="my-1.5 bg-border/60" />
                        <DropdownMenuItem
                          data-testid="nav-download-full-app"
                          onSelect={() => openAppDownload()}
                          className="cursor-pointer rounded-lg px-2.5 py-2 gap-2.5 focus:bg-primary/14"
                        >
                          <Smartphone className="h-4 w-4 shrink-0 text-primary" />
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-semibold leading-tight text-foreground">
                              Full App (No Ads)
                            </span>
                            <span className="mt-0.5 block truncate text-[11px] leading-tight text-muted-foreground">
                              {webAppTarget.versionName
                                ? `APK v${webAppTarget.versionName}`
                                : "Unlock TaoTools & ad-free downloads"}
                            </span>
                          </span>
                          <Download className="h-3.5 w-3.5 shrink-0 text-primary" />
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </nav>
            </div>
          </header>

          <CompanionMascot pose="peek" variant="hero" slot="hero" />
        </div>
        )}

      {/* ── Desktop Framed Companion Header (Taotik PC only, lg+) ─────── */}
      {pcMode && (
      isSimple ? (
        <div
          data-testid="desktop-framed-header"
          className="hidden lg:flex w-full max-w-6xl mx-auto px-6 pt-5 pb-3 items-center justify-between gap-4 border-b border-border"
        >
          <div className="min-w-0">
            <p className="text-xl font-bold tracking-tight text-foreground truncate">
              {desktopSectionTitle}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground truncate">
              {desktopSectionSubtitle}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <ReplyNotificationsMenu onNavigate={navigateTo} />
          </div>
        </div>
      ) : (
      <div
        data-testid="desktop-framed-header"
        className="hidden lg:block w-full max-w-6xl mx-auto px-6 pt-5 pb-1"
      >
        <div className="relative h-36 rounded-2xl border border-border/75 shadow-sm overflow-visible">
          <div className="absolute inset-0 overflow-hidden rounded-2xl">
            <img
              src={bannerSrc}
              alt=""
              loading="eager"
              decoding="async"
              className="w-full h-full object-cover object-center"
            />
            <div aria-hidden="true" className="hero-banner-depth absolute inset-0" />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/45 to-black/25"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/25"
            />
            <FestiveTrim active={seasonalTheme.festiveActive} />
          </div>

          <div className="relative z-10 h-full flex flex-col justify-between p-5">
            {/* Top-right utility actions */}
            <div className="flex items-center justify-end gap-2">
              {profileUrl && publicSettings?.tiktokAvatarUrl && (
                <a
                  href={profileRedirectUrl}
                  onClick={handleProfileClick}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-black/55 px-2.5 py-1.5 text-xs font-semibold text-white/95 backdrop-blur-md hover:border-primary/60 hover:bg-black/70 transition-colors whitespace-nowrap shrink-0"
                >
                  <img
                    src={publicSettings.tiktokAvatarUrl}
                    alt="admin"
                    loading="lazy"
                    decoding="async"
                    className="w-5 h-5 rounded-full border border-primary/50 object-cover shrink-0"
                  />
                  <span>{publicSettings?.adminName || "Follow Us"}</span>
                  <ExternalLink className="w-3 h-3 text-white/75 shrink-0" />
                </a>
              )}
              <ReplyNotificationsMenu onNavigate={navigateTo} />
              {!webMode && <OptCloudMenu />}
            </div>

            {/* Bottom-left active view heading */}
            <div className="max-w-[74%] pr-16">
              <p className="font-syne text-2xl font-bold tracking-tight text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)] leading-tight truncate">
                {desktopSectionTitle}
              </p>
              <p className="mt-1 text-xs font-medium text-white/85 drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)] truncate">
                {desktopSectionSubtitle}
              </p>
            </div>
          </div>

          <CompanionMascot
            pose="peek"
            variant="hero"
            slot="hero-desktop"
            className="max-w-none pr-4"
          />
        </div>
      </div>
      )
      )}

      {/* ── Scheduled Maintenance / Event Countdown Banner (auto-expires) ── */}
      <ScheduledEventBanner />

      {/* ── Main Content ──────────────────────────────── */}
      <main
        className={
          pcMode
            ? "flex-1 w-full max-w-[640px] lg:max-w-6xl mx-auto px-4 lg:px-6 pt-3 pb-14 lg:pb-12 space-y-4"
            : "flex-1 w-full max-w-[640px] mx-auto px-4 pt-3 pb-14 space-y-4"
        }
      >
        {!webMode && !isSimple && (
          <div className={`${pcMode ? "lg:hidden " : ""}flex justify-end`}>
            <OptCloudMenu />
          </div>
        )}
        <WebAppDownloadBanner currentPath={location} />
        {!webMode && <DatabaseInactiveBanner currentPath={location} onNavigate={navigateTo} />}
        {children}
      </main>

      {/* ── First-Time Welcome Onboarding ──────── */}
      <FirstTimeOnboarding />
      <FirstLaunchPermissionsPrompt />

      {/* ── Footer ────────────────────────────────────── */}
      <footer className={`${pcMode ? "lg:hidden " : ""}relative py-6 border-t border-border/70 ${isSimple ? "" : "space-y-3"}`}>
        {!isSimple && <CompanionFooterPair />}
        <div className="mx-auto flex max-w-[640px] flex-col items-center justify-center gap-2 px-4 text-center">
          <Dialog>
            <DialogTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                <Coffee className="h-3.5 w-3.5 text-primary" />
                <span>Buy me a coffee :)</span>
              </button>
            </DialogTrigger>
            <CoffeeSupportDialogContent onCopy={handleCopyGcashNumber} />
          </Dialog>
          {!isSimple && profileUrl && publicSettings?.tiktokAvatarUrl && (
            <a
              href={profileRedirectUrl}
              onClick={handleProfileClick}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="link-admin-profile"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <img
                src={publicSettings.tiktokAvatarUrl}
                alt="admin"
                loading="lazy"
                decoding="async"
                className="h-4 w-4 rounded-full object-cover"
              />
              <span>{publicSettings?.adminName || "TikTok"}</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
          )}
          <p className="text-xs text-muted-foreground/80">
            {publicSettings?.footerText || "Powered by Makisensei"}
          </p>
        </div>
      </footer>

      {/* ── Floating Buy me a coffee button (old UI) ──── */}
      {!isSimple && (
        <div className={`${pcMode ? "lg:hidden " : ""}fixed bottom-4 left-4 z-40`}>
          <Dialog>
            <DialogTrigger asChild>
              <button
                type="button"
                className="coffee-fab inline-flex items-center gap-2 rounded-full border border-border/80 bg-card/90 px-3.5 py-2 text-xs font-semibold text-foreground shadow-lg backdrop-blur-md transition-colors hover:border-primary/45 hover:bg-card cursor-pointer"
              >
                <Coffee className="fab-icon-motion h-3.5 w-3.5 text-primary" />
                <span>Buy me a coffee</span>
              </button>
            </DialogTrigger>
            <CoffeeSupportDialogContent onCopy={handleCopyGcashNumber} />
          </Dialog>
        </div>
      )}
      </div>
    </div>
  );
}
