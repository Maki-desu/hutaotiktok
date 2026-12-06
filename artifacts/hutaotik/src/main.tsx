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

applyBounceAnimation(loadBounceAnimationEnabled());
applyScrollReveal(loadScrollRevealEnabled());
applyVisualEffects(loadVisualEffects());
installGlobalTapBounce();
installGlobalScrollReveal();
installInteractivePolish();
installGlobalTapEffects();
applyDisplayScale(loadDisplayScale());
applyTopBarOffset(loadTopBarOffset());
applyFontStyle(loadFontStyle());
setBaseUrl(import.meta.env.VITE_API_URL || null);

createRoot(document.getElementById("root")!).render(<App />);
