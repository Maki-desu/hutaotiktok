export const SCREEN_TRANSITIONS = [
  "fade",
  "slide",
  "zoom",
  "bounce",
  "liquid-rise",
  "swoosh",
  "elastic",
  "flip",
  "blur",
  "none",
] as const;

export type ScreenTransition = (typeof SCREEN_TRANSITIONS)[number];

export interface ScreenTransitionMeta {
  id: ScreenTransition;
  label: string;
  shortLabel: string;
}

export const SCREEN_TRANSITION_OPTIONS: readonly ScreenTransitionMeta[] = [
  { id: "bounce", label: "Bounce — Playful spring-in", shortLabel: "Bounce" },
  { id: "liquid-rise", label: "Liquid Rise — Silky upward sheet", shortLabel: "Liquid Rise" },
  { id: "swoosh", label: "Swoosh — Dynamic depth glide", shortLabel: "Swoosh" },
  { id: "slide", label: "Slide — Glide from the side", shortLabel: "Slide" },
  { id: "zoom", label: "Zoom — Smooth scale-in", shortLabel: "Zoom" },
  { id: "elastic", label: "Elastic — Overshoot & settle", shortLabel: "Elastic" },
  { id: "flip", label: "Flip — 3D card turn", shortLabel: "3D Flip" },
  { id: "blur", label: "Blur — Focus into view", shortLabel: "Blur" },
  { id: "fade", label: "Fade — Soft dissolve", shortLabel: "Fade" },
  { id: "none", label: "None — Instant switch", shortLabel: "Instant" },
] as const;

export function getScreenTransitionMeta(transition: ScreenTransition): ScreenTransitionMeta {
  return (
    SCREEN_TRANSITION_OPTIONS.find((item) => item.id === transition) ??
    SCREEN_TRANSITION_OPTIONS[0]
  );
}

export function isScreenTransition(value: unknown): value is ScreenTransition {
  return typeof value === "string" && (SCREEN_TRANSITIONS as readonly string[]).includes(value);
}

const STORAGE_KEY = "hutaotik-screen-transition";
const BOUNCY_DEFAULT_MIGRATION_KEY = "hutaotik-bouncy-screen-v1";
const CHANGE_EVENT = "hutaotik:screen-transition-changed";

export function loadScreenTransition(): ScreenTransition {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!localStorage.getItem(BOUNCY_DEFAULT_MIGRATION_KEY)) {
      localStorage.setItem(BOUNCY_DEFAULT_MIGRATION_KEY, "1");
      if (!stored || stored === "fade") {
        localStorage.setItem(STORAGE_KEY, "bounce");
        return "bounce";
      }
    }
    const transition = SCREEN_TRANSITIONS.find((candidate) => candidate === stored);
    if (transition) return transition;
    if (stored) console.warn("Ignoring an unsupported saved screen transition.", stored);
    return "bounce";
  } catch (error) {
    console.error("Could not load the saved screen transition.", error);
    return "bounce";
  }
}

export function saveScreenTransition(transition: ScreenTransition): void {
  localStorage.setItem(BOUNCY_DEFAULT_MIGRATION_KEY, "1");
  localStorage.setItem(STORAGE_KEY, transition);
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent<ScreenTransition>(CHANGE_EVENT, { detail: transition }));
  }
}

export function onScreenTransitionChanged(
  listener: (transition: ScreenTransition) => void,
): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  const handler = (event: Event) => {
    if (event instanceof CustomEvent && SCREEN_TRANSITIONS.includes(event.detail)) {
      listener(event.detail);
    } else {
      listener(loadScreenTransition());
    }
  };
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
}
