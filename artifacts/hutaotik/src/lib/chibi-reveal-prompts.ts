export const CHIBI_CLICK_PROMPTS = [
  "Click me!",
  "Tap here!",
  "Open me~",
  "Psst, click!",
] as const;

export const CHIBI_OPEN_PROMPT = "Tap to hide";

export const CHIBI_PROMPT_INTERVAL_MS = 2400;

export function getNextChibiPromptIndex(
  currentIndex: number,
  total: number = CHIBI_CLICK_PROMPTS.length,
): number {
  if (total <= 1) return 0;
  const normalized = Number.isFinite(currentIndex)
    ? ((Math.trunc(currentIndex) % total) + total) % total
    : 0;
  return (normalized + 1) % total;
}

export function getActiveChibiPrompt(open: boolean, index: number): string {
  if (open) return CHIBI_OPEN_PROMPT;
  const total = CHIBI_CLICK_PROMPTS.length;
  const safeIndex = Number.isFinite(index)
    ? ((Math.trunc(index) % total) + total) % total
    : 0;
  return CHIBI_CLICK_PROMPTS[safeIndex];
}

export type SqueezeAnimationVariant = "none" | "a" | "b";

export function getSqueezeAnimationVariant(pulseCount: number): SqueezeAnimationVariant {
  if (!Number.isFinite(pulseCount) || pulseCount <= 0) return "none";
  return Math.trunc(pulseCount) % 2 === 1 ? "a" : "b";
}
