import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  getCompanionCharacterMeta,
  getCompanionPoseAsset,
  loadCompanionCharacter,
  onCompanionCharacterChanged,
  type CompanionCharacterId,
  type CompanionPose,
} from "@/lib/companion-character";
import {
  loadCompanionReactionsEnabled,
  onCompanionReactionsChanged,
  onMascotReaction,
  pickCompanionQuote,
} from "@/lib/companion-quotes";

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

export type CompanionMascotVariant = "hero" | "card-top" | "footer-pair" | "inline";

interface CompanionMascotProps {
  pose?: CompanionPose;
  variant?: CompanionMascotVariant;
  className?: string;
  /** Optional custom test ID suffix for targeted verification */
  slot?: string;
}

function useCompanionState(): {
  characterId: CompanionCharacterId;
  reducedMotion: boolean;
  reactionsEnabled: boolean;
} {
  const [characterId, setCharacterId] = useState<CompanionCharacterId>(() =>
    loadCompanionCharacter(),
  );
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    readPrefersReducedMotion(),
  );
  const [reactionsEnabled, setReactionsEnabled] = useState<boolean>(() =>
    loadCompanionReactionsEnabled(),
  );

  useEffect(() => {
    const unsubscribe = onCompanionCharacterChanged(setCharacterId);
    const unsubReactions = onCompanionReactionsChanged(setReactionsEnabled);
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
      unsubReactions();
      mq?.removeEventListener?.("change", onMotionChange);
    };
  }, []);

  return { characterId, reducedMotion, reactionsEnabled };
}

function useMascotBubble(
  characterId: CompanionCharacterId,
  reactionsEnabled: boolean,
  listenForCheers: boolean,
) {
  const [bubbleText, setBubbleText] = useState<string | null>(null);
  const [bouncing, setBouncing] = useState(false);
  const timerRef = useRef<number | null>(null);
  const bounceTimerRef = useRef<number | null>(null);
  const tapCountRef = useRef(0);

  const showBubble = useCallback((text: string) => {
    if (!text) return;
    setBubbleText(text);
    setBouncing(true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    if (bounceTimerRef.current) window.clearTimeout(bounceTimerRef.current);
    bounceTimerRef.current = window.setTimeout(() => setBouncing(false), 380);
    timerRef.current = window.setTimeout(() => setBubbleText(null), 3600);
  }, []);

  useEffect(() => {
    if (!reactionsEnabled) {
      setBubbleText(null);
      return;
    }
    if (!listenForCheers) return;
    return onMascotReaction((detail) => {
      const msg =
        detail.text?.trim() ||
        pickCompanionQuote(characterId, detail.trigger, Date.now() + tapCountRef.current);
      showBubble(msg);
    });
  }, [characterId, reactionsEnabled, listenForCheers, showBubble]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (bounceTimerRef.current) window.clearTimeout(bounceTimerRef.current);
    };
  }, []);

  const handleTap = useCallback(() => {
    if (!reactionsEnabled || characterId === "off") return;
    tapCountRef.current += 1;
    const msg = pickCompanionQuote(characterId, "tap", tapCountRef.current + Math.floor(Date.now() / 1000));
    showBubble(msg);
  }, [characterId, reactionsEnabled, showBubble]);

  return { bubbleText, bouncing, handleTap };
}

function SpeechBubble({
  text,
  align = "right",
  characterName,
}: {
  text: string;
  align?: "left" | "right";
  characterName?: string;
}) {
  return (
    <div
      role="status"
      data-testid="mascot-speech-bubble"
      className={`pointer-events-none absolute bottom-full mb-1.5 z-30 w-max max-w-[220px] sm:max-w-[260px] rounded-xl border border-primary/45 bg-card/95 px-2.5 py-1.5 text-[11px] font-medium leading-snug text-foreground shadow-lg backdrop-blur-md animate-bounce-pop ${
        align === "left" ? "left-0" : "right-0"
      }`}
    >
      {characterName && (
        <span className="block text-[9.5px] font-extrabold uppercase tracking-wider text-primary mb-0.5">
          {characterName}
        </span>
      )}
      <span>{text}</span>
      <span
        aria-hidden="true"
        className={`absolute top-full h-2 w-2 -translate-y-1 rotate-45 border-r border-b border-primary/45 bg-card/95 ${
          align === "left" ? "left-4" : "right-4"
        }`}
      />
    </div>
  );
}

/**
 * Anchored pixel companion. Outer positioning rail stays `pointer-events-none` so
 * it never obstructs page taps, while the sprite itself optionally becomes tappable
 * for cute mini speech bubbles & download cheers (controlled in Settings).
 */
export const CompanionMascot = memo(function CompanionMascot({
  pose = "peek",
  variant = "hero",
  className = "",
  slot,
}: CompanionMascotProps) {
  const { characterId, reducedMotion, reactionsEnabled } = useCompanionState();
  const listenForCheers = variant === "hero";
  const { bubbleText, bouncing, handleTap } = useMascotBubble(
    characterId,
    reactionsEnabled,
    listenForCheers,
  );

  if (characterId === "off") {
    return null;
  }

  const asset = getCompanionPoseAsset(characterId, pose);
  if (!asset) return null;

  const meta = getCompanionCharacterMeta(characterId);
  const src = reducedMotion ? asset.staticPath : asset.gifPath;
  const imgKey = `${characterId}-${pose}`;

  const renderSprite = (imgClass: string) => {
    const imgNode = (
      <img
        key={imgKey}
        src={src}
        alt={reactionsEnabled ? `Tap ${meta.name} for a quote` : ""}
        width={96}
        height={96}
        loading={variant === "hero" ? undefined : "lazy"}
        decoding="async"
        draggable={false}
        className={`${imgClass} transition-transform duration-200 ${bouncing ? "-translate-y-1.5 scale-105" : ""}`}
      />
    );

    if (!reactionsEnabled) {
      return imgNode;
    }

    return (
      <div className="relative pointer-events-auto inline-flex items-end">
        {bubbleText && <SpeechBubble text={bubbleText} align="right" characterName={meta.name} />}
        <button
          type="button"
          data-testid={slot ? `companion-tap-${slot}` : `companion-tap-${variant}`}
          aria-label={`Tap ${meta.name} for a cute quote`}
          onClick={handleTap}
          className="group relative inline-flex items-end bg-transparent p-0 border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 rounded-xl cursor-pointer active:scale-95 transition-transform"
        >
          {imgNode}
        </button>
      </div>
    );
  };

  if (variant === "hero") {
    return (
      <div
        aria-hidden={!reactionsEnabled}
        data-testid={slot ? `companion-mascot-${slot}` : "companion-mascot"}
        data-companion={characterId}
        data-pose={pose}
        className={`pointer-events-none select-none absolute inset-x-0 bottom-0 z-10 mx-auto flex w-full max-w-2xl justify-end px-5 sm:px-6 ${className}`}
      >
        {renderSprite(
          "companion-pixel-art companion-switch-in h-16 w-16 sm:h-[74px] sm:w-[74px] object-contain object-bottom drop-shadow-[0_4px_10px_rgba(0,0,0,0.48)]",
        )}
      </div>
    );
  }

  if (variant === "card-top") {
    return (
      <div
        aria-hidden={!reactionsEnabled}
        data-testid={slot ? `companion-mascot-${slot}` : `companion-pose-${pose}`}
        data-companion={characterId}
        data-pose={pose}
        className={`pointer-events-none select-none absolute bottom-full right-4 z-10 translate-y-[5px] ${className}`}
      >
        {renderSprite(
          "companion-pixel-art companion-switch-in h-12 w-12 sm:h-[52px] sm:w-[52px] object-contain object-bottom drop-shadow-[0_3px_8px_rgba(0,0,0,0.42)]",
        )}
      </div>
    );
  }

  return (
    <div
      aria-hidden={!reactionsEnabled}
      data-testid={slot ? `companion-mascot-${slot}` : `companion-pose-${pose}`}
      data-companion={characterId}
      data-pose={pose}
      className={`pointer-events-none select-none inline-flex items-end ${className}`}
    >
      {renderSprite(
        "companion-pixel-art companion-switch-in h-11 w-11 sm:h-12 sm:w-12 object-contain object-bottom drop-shadow-[0_3px_8px_rgba(0,0,0,0.42)]",
      )}
    </div>
  );
});

/**
 * Symmetrical pair of anchored companions perched cleanly on top of the footer's
 * top border line (inside `<main>`'s bottom padding cushion, well clear of content
 * and the bottom-left coffee button).
 */
export const CompanionFooterPair = memo(function CompanionFooterPair() {
  const { characterId, reducedMotion, reactionsEnabled } = useCompanionState();
  const leftBubble = useMascotBubble(characterId, reactionsEnabled, false);
  const rightBubble = useMascotBubble(characterId, reactionsEnabled, false);

  if (characterId === "off") {
    return null;
  }

  const leftAsset = getCompanionPoseAsset(characterId, "bell");
  const rightAsset = getCompanionPoseAsset(characterId, "blush");
  if (!leftAsset || !rightAsset) return null;
  const meta = getCompanionCharacterMeta(characterId);

  return (
    <div
      aria-hidden={!reactionsEnabled}
      data-testid="companion-footer-pair"
      data-companion={characterId}
      className="pointer-events-none select-none absolute inset-x-0 bottom-full z-10 mx-auto flex w-full max-w-2xl items-end justify-between px-6 sm:px-8 translate-y-[3px]"
    >
      {reactionsEnabled ? (
        <div className="relative pointer-events-auto inline-flex items-end">
          {leftBubble.bubbleText && (
            <SpeechBubble text={leftBubble.bubbleText} align="left" characterName={meta.name} />
          )}
          <button
            type="button"
            aria-label={`Tap ${meta.name} for a quote`}
            onClick={leftBubble.handleTap}
            className="bg-transparent p-0 border-0 cursor-pointer active:scale-95 transition-transform"
          >
            <img
              key={`${characterId}-bell`}
              data-pose="bell"
              src={reducedMotion ? leftAsset.staticPath : leftAsset.gifPath}
              alt=""
              width={96}
              height={96}
              loading="lazy"
              decoding="async"
              draggable={false}
              className={`companion-pixel-art companion-switch-in h-12 w-12 sm:h-14 sm:w-14 object-contain object-bottom drop-shadow-[0_3px_8px_rgba(0,0,0,0.45)] transition-transform ${leftBubble.bouncing ? "-translate-y-1.5 scale-105" : ""}`}
            />
          </button>
        </div>
      ) : (
        <img
          key={`${characterId}-bell`}
          data-pose="bell"
          src={reducedMotion ? leftAsset.staticPath : leftAsset.gifPath}
          alt=""
          width={96}
          height={96}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="companion-pixel-art companion-switch-in h-12 w-12 sm:h-14 sm:w-14 object-contain object-bottom drop-shadow-[0_3px_8px_rgba(0,0,0,0.45)]"
        />
      )}

      {reactionsEnabled ? (
        <div className="relative pointer-events-auto inline-flex items-end">
          {rightBubble.bubbleText && (
            <SpeechBubble text={rightBubble.bubbleText} align="right" characterName={meta.name} />
          )}
          <button
            type="button"
            aria-label={`Tap ${meta.name} for a quote`}
            onClick={rightBubble.handleTap}
            className="bg-transparent p-0 border-0 cursor-pointer active:scale-95 transition-transform"
          >
            <img
              key={`${characterId}-blush`}
              data-pose="blush"
              src={reducedMotion ? rightAsset.staticPath : rightAsset.gifPath}
              alt=""
              width={96}
              height={96}
              loading="lazy"
              decoding="async"
              draggable={false}
              className={`companion-pixel-art companion-switch-in h-12 w-12 sm:h-14 sm:w-14 object-contain object-bottom drop-shadow-[0_3px_8px_rgba(0,0,0,0.45)] transition-transform ${rightBubble.bouncing ? "-translate-y-1.5 scale-105" : ""}`}
            />
          </button>
        </div>
      ) : (
        <img
          key={`${characterId}-blush`}
          data-pose="blush"
          src={reducedMotion ? rightAsset.staticPath : rightAsset.gifPath}
          alt=""
          width={96}
          height={96}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="companion-pixel-art companion-switch-in h-12 w-12 sm:h-14 sm:w-14 object-contain object-bottom drop-shadow-[0_3px_8px_rgba(0,0,0,0.45)]"
        />
      )}
    </div>
  );
});
