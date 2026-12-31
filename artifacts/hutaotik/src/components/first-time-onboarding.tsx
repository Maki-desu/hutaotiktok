import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CloudDownload,
  Palette,
  ShieldCheck,
  Sparkles,
  Vote,
  Wand2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  COMPANION_CATEGORY_OPTIONS,
  getCompanionsByCategory,
  getCompanionTheme,
  loadCompanionCharacter,
  loadCompanionThemeSync,
  saveCompanionCharacter,
  saveCompanionThemeSync,
  type CompanionCategoryId,
  type CompanionCharacterId,
} from "@/lib/companion-character";
import { applyThemeCustomization } from "@/lib/theme-customization";
import { syncShareFastLaneThemeToAndroid } from "@/lib/share-fast-lane";
import {
  loadUiStyle,
  saveUiStyle,
  UI_STYLE_OPTIONS,
  type UiStyle,
} from "@/lib/ui-style";
import {
  loadCompanionReactionsEnabled,
  saveCompanionReactionsEnabled,
} from "@/lib/companion-quotes";
import {
  hasCompletedOnboarding,
  markOnboardingCompleted,
  onOnboardingReplayRequested,
} from "@/lib/onboarding";
import { AppPermissionsChecklist } from "@/components/app-permissions-checklist";
import {
  isAndroidPermissionsSupported,
  markPermissionsSetupPrompted,
} from "@/lib/app-permissions";
import { loadSimpleModeState } from "@/lib/simple-mode";

export function FirstTimeOnboarding() {
  const showPermissionsStep = isAndroidPermissionsSupported();
  const totalSteps = showPermissionsStep ? 4 : 3;
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [category, setCategory] = useState<CompanionCategoryId>("genshin");
  const [selectedCompanion, setSelectedCompanion] = useState<CompanionCharacterId>(() =>
    loadCompanionCharacter(),
  );
  const [themeSync, setThemeSync] = useState<boolean>(() => loadCompanionThemeSync());
  const [uiStyle, setUiStyle] = useState<UiStyle>(() => loadUiStyle());
  const [reactionsEnabled, setReactionsEnabled] = useState<boolean>(() =>
    loadCompanionReactionsEnabled(),
  );

  useEffect(() => {
    const unsubReplay = onOnboardingReplayRequested(() => {
      setSelectedCompanion(loadCompanionCharacter());
      setThemeSync(loadCompanionThemeSync());
      setUiStyle(loadUiStyle());
      setReactionsEnabled(loadCompanionReactionsEnabled());
      setStep(1);
      setOpen(true);
    });

    if (hasCompletedOnboarding()) {
      return unsubReplay;
    }

    // Wait briefly so the initial launch splash animation finishes before presenting the welcome tour
    const timer = window.setTimeout(() => {
      if (!hasCompletedOnboarding() && !loadSimpleModeState().enabled) {
        setStep(1);
        setOpen(true);
      }
    }, 1800);

    return () => {
      window.clearTimeout(timer);
      unsubReplay();
    };
  }, []);

  if (!open) return null;

  const finishOnboarding = () => {
    markOnboardingCompleted();
    markPermissionsSetupPrompted();
    setOpen(false);
  };

  const handleSelectCompanion = (id: CompanionCharacterId) => {
    setSelectedCompanion(id);
    saveCompanionCharacter(id);
    if (themeSync) {
      const charTheme = getCompanionTheme(id);
      if (charTheme) {
        applyThemeCustomization(charTheme);
      }
    }
    syncShareFastLaneThemeToAndroid();
  };

  const handleToggleThemeSync = (checked: boolean) => {
    setThemeSync(checked);
    saveCompanionThemeSync(checked);
    if (checked) {
      const charTheme = getCompanionTheme(selectedCompanion);
      if (charTheme) applyThemeCustomization(charTheme);
    }
    syncShareFastLaneThemeToAndroid();
  };

  const handleSelectStyle = (nextStyle: UiStyle) => {
    setUiStyle(nextStyle);
    saveUiStyle(nextStyle);
  };

  const handleToggleReactions = (checked: boolean) => {
    setReactionsEnabled(checked);
    saveCompanionReactionsEnabled(checked);
  };

  const companionsInCategory = getCompanionsByCategory(category);

  return (
    <div
      data-testid="first-time-onboarding"
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to Taotik"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-lg rounded-3xl border border-primary/35 bg-background p-5 sm:p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
        {/* Top Row: Step Pills + 1-Tap Skip */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-[11px] font-bold text-primary">
              <Sparkles className="w-3 h-3" />
              Step {step} of {totalSteps}
            </span>
            <div className="flex items-center gap-1">
              {(showPermissionsStep ? [1, 2, 3, 4] : [1, 2, 3]).map((idx) => (
                <span
                  key={idx}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === step ? "w-6 bg-primary" : idx < step ? "w-3 bg-primary/50" : "w-2 bg-border"
                  }`}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            data-testid="onboarding-skip-btn"
            onClick={finishOnboarding}
            className="inline-flex items-center gap-1 rounded-xl border border-border/80 bg-secondary/50 px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors cursor-pointer"
          >
            <span>Skip</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* STEP 1: Pick Your Companion */}
        {step === 1 && (
          <div data-testid="onboarding-step-1" className="space-y-4">
            <div className="space-y-1">
              <h2 className="text-lg sm:text-xl font-extrabold font-syne tracking-tight text-foreground">
                Pick Your Companion
              </h2>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Choose a pixel companion to hang out in Taotik and match your theme colors. You can switch anytime in Settings.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {COMPANION_CATEGORY_OPTIONS.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  data-testid={`onboarding-cat-${cat.id}`}
                  onClick={() => setCategory(cat.id)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    category === cat.id
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-secondary/35 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {cat.shortLabel}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-[296px] overflow-y-auto pr-1 pb-1">
              {companionsInCategory.map((char) => {
                const isSelected = selectedCompanion === char.id;
                return (
                  <button
                    key={char.id}
                    type="button"
                    data-testid={`onboarding-char-${char.id}`}
                    onClick={() => handleSelectCompanion(char.id)}
                    className={`relative flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-center transition-all cursor-pointer ${
                      isSelected
                        ? "border-primary bg-primary/15 shadow-sm"
                        : "border-border/75 bg-secondary/25 hover:border-primary/45"
                    }`}
                  >
                    {isSelected && (
                      <span className="absolute top-1.5 right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Check className="w-2.5 h-2.5" />
                      </span>
                    )}
                    {char.staticPath && (
                      <img
                        src={char.staticPath}
                        alt={char.name}
                        className="companion-pixel-art h-11 w-11 object-contain"
                      />
                    )}
                    <span className="text-[11px] font-bold text-foreground truncate w-full">
                      {char.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* STEP 2: Confirm Theme Style */}
        {step === 2 && (
          <div data-testid="onboarding-step-2" className="space-y-4">
            <div className="space-y-1">
              <h2 className="text-lg sm:text-xl font-extrabold font-syne tracking-tight text-foreground flex items-center gap-2">
                <Palette className="w-5 h-5 text-primary" />
                Confirm Your Look
              </h2>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Fine-tune how Taotik looks and reacts when you tap your pixel companion.
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Interface Style
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {UI_STYLE_OPTIONS.slice(0, 6).map((opt) => {
                  const active = uiStyle === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`onboarding-style-${opt.id}`}
                      onClick={() => handleSelectStyle(opt.id)}
                      className={`flex items-center justify-between gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? "border-primary bg-primary/15 text-primary"
                          : "border-border bg-secondary/30 text-foreground hover:border-primary/45"
                      }`}
                    >
                      <span className="truncate">{opt.shortLabel}</span>
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <label className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-secondary/30 px-3.5 py-2.5 cursor-pointer">
                <div>
                  <span className="block text-xs font-bold text-foreground">
                    Match theme colors to companion
                  </span>
                  <span className="block text-[11px] text-muted-foreground">
                    Sync accent glow automatically when switching characters
                  </span>
                </div>
                <Switch checked={themeSync} onCheckedChange={handleToggleThemeSync} />
              </label>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-secondary/30 px-3.5 py-2.5 cursor-pointer">
                <div>
                  <span className="block text-xs font-bold text-foreground">
                    Interactive mascot quotes &amp; cheers
                  </span>
                  <span className="block text-[11px] text-muted-foreground">
                    Tap your companion for quick tips &amp; celebratory download bubbles
                  </span>
                </div>
                <Switch checked={reactionsEnabled} onCheckedChange={handleToggleReactions} />
              </label>
            </div>
          </div>
        )}

        {/* STEP 3: 1-Tap Downloader & TaoTools Tour */}
        {step === 3 && (
          <div data-testid="onboarding-step-3" className="space-y-4">
            <div className="space-y-1">
              <h2 className="text-lg sm:text-xl font-extrabold font-syne tracking-tight text-foreground">
                Ready in 1 Tap
              </h2>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Here&apos;s everything waiting for you inside Taotik:
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-start gap-3 rounded-2xl border border-border/80 bg-secondary/30 p-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <CloudDownload className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground">1-Tap Multi-Platform Downloader</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                    Paste any TikTok, YouTube, Spotify, Pinterest, Instagram, or TeraBox link. Optionally trim clips, customize filenames, or grab HD thumbnails &amp; subtitles.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-border/80 bg-secondary/30 p-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <Wand2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground">TaoTools Media Studio</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                    Convert, crop, compress, reverse, extract audio or mute videos, apply Discord 10 MB / Avatar presets, or batch-compress 20 photos at once.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-border/80 bg-secondary/30 p-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <Vote className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground">Lobby Polls &amp; Live Events</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                    Vote on upcoming characters and features right from the Lobby whenever a community poll goes live.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: Required Permissions (Android APK only) */}
        {showPermissionsStep && step === 4 && (
          <div data-testid="onboarding-step-4" className="space-y-4">
            <div className="space-y-1">
              <h2 className="text-lg sm:text-xl font-extrabold font-syne tracking-tight text-foreground flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-primary" />
                Allow Permissions
              </h2>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Allow these permissions once so Taotik downloads, Floating Window, and app detection work smoothly.
              </p>
            </div>

            <AppPermissionsChecklist compact />
          </div>
        )}

        {/* Navigation Footer */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/70">
          {step > 1 ? (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setStep((s) => (s === 4 ? 3 : s === 3 ? 2 : 1))
              }
              className="h-10 rounded-xl text-xs font-semibold gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </Button>
          ) : (
            <span className="text-[11px] text-muted-foreground">Takes 10 seconds</span>
          )}

          {step < totalSteps ? (
            <Button
              type="button"
              data-testid="onboarding-next-btn"
              onClick={() =>
                setStep((s) =>
                  s === 1 ? 2 : s === 2 ? 3 : showPermissionsStep ? 4 : 3,
                )
              }
              className="h-10 px-5 rounded-xl font-bold text-xs gap-1.5 cursor-pointer"
            >
              <span>Next</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          ) : (
            <Button
              type="button"
              data-testid="onboarding-finish-btn"
              onClick={finishOnboarding}
              className="h-10 px-5 rounded-xl font-bold text-xs gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Start Using Taotik</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
