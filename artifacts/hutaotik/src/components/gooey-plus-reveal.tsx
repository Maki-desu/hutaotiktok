import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import {
  getCompanionCharacterMeta,
  getCompanionPoseAsset,
  loadCompanionCharacter,
  onCompanionCharacterChanged,
  type CompanionCharacterId,
} from "@/lib/companion-character";
import {
  CHIBI_PROMPT_INTERVAL_MS,
  getActiveChibiPrompt,
  getNextChibiPromptIndex,
  getSqueezeAnimationVariant,
} from "@/lib/chibi-reveal-prompts";

function readPrefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

interface GooeyPlusRevealProps {
  ariaLabel?: string;
  defaultOpen?: boolean;
  testId?: string;
  children: ReactNode;
}

export function GooeyPlusReveal({
  ariaLabel = "Toggle quick panel",
  defaultOpen = false,
  testId = "gooey-plus-reveal",
  children,
}: GooeyPlusRevealProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [promptIndex, setPromptIndex] = useState(0);
  const [tapPulse, setTapPulse] = useState(0);
  const [bubblePulse, setBubblePulse] = useState(0);
  const [characterId, setCharacterId] = useState<CompanionCharacterId>(() =>
    loadCompanionCharacter(),
  );
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    readPrefersReducedMotion(),
  );
  const [imgFailed, setImgFailed] = useState(false);

  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const panelId = `gooey-plus-panel-${rawId}`;

  useEffect(() => {
    const unsubscribe = onCompanionCharacterChanged((next) => {
      setCharacterId(next);
      setImgFailed(false);
    });
    let mq: MediaQueryList | null = null;
    const onMotionChange = (event: MediaQueryListEvent) => {
      setReducedMotion(event.matches);
    };
    try {
      if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
        mq = window.matchMedia("(prefers-reduced-motion: reduce)");
        mq.addEventListener?.("change", onMotionChange);
      }
    } catch {
      /* ignore restricted matchMedia */
    }
    return () => {
      unsubscribe();
      mq?.removeEventListener?.("change", onMotionChange);
    };
  }, []);

  useEffect(() => {
    if (open || reducedMotion) return;
    const timer = window.setInterval(() => {
      setPromptIndex((prev) => getNextChibiPromptIndex(prev));
      setBubblePulse((prev) => prev + 1);
    }, CHIBI_PROMPT_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [open, reducedMotion]);

  const handleToggle = () => {
    setOpen((prev) => !prev);
    setTapPulse((prev) => prev + 1);
    setBubblePulse((prev) => prev + 1);
  };

  const pose = open ? "blush" : "curious";
  const asset = characterId !== "off" ? getCompanionPoseAsset(characterId, pose) : null;
  const meta = getCompanionCharacterMeta(characterId);
  const chibiSrc = asset && !imgFailed ? (reducedMotion ? asset.staticPath : asset.gifPath) : null;
  const activePrompt = getActiveChibiPrompt(open, promptIndex);
  const tapVariant = getSqueezeAnimationVariant(tapPulse);
  const bubbleVariant = getSqueezeAnimationVariant(bubblePulse);

  const chibiSqueezeClass =
    tapVariant === "a"
      ? "chibi-jelly-squeeze-a"
      : tapVariant === "b"
        ? "chibi-jelly-squeeze-b"
        : "";

  const bubbleSqueezeClass =
    bubbleVariant === "a"
      ? "chibi-bubble-squeeze-a"
      : bubbleVariant === "b"
        ? "chibi-bubble-squeeze-b"
        : "";

  return (
    <div
      data-testid={testId}
      data-state={open ? "open" : "closed"}
      data-companion={characterId}
      className="w-full"
    >
      {/* Right-aligned circle-free chibi character with squishy fluid speech box */}
      <div className="flex justify-end pr-0.5">
        <button
          type="button"
          data-testid={`${testId}-trigger`}
          aria-label={ariaLabel}
          title={ariaLabel}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={handleToggle}
          className="chibi-reveal-trigger group relative inline-flex flex-col items-end gap-1.5 bg-transparent border-0 p-0 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-2xl"
        >
          {/* Floating speech box wrapper (continuous fluid bob + squishy pop on change) */}
          <span className="chibi-bubble-float-layer inline-flex">
            <span
              data-testid={`${testId}-bubble`}
              className={`chibi-speech-bubble ${bubbleSqueezeClass} relative inline-flex min-w-[86px] items-center justify-center rounded-lg border bg-card/95 px-2.5 py-1.5 text-[11px] font-semibold leading-none tracking-tight shadow-sm backdrop-blur-md whitespace-nowrap ${
                open
                  ? "border-border/80 text-muted-foreground shadow-black/10"
                  : "border-primary/45 text-foreground shadow-primary/10"
              }`}
            >
              <span
                key={activePrompt}
                className="chibi-speech-phrase inline-block"
              >
                {activePrompt}
              </span>
              {/* Pointer tail centered above the chibi's head */}
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute top-full right-[19px] -mt-[5px] h-2 w-2 rotate-45 border-r border-b bg-card/95 transition-colors duration-300 ${
                  open ? "border-border/80" : "border-primary/45"
                }`}
              />
            </span>
          </span>

          {/* Standalone chibi character (idle squishy breath + elastic click squeeze + hover anticipation) */}
          <span className="chibi-reveal-float relative flex h-12 w-12 items-center justify-center">
            <span className={`chibi-jelly-layer flex h-12 w-12 items-center justify-center ${chibiSqueezeClass}`}>
              {chibiSrc ? (
                <img
                  key={`${characterId}-${pose}`}
                  src={chibiSrc}
                  alt={meta.name}
                  width={48}
                  height={48}
                  draggable={false}
                  onError={() => setImgFailed(true)}
                  className={`chibi-reveal-sprite companion-pixel-art h-12 w-12 object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.28)] ${
                    open ? "chibi-reveal-sprite-open" : ""
                  }`}
                />
              ) : (
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-border/80 bg-card/90 text-foreground shadow-sm transition-transform duration-300 group-hover:-translate-y-0.5">
                  <ChevronDown
                    className={`h-4 w-4 transition-transform duration-300 ${
                      open ? "rotate-180 text-primary" : "rotate-0"
                    }`}
                  />
                </span>
              )}
            </span>
          </span>
        </button>
      </div>

      {/* Liquid squeeze-and-bloom reveal panel */}
      <div
        id={panelId}
        data-testid={`${testId}-panel`}
        aria-hidden={!open}
        className={`gooey-reveal-shell grid ${
          open
            ? "gooey-reveal-shell-open grid-rows-[1fr] opacity-100 mt-2.5 pointer-events-auto"
            : "gooey-reveal-shell-closed grid-rows-[0fr] opacity-0 mt-0 pointer-events-none"
        }`}
      >
        <div className="overflow-hidden py-1 -my-1">
          <div
            className={`gooey-reveal-inner ${
              open ? "gooey-reveal-inner-open" : "gooey-reveal-inner-closed"
            }`}
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
