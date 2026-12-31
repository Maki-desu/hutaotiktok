import { useState, useEffect, useCallback, useRef } from "react";
import { Loader2 } from "lucide-react";
import { SiDiscord } from "react-icons/si";
import logoFallback from "@assets/b52ef5e5af44af36517e4b1568bff58a_1780063742037.jpg";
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
} from "@/lib/companion-branding";
import { ChristmasSnowCanvas, FestiveTrim } from "@/components/christmas-snow-overlay";
import { useSeasonalTheme } from "@/lib/seasonal-theme";

const APP_VERSION = import.meta.env.VITE_APP_VERSION_NAME ?? "1.3.7";
const DISCORD_INVITE_URL = "https://discord.gg/wu6ndP3Qgf";
const SPLASH_SEEN_KEY = "hutaotik_splash_seen";

function hasSeenSplashInSession(): boolean {
  try {
    return typeof sessionStorage !== "undefined" && sessionStorage.getItem(SPLASH_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markSplashSeenInSession(): void {
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(SPLASH_SEEN_KEY, "1");
    }
  } catch {
    /* ignore restricted storage */
  }
}

export function SplashIntro({ onFinish }: { onFinish?: () => void }) {
  const [isVisible, setIsVisible] = useState(() => !hasSeenSplashInSession());
  const [isFading, setIsFading] = useState(false);
  const [customLogo, setCustomLogo] = useState<string | null>(null);
  const [activeCompanionId, setActiveCompanionId] = useState<CompanionCharacterId>(() =>
    loadCompanionCharacter(),
  );
  const [companionIcon, setCompanionIcon] = useState<string | null>(
    () => resolveEffectiveCompanionBranding().iconSrc,
  );
  const finishedRef = useRef(false);
  const seasonalTheme = useSeasonalTheme({ poll: false });

  const completeSplash = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    markSplashSeenInSession();
    setIsVisible(false);
    if (onFinish) onFinish();
  }, [onFinish]);

  const dismissNow = useCallback(() => {
    if (isFading || finishedRef.current) return;
    markSplashSeenInSession();
    setIsFading(true);
    window.setTimeout(completeSplash, 260);
  }, [completeSplash, isFading]);

  useEffect(() => {
    if (!isVisible) return;
    let mounted = true;
    const refreshLogo = () => {
      void loadBrandingImages()
        .then(({ logo }) => {
          if (mounted) setCustomLogo(logo);
        })
        .catch((error: unknown) => {
          console.error("Could not load the saved app logo.", error);
        });
    };
    const refreshCompanion = () => {
      if (!mounted) return;
      const nextChar = loadCompanionCharacter();
      setActiveCompanionId(nextChar);
      setCompanionIcon(resolveEffectiveCompanionBranding(nextChar).iconSrc);
      void loadCustomCompanionBrandingAssets().then((customAssets) => {
        if (!mounted) return;
        const latestChar = loadCompanionCharacter();
        setActiveCompanionId(latestChar);
        setCompanionIcon(
          resolveEffectiveCompanionBranding(latestChar, undefined, undefined, customAssets).iconSrc,
        );
      });
    };
    refreshLogo();
    refreshCompanion();
    const unsubscribe = onBrandingChanged(refreshLogo);
    const unsubChar = onCompanionCharacterChanged(refreshCompanion);
    const unsubBrand = onCompanionBrandingChanged(refreshCompanion);
    return () => {
      mounted = false;
      unsubscribe();
      unsubChar();
      unsubBrand();
    };
  }, [isVisible]);

  useEffect(() => {
    if (!isVisible) {
      if (!finishedRef.current) {
        finishedRef.current = true;
        if (onFinish) onFinish();
      }
      return;
    }

    markSplashSeenInSession();
    let finishTimer: ReturnType<typeof setTimeout> | null = null;
    const timer = setTimeout(() => {
      setIsFading(true);
      finishTimer = setTimeout(completeSplash, 300);
    }, 850);

    return () => {
      clearTimeout(timer);
      if (finishTimer) clearTimeout(finishTimer);
    };
  }, [isVisible, completeSplash, onFinish]);

  if (!isVisible) return null;

  return (
    <div
      onClick={(e) => {
        if ((e.target as HTMLElement)?.closest("a")) return;
        dismissNow();
      }}
      className={`fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-background text-foreground transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] select-none ${
        isFading ? "opacity-0 scale-105 pointer-events-none" : "opacity-100 scale-100"
      }`}
    >
      <FestiveTrim active={seasonalTheme.festiveActive} />
      <ChristmasSnowCanvas
        active={seasonalTheme.snowActive}
        intensity={seasonalTheme.snowIntensity}
        scoped
        className="z-0"
      />
      <div className="relative z-10 flex flex-col items-center space-y-4">

        {/* Animated Icon Container with Bouncy Drop & Glowing Outline */}
        <div className="relative group animate-splash-logo">
          {/* Pulsing Glowing Aura */}
          <div className="absolute -inset-2 rounded-3xl bg-gradient-to-r from-primary via-orange-600 to-red-700 opacity-60 blur-md animate-pulse" />

          {/* Main Icon Frame with Flashing Red-Brown Border */}
          <div className="relative w-24 h-24 rounded-2xl overflow-hidden border-2 border-primary/90 shadow-[0_0_25px_rgba(249,115,22,0.45)] bg-black/80 flex items-center justify-center ring-2 ring-red-900/60">
            <img
              src={companionIcon || customLogo || logoFallback}
              alt={`${getCompanionDisplayTitle(activeCompanionId)} Logo`}
              decoding="async"
              className="w-full h-full object-cover scale-105"
            />
          </div>
        </div>

        {/* Brand / Companion Text */}
        <div className="text-center pt-2 animate-bounce-pop" style={{ animationDelay: "180ms" }}>
          <h1
            data-testid="splash-brand-title"
            className="text-3xl font-extrabold font-syne tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]"
          >
            {activeCompanionId === "off" ? (
              <>
                Hutao<span className="text-primary">Tik</span>
              </>
            ) : (
              <span className="text-primary">
                {getCompanionDisplayTitle(activeCompanionId)}
              </span>
            )}
          </h1>
          <p className="text-[11px] font-medium tracking-widest text-white/50 uppercase mt-0.5">
            Video & Audio Downloader
          </p>
          <div
            className="mt-2 inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-primary/20 border border-primary/40 text-[10px] font-bold text-primary font-mono shadow-md shadow-primary/10 animate-bounce-pop"
            style={{ animationDelay: "300ms" }}
          >
            <span>Version {APP_VERSION}</span>
          </div>
        </div>

        {/* Loading Circle below text */}
        <div className="pt-2 flex flex-col items-center space-y-2 animate-bounce-pop" style={{ animationDelay: "380ms" }}>
          <Loader2 className="w-7 h-7 text-primary animate-spin drop-shadow-[0_0_8px_rgba(249,115,22,0.6)]" />
        </div>

        <a
          href={DISCORD_INVITE_URL}
          target="_blank"
          rel="noopener noreferrer"
          style={{ animationDelay: "460ms" }}
          className="animate-bounce-pop interactive-element mt-2 inline-flex items-center gap-2 rounded-xl border border-indigo-400/40 bg-indigo-500/15 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-indigo-950/30 transition-colors hover:bg-indigo-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
        >
          <SiDiscord className="h-4 w-4" />
          Join our Discord for Hutao updates
        </a>
      </div>
    </div>
  );
}
