import React, { Component, lazy, ReactNode, Suspense, useState, useEffect, useRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { loadScreenTransition, onScreenTransitionChanged } from "@/lib/screen-transitions";
import {
  loadBounceAnimationEnabled,
  onBounceAnimationChanged,
} from "@/lib/bounce-animation";
import { Layout } from "@/components/layout";
import { NotificationGate } from "@/components/notification-gate";
import { SplashIntro } from "@/components/splash-intro";
import Home from "@/pages/home";
import { setExtraHeaders } from "@workspace/api-client-react";
import { AppUpdateChecker } from "@/components/app-update-checker";
import { DownloadAdGateProvider } from "@/components/download-ad-gate";
import { HutaoMediaPickerProvider } from "@/components/hutaotik-media-picker";
import { WebTaoToolsExclusiveScreen } from "@/components/web-app-download-banner";
import { isWebEdition } from "@/lib/web-edition";
import {
  syncShareFastLanePrefsToAndroid,
  syncShareFastLaneThemeToAndroid,
} from "@/lib/share-fast-lane";
import {
  syncFloatingWindowPrefsToNative,
  syncFloatingWindowThemeToNative,
} from "@/lib/floating-window";
import { FloatingWindowPreviewHost } from "@/components/floating-window-preview";
import { onCompanionCharacterChanged } from "@/lib/companion-character";
import { onCompanionBrandingChanged } from "@/lib/companion-branding";
import { ChristmasSnowCanvas } from "@/components/christmas-snow-overlay";
import { onSeasonalThemeChanged, useSeasonalTheme } from "@/lib/seasonal-theme";
import { getStoredFolderName, setStoredFolderName } from "@/lib/download-folder";
import { UsernameGate } from "@/components/username-gate";
import {
  loadUserProfile,
  onUserProfileChanged,
  syncUserProfileToServer,
  type TaotikUserProfile,
} from "@/lib/user-profile";
import { onSimpleModeChanged, useSimpleMode } from "@/lib/simple-mode";

const Downloads = lazy(() => import("@/pages/downloads"));
const Taopreferences = lazy(() => import("@/pages/taopreferences"));
const History = lazy(() => import("@/pages/history"));
const Updates = lazy(() => import("@/pages/updates"));
const Suggestions = lazy(() => import("@/pages/suggestions"));
const Settings = lazy(() => import("@/pages/settings"));
const DatabaseConnection = lazy(() => import("@/pages/database-connection"));
const TaotoolsPage = lazy(() => import("@/pages/taotools"));
const TaoMotionPage = lazy(() => import("@/pages/taomotion"));
const Admin = lazy(() => import("@/pages/admin"));
const Showcase = lazy(() => import("@/pages/showcase"));
const Analyze = lazy(() => import("@/pages/analyze"));
const Notifications = lazy(() => import("@/pages/notifications"));
const NotFound = lazy(() => import("@/pages/not-found"));
const AdminPublisher = lazy(() => import("@/pages/admin-publisher"));
const PublishPreview = lazy(() => import("@/pages/publish-preview"));

function RouteFallback() {
  return (
    <div className="flex min-h-[30vh] items-center justify-center py-12" aria-busy="true">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
    </div>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

// Initialize admin token from localStorage so protected API calls work on page reload
try {
  const storedToken = localStorage.getItem("admin_token");
  if (storedToken) {
    setExtraHeaders({ "x-admin-token": storedToken });
  }
} catch {
  /* ignore restricted storage */
}

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; error: string | null }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-destructive/20 flex items-center justify-center text-destructive">
            ⚠️
          </div>
          <h1 className="text-xl font-bold">Taotik App Error</h1>
          <p className="text-xs text-muted-foreground max-w-sm">{this.state.error || "An unexpected error occurred."}</p>
          <button
            type="button"
            onClick={() => {
              window.location.hash = "#/";
              window.location.reload();
            }}
            className="px-4 py-2 bg-primary text-primary-foreground text-xs font-bold rounded-xl"
          >
            Reload App
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export const PERSISTENT_USER_ROUTES = ["/", "/taotools", "/updates"] as const;
type PersistentUserRoute = (typeof PERSISTENT_USER_ROUTES)[number];

function isPersistentUserRoute(route: string): route is PersistentUserRoute {
  return (PERSISTENT_USER_ROUTES as readonly string[]).includes(route);
}

function normalizeCleanRoute(rawHash: string): string {
  const cleaned = (rawHash.replace("#", "") || "/").split("?")[0];
  return cleaned === "" ? "/" : cleaned;
}

export function Router() {
  const [route, setRoute] = useState(() => window.location.hash.replace("#", "") || "/");
  const [visitedPersistent, setVisitedPersistent] = useState<Set<PersistentUserRoute>>(() => {
    const initial = normalizeCleanRoute(window.location.hash);
    return isPersistentUserRoute(initial) ? new Set([initial]) : new Set();
  });
  const [bounceEnabled, setBounceEnabled] = useState(() => loadBounceAnimationEnabled());
  const [savedTransition, setSavedTransition] = useState(() => loadScreenTransition());
  const transitionWrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.replace("#", "") || "/";
      const nextClean = normalizeCleanRoute(hash);
      setRoute(hash);
      if (isPersistentUserRoute(nextClean)) {
        setVisitedPersistent((prev) => {
          if (prev.has(nextClean)) return prev;
          const next = new Set(prev);
          next.add(nextClean);
          return next;
        });
        if (nextClean === "/updates") {
          window.dispatchEvent(new Event("hutaotik:updates-route-active"));
        }
      }
    };

    window.addEventListener("hashchange", handleHashChange);
    handleHashChange();
    const unsubscribeBounce = onBounceAnimationChanged(setBounceEnabled);
    const unsubscribeTransition = onScreenTransitionChanged((next) => {
      setSavedTransition(next);
      // Replay the new transition live without unmounting the current screen or closing <details>.
      requestAnimationFrame(() => {
        const el = transitionWrapperRef.current;
        if (!el || next === "none") return;
        el.style.animation = "none";
        void el.offsetWidth;
        el.style.animation = "";
      });
    });

    return () => {
      window.removeEventListener("hashchange", handleHashChange);
      unsubscribeBounce();
      unsubscribeTransition();
    };
  }, []);

  const webMode = isWebEdition();
  const rawCleanRoute = normalizeCleanRoute(route);
  const cleanRoute =
    webMode && (rawCleanRoute === "/updates" || rawCleanRoute === "/database")
      ? "/"
      : rawCleanRoute;

  useEffect(() => {
    if (webMode && (rawCleanRoute === "/updates" || rawCleanRoute === "/database")) {
      window.location.hash = "#/";
    }
  }, [webMode, rawCleanRoute]);

  const effectiveVisited =
    isPersistentUserRoute(cleanRoute) && !visitedPersistent.has(cleanRoute)
      ? new Set([...visitedPersistent, cleanRoute])
      : visitedPersistent;

  let transientScreen: ReactNode = null;
  if (!isPersistentUserRoute(cleanRoute)) {
    switch (cleanRoute) {
      case "/downloads":
        transientScreen = <Downloads />;
        break;
      case "/taopreferences":
        transientScreen = <Taopreferences />;
        break;
      case "/history":
        transientScreen = <History />;
        break;
      case "/suggestions":
        transientScreen = <Suggestions />;
        break;
      case "/settings":
        transientScreen = <Settings />;
        break;
      case "/database":
        transientScreen = webMode ? <Home /> : <DatabaseConnection />;
        break;
      case "/showcase":
        transientScreen = <Showcase />;
        break;
      case "/notifications":
        transientScreen = <Notifications />;
        break;
      case "/admin":
        transientScreen = <Admin />;
        break;
      case "/publish-preview":
        transientScreen = <PublishPreview />;
        break;
      case "/analyze":
        transientScreen = <Analyze />;
        break;
      default:
        transientScreen = <NotFound />;
    }
  }

  const transition =
    !bounceEnabled && (savedTransition === "bounce" || savedTransition === "elastic")
      ? "fade"
      : savedTransition;
  const activeTransitionClass =
    transition === "none" ? undefined : `screen-transition screen-transition--${transition}`;

  return (
    <>
      {effectiveVisited.has("/") && (
        <div
          ref={cleanRoute === "/" ? transitionWrapperRef : undefined}
          data-testid="persistent-screen-home"
          hidden={cleanRoute !== "/"}
          aria-hidden={cleanRoute !== "/"}
          className={cleanRoute === "/" ? activeTransitionClass : "hidden"}
        >
          <Home />
        </div>
      )}
      {effectiveVisited.has("/taotools") && (
        <div
          ref={cleanRoute === "/taotools" ? transitionWrapperRef : undefined}
          data-testid="persistent-screen-taotools"
          hidden={cleanRoute !== "/taotools"}
          aria-hidden={cleanRoute !== "/taotools"}
          className={cleanRoute === "/taotools" ? activeTransitionClass : "hidden"}
        >
          {isWebEdition() ? (
            <WebTaoToolsExclusiveScreen />
          ) : (
            <Suspense fallback={<RouteFallback />}>
              <TaotoolsPage />
            </Suspense>
          )}
        </div>
      )}
      {!webMode && effectiveVisited.has("/updates") && (
        <div
          ref={cleanRoute === "/updates" ? transitionWrapperRef : undefined}
          data-testid="persistent-screen-updates"
          hidden={cleanRoute !== "/updates"}
          aria-hidden={cleanRoute !== "/updates"}
          className={cleanRoute === "/updates" ? activeTransitionClass : "hidden"}
        >
          <Suspense fallback={<RouteFallback />}>
            <Updates />
          </Suspense>
        </div>
      )}
      {!isPersistentUserRoute(cleanRoute) && (
        <div
          ref={transitionWrapperRef}
          key={cleanRoute}
          className={activeTransitionClass}
        >
          <Suspense fallback={<RouteFallback />}>
            {transientScreen}
          </Suspense>
        </div>
      )}
    </>
  );
}

function GlobalChristmasSnow() {
  const seasonalTheme = useSeasonalTheme();
  return (
    <ChristmasSnowCanvas
      active={seasonalTheme.snowActive}
      intensity={seasonalTheme.snowIntensity}
      className="z-[45]"
    />
  );
}

function App() {
  const simpleMode = useSimpleMode();
  const [standaloneRoute, setStandaloneRoute] = useState<string>(() =>
    normalizeCleanRoute(window.location.hash),
  );
  const [userProfile, setUserProfile] = useState<TaotikUserProfile | null>(() =>
    loadUserProfile(),
  );

  useEffect(() => {
    syncShareFastLanePrefsToAndroid();
    syncFloatingWindowPrefsToNative();
    const storedFolder = getStoredFolderName();
    if (storedFolder) {
      setStoredFolderName(storedFolder);
    }
    const existingProfile = loadUserProfile();
    if (existingProfile) {
      void syncUserProfileToServer(existingProfile);
    }
    const unsubProfile = onUserProfileChanged((next) => setUserProfile(next));
    const unsubChar = onCompanionCharacterChanged(() => {
      syncShareFastLaneThemeToAndroid();
      syncFloatingWindowThemeToNative();
    });
    const unsubBranding = onCompanionBrandingChanged(() => {
      syncShareFastLaneThemeToAndroid();
      syncFloatingWindowThemeToNative();
    });
    const unsubSeasonal = onSeasonalThemeChanged(() => {
      syncShareFastLaneThemeToAndroid();
      syncFloatingWindowThemeToNative();
    });
    const unsubSimpleMode = onSimpleModeChanged(() => {
      syncShareFastLaneThemeToAndroid();
      syncFloatingWindowThemeToNative();
    });
    const handleHashChange = () => {
      setStandaloneRoute(normalizeCleanRoute(window.location.hash));
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => {
      unsubProfile();
      unsubChar();
      unsubBranding();
      unsubSeasonal();
      unsubSimpleMode();
      window.removeEventListener("hashchange", handleHashChange);
    };
  }, []);

  const publishPreview = standaloneRoute === "/publish-preview";
  const taoMotionWindow = standaloneRoute === "/taomotion";
  const adminApp = import.meta.env.VITE_APP_MODE === "admin";
  const webMode = isWebEdition();

  return (
    <ErrorBoundary>
      <ThemeProvider
        attribute="class"
        forcedTheme={simpleMode.enabled ? (simpleMode.polarity === "light" ? "light" : "dark") : "dark"}
        defaultTheme="dark"
        storageKey="hutaotik-theme"
      >
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <HutaoMediaPickerProvider>
              <DownloadAdGateProvider>
                {publishPreview ? (
                  <Suspense fallback={<RouteFallback />}>
                    <PublishPreview />
                  </Suspense>
                ) : taoMotionWindow ? (
                  webMode ? (
                    <WebTaoToolsExclusiveScreen />
                  ) : (
                    <Suspense fallback={<RouteFallback />}>
                      <TaoMotionPage />
                    </Suspense>
                  )
                ) : adminApp ? (
                  <Suspense fallback={<RouteFallback />}>
                    <AdminPublisher />
                  </Suspense>
                ) : !userProfile ? (
                  <UsernameGate onComplete={(profile) => setUserProfile(profile)} />
                ) : (
                  <>
                    {!webMode && !simpleMode.enabled && <SplashIntro />}
                    {!simpleMode.enabled && <GlobalChristmasSnow />}
                    <NotificationGate>
                      <Layout>
                        <Router />
                      </Layout>
                      <FloatingWindowPreviewHost />
                      {!webMode && <AppUpdateChecker />}
                    </NotificationGate>
                  </>
                )}
              </DownloadAdGateProvider>
            </HutaoMediaPickerProvider>
            <Toaster />
          </TooltipProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
