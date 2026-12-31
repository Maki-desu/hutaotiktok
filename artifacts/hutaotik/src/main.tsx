import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { setBaseUrl } from "@workspace/api-client-react";
import {
  applyBounceAnimation,
  installGlobalTapBounce,
  loadBounceAnimationEnabled,
} from "@/lib/bounce-animation";
import {
  applyDisplayScale,
  applyTopBarOffset,
  loadDisplayScale,
  loadTopBarOffset,
} from "@/lib/display-scale";
import { applyFontStyle, loadFontStyle } from "@/lib/font-style";
import {
  applyVisualEffects,
  installInteractivePolish,
  loadVisualEffects,
} from "@/lib/visual-effects";
import { installGlobalTapEffects } from "@/lib/tap-effects";
import {
  applyScrollReveal,
  installGlobalScrollReveal,
  loadScrollRevealEnabled,
} from "@/lib/scroll-reveal";
import { applyThemeCustomization, loadThemeCustomization } from "@/lib/theme-customization";
import { loadUiStyle, saveUiStyle } from "@/lib/ui-style";
import {
  loadDropdownAnimation,
  loadDropdownSpeed,
  saveDropdownAnimation,
  saveDropdownSpeed,
} from "@/lib/dropdown-animations";
import { applySimpleMode, loadSimpleModeState } from "@/lib/simple-mode";

// Prevent benign Chromium "ResizeObserver loop completed with undelivered notifications."
// errors triggered when Radix poppers/sliders measure inside animated or hidden-tab layouts.
if (typeof window !== "undefined" && typeof window.ResizeObserver === "function") {
  const NativeResizeObserver = window.ResizeObserver;
  class SafeResizeObserver extends NativeResizeObserver {
    private rafId: number | null = null;

    constructor(callback: ResizeObserverCallback) {
      super((entries, observer) => {
        if (this.rafId !== null) {
          window.cancelAnimationFrame(this.rafId);
        }
        this.rafId = window.requestAnimationFrame(() => {
          this.rafId = null;
          callback(entries, observer);
        });
      });
    }

    override disconnect(): void {
      if (this.rafId !== null) {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      super.disconnect();
    }
  }
  window.ResizeObserver = SafeResizeObserver;
}

try {
  const customization = loadThemeCustomization();
  if (customization) applyThemeCustomization(customization);
  saveUiStyle(loadUiStyle());
  applyDisplayScale(loadDisplayScale());
  applyTopBarOffset(loadTopBarOffset());
  applyFontStyle(loadFontStyle());
  applyBounceAnimation(loadBounceAnimationEnabled());
  applyScrollReveal(loadScrollRevealEnabled());
  applyVisualEffects(loadVisualEffects());
  saveDropdownAnimation(loadDropdownAnimation());
  saveDropdownSpeed(loadDropdownSpeed());
  applySimpleMode(loadSimpleModeState());
} catch (error) {
  console.error("Could not restore saved visual preferences.", error);
}

installGlobalTapBounce();
installGlobalScrollReveal();
installInteractivePolish();
installGlobalTapEffects();
setBaseUrl(import.meta.env.VITE_API_URL || null);

createRoot(document.getElementById("root")!).render(<App />);
