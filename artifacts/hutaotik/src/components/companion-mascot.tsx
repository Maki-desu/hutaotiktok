import { memo, useEffect, useState } from "react";
import {
  getCompanionCharacterMeta,
  loadCompanionCharacter,
  onCompanionCharacterChanged,
  type CompanionCharacterId,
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

/**
 * Anchored decorative pixel companion perched cleanly on the lower-right edge
 * of the hero banner. Strictly non-interactive (`pointer-events-none`) so it
 * never obstructs taps, scrolling, text, or buttons, and never follows the cursor.
 */
export const CompanionMascot = memo(function CompanionMascot() {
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

  if (characterId === "off") {
    return null;
  }

  const meta = getCompanionCharacterMeta(characterId);
  const src = reducedMotion ? meta.staticPath : meta.gifPath;
  if (!src) return null;

  return (
    <div
      aria-hidden="true"
      data-testid="companion-mascot"
      data-companion={meta.id}
      className="pointer-events-none select-none absolute inset-x-0 bottom-0 z-10 mx-auto flex w-full max-w-2xl justify-end px-5 sm:px-6"
    >
      <img
        key={meta.id}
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
});
