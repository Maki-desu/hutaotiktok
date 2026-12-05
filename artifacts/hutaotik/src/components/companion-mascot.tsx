import { memo, useEffect, useState } from "react";
import {
  getCompanionPoseAsset,
  loadCompanionCharacter,
  onCompanionCharacterChanged,
  type CompanionCharacterId,
  type CompanionPose,
} from "@/lib/companion-character";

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
} {
  const [characterId, setCharacterId] = useState<CompanionCharacterId>(() =>
    loadCompanionCharacter(),
  );
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    readPrefersReducedMotion(),
  );

  useEffect(() => {
    const unsubscribe = onCompanionCharacterChanged(setCharacterId);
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

  return { characterId, reducedMotion };
}

/**
 * Anchored decorative pixel companion. Strictly non-interactive (`pointer-events-none`)
 * so it never obstructs taps, scrolling, text, or buttons, and never follows the cursor.
 */
export const CompanionMascot = memo(function CompanionMascot({
  pose = "peek",
  variant = "hero",
  className = "",
  slot,
}: CompanionMascotProps) {
  const { characterId, reducedMotion } = useCompanionState();

  if (characterId === "off") {
    return null;
  }

  const asset = getCompanionPoseAsset(characterId, pose);
  if (!asset) return null;

  const src = reducedMotion ? asset.staticPath : asset.gifPath;
  const imgKey = `${characterId}-${pose}`;

  if (variant === "hero") {
    return (
      <div
        aria-hidden="true"
        data-testid={slot ? `companion-mascot-${slot}` : "companion-mascot"}
        data-companion={characterId}
        data-pose={pose}
        className={`pointer-events-none select-none absolute inset-x-0 bottom-0 z-10 mx-auto flex w-full max-w-2xl justify-end px-5 sm:px-6 ${className}`}
      >
        <img
          key={imgKey}
          src={src}
          alt=""
          width={96}
          height={96}
          decoding="async"
          draggable={false}
          className="companion-pixel-art companion-switch-in h-16 w-16 sm:h-[74px] sm:w-[74px] object-contain object-bottom drop-shadow-[0_4px_10px_rgba(0,0,0,0.48)]"
        />
      </div>
    );
  }

  if (variant === "card-top") {
    return (
      <div
        aria-hidden="true"
        data-testid={slot ? `companion-mascot-${slot}` : `companion-pose-${pose}`}
        data-companion={characterId}
        data-pose={pose}
        className={`pointer-events-none select-none absolute bottom-full right-4 z-10 translate-y-[5px] ${className}`}
      >
        <img
          key={imgKey}
          src={src}
          alt=""
          width={96}
          height={96}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="companion-pixel-art companion-switch-in h-12 w-12 sm:h-[52px] sm:w-[52px] object-contain object-bottom drop-shadow-[0_3px_8px_rgba(0,0,0,0.42)]"
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      data-testid={slot ? `companion-mascot-${slot}` : `companion-pose-${pose}`}
      data-companion={characterId}
      data-pose={pose}
      className={`pointer-events-none select-none inline-flex items-end ${className}`}
    >
      <img
        key={imgKey}
        src={src}
        alt=""
        width={96}
        height={96}
        loading="lazy"
        decoding="async"
        draggable={false}
        className="companion-pixel-art companion-switch-in h-11 w-11 sm:h-12 sm:w-12 object-contain object-bottom drop-shadow-[0_3px_8px_rgba(0,0,0,0.42)]"
      />
    </div>
  );
});

/**
 * Symmetrical pair of anchored companions perched cleanly on top of the footer's
 * top border line (inside `<main>`'s bottom padding cushion, well clear of content
 * and the bottom-left coffee button).
 */
export const CompanionFooterPair = memo(function CompanionFooterPair() {
  const { characterId, reducedMotion } = useCompanionState();

  if (characterId === "off") {
    return null;
  }

  const leftAsset = getCompanionPoseAsset(characterId, "bell");
  const rightAsset = getCompanionPoseAsset(characterId, "blush");
  if (!leftAsset || !rightAsset) return null;

  return (
    <div
      aria-hidden="true"
      data-testid="companion-footer-pair"
      data-companion={characterId}
      className="pointer-events-none select-none absolute inset-x-0 bottom-full z-10 mx-auto flex w-full max-w-2xl items-end justify-between px-6 sm:px-8 translate-y-[3px]"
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
        className="companion-pixel-art companion-switch-in h-12 w-12 sm:h-14 sm:w-14 object-contain object-bottom drop-shadow-[0_3px_8px_rgba(0,0,0,0.45)]"
      />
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
    </div>
  );
});
