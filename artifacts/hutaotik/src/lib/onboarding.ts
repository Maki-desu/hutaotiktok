export const ONBOARDING_COMPLETED_KEY = "hutaotik-onboarding-v1-done";
export const ONBOARDING_REPLAY_EVENT = "hutaotik:onboarding-replay";

export function hasCompletedOnboarding(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(ONBOARDING_COMPLETED_KEY) === "true";
  } catch {
    return false;
  }
}

export function markOnboardingCompleted(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ONBOARDING_COMPLETED_KEY, "true");
  } catch {
    /* ignore storage quota errors */
  }
}

export function resetOnboarding(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ONBOARDING_COMPLETED_KEY);
  } catch {
    /* ignore */
  }
}

export function requestOnboardingReplay(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ONBOARDING_REPLAY_EVENT));
}

export function onOnboardingReplayRequested(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => listener();
  window.addEventListener(ONBOARDING_REPLAY_EVENT, handler);
  return () => window.removeEventListener(ONBOARDING_REPLAY_EVENT, handler);
}
