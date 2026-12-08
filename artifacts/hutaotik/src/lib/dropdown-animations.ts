export const DROPDOWN_ANIMATIONS = [
  "smooth",
  "bounce",
  "liquid",
  "liquid-expand",
  "fab-spring",
  "pop-cascade",
  "flip-3d",
  "slide",
  "fade",
  "none",
] as const;

export type DropdownAnimation = (typeof DROPDOWN_ANIMATIONS)[number];

export interface DropdownAnimationMeta {
  id: DropdownAnimation;
  label: string;
  shortLabel: string;
  description: string;
}

export const DEFAULT_DROPDOWN_ANIMATION: DropdownAnimation = "liquid-expand";

export const DROPDOWN_ANIMATION_OPTIONS: readonly DropdownAnimationMeta[] = [
  {
    id: "liquid-expand",
    label: "Liquid Glass — Horizontal unfold",
    shortLabel: "Liquid Glass",
    description: "Fluid horizontal pill expansion with staggered gliding items",
  },
  {
    id: "bounce",
    label: "Bounce — Playful spring",
    shortLabel: "Bounce",
    description: "Tactile spring pop with lively item bounce",
  },
  {
    id: "liquid",
    label: "Liquid — Silky iOS unfold",
    shortLabel: "Liquid",
    description: "Fluid scale-morph from trigger with cascading wave",
  },
  {
    id: "fab-spring",
    label: "Float Stack — Vertical pop-out",
    shortLabel: "Float Stack",
    description: "Floating action spring-out with sequential staggered items",
  },
  {
    id: "pop-cascade",
    label: "Cascade — Domino pop",
    shortLabel: "Cascade",
    description: "Crisp menu pop with staggered domino item slide",
  },
  {
    id: "smooth",
    label: "Smooth — Soft float",
    shortLabel: "Smooth",
    description: "Gentle vertical float and silky settle",
  },
  {
    id: "flip-3d",
    label: "3D Flip — Perspective swing",
    shortLabel: "3D Flip",
    description: "Subtle 3D hinge unfold from the menu trigger",
  },
  {
    id: "slide",
    label: "Slide — Crisp glide",
    shortLabel: "Slide",
    description: "Clean directional glide into position",
  },
  {
    id: "fade",
    label: "Fade — Gentle dissolve",
    shortLabel: "Fade",
    description: "Lightweight opacity crossfade",
  },
  {
    id: "none",
    label: "None — Instant",
    shortLabel: "Instant",
    description: "Opens immediately with zero motion",
  },
] as const;

export function getDropdownAnimationMeta(animation: DropdownAnimation): DropdownAnimationMeta {
  return (
    DROPDOWN_ANIMATION_OPTIONS.find((item) => item.id === animation) ??
    DROPDOWN_ANIMATION_OPTIONS[0]
  );
}

export function isDropdownAnimation(value: unknown): value is DropdownAnimation {
  return typeof value === "string" && (DROPDOWN_ANIMATIONS as readonly string[]).includes(value);
}

export const DROPDOWN_SPEEDS = ["slow", "normal", "fast"] as const;

export type DropdownSpeed = (typeof DROPDOWN_SPEEDS)[number];

const STORAGE_KEY = "hutaotik-dropdown-animation";
const SPEED_STORAGE_KEY = "hutaotik-dropdown-speed";
const BOUNCY_DEFAULT_MIGRATION_KEY = "hutaotik-bouncy-dropdown-v1";
const LIQUID_EXPAND_DEFAULT_MIGRATION_KEY = "hutaotik-liquid-expand-dropdown-v1";
const SPEED_VARIABLES: Record<DropdownSpeed, [string, string, string, string]> = {
  slow: ["480ms", "190ms", "340ms", "28ms"],
  normal: ["320ms", "140ms", "240ms", "18ms"],
  fast: ["200ms", "95ms", "160ms", "10ms"],
};

export function loadDropdownAnimation(): DropdownAnimation {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!localStorage.getItem(LIQUID_EXPAND_DEFAULT_MIGRATION_KEY)) {
      localStorage.setItem(BOUNCY_DEFAULT_MIGRATION_KEY, "1");
      localStorage.setItem(LIQUID_EXPAND_DEFAULT_MIGRATION_KEY, "1");
      if (!stored || stored === "smooth" || stored === "bounce") {
        localStorage.setItem(STORAGE_KEY, DEFAULT_DROPDOWN_ANIMATION);
        return DEFAULT_DROPDOWN_ANIMATION;
      }
    }
    return DROPDOWN_ANIMATIONS.find((animation) => animation === stored) ?? DEFAULT_DROPDOWN_ANIMATION;
  } catch (error) {
    console.error("Could not load the saved dropdown animation.", error);
    return DEFAULT_DROPDOWN_ANIMATION;
  }
}

export function saveDropdownAnimation(animation: DropdownAnimation): void {
  document.documentElement.dataset.dropdownAnimation = animation;
  localStorage.setItem(BOUNCY_DEFAULT_MIGRATION_KEY, "1");
  localStorage.setItem(LIQUID_EXPAND_DEFAULT_MIGRATION_KEY, "1");
  localStorage.setItem(STORAGE_KEY, animation);
}

export function loadDropdownSpeed(): DropdownSpeed {
  try {
    const stored = localStorage.getItem(SPEED_STORAGE_KEY);
    return DROPDOWN_SPEEDS.find((speed) => speed === stored) ?? "normal";
  } catch (error) {
    console.error("Could not load the saved dropdown speed.", error);
    return "normal";
  }
}

export function saveDropdownSpeed(speed: DropdownSpeed): void {
  localStorage.setItem(SPEED_STORAGE_KEY, speed);
  document.documentElement.dataset.dropdownSpeed = speed;
  const [openDuration, closeDuration, itemDuration, itemStagger] = SPEED_VARIABLES[speed];
  document.documentElement.style.setProperty("--dropdown-open-duration", openDuration);
  document.documentElement.style.setProperty("--dropdown-close-duration", closeDuration);
  document.documentElement.style.setProperty("--dropdown-item-duration", itemDuration);
  document.documentElement.style.setProperty("--dropdown-item-stagger", itemStagger);
}
