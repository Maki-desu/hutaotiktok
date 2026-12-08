const STORAGE_KEY = "hutaotik-scroll-reveal";
const CHANGE_EVENT = "hutaotik:scroll-reveal-changed";

export const SCROLL_REVEAL_FROM_BOTTOM_CLASS = "scroll-reveal-from-bottom";
export const SCROLL_REVEAL_FROM_TOP_CLASS = "scroll-reveal-from-top";

const TARGET_SELECTOR = [
  "[data-scroll-reveal]",
  ".settings-disclosure",
  "main .rounded-2xl.bg-card",
  "main article",
].join(", ");

const ROOT_SELECTOR = "[data-scroll-reveal-root]";

const REVEAL_DURATION_MS = 380;
const REVEAL_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const OFFSCREEN_HYSTERESIS_PX = 8;
const ENTER_THRESHOLD_PX = 6;

export type ScrollRevealPositionState = "visible" | "above" | "below" | "animating";

export function loadScrollRevealEnabled(): boolean {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored !== "off";
  } catch (error) {
    console.error("Could not load the saved scroll reveal preference.", error);
    return true;
  }
}

export function applyScrollReveal(enabled: boolean): void {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.scrollReveal = enabled ? "on" : "off";
  }
}

export function saveScrollRevealEnabled(enabled: boolean): void {
  localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
  applyScrollReveal(enabled);
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent<boolean>(CHANGE_EVENT, { detail: enabled }));
  }
}

export function onScrollRevealChanged(listener: (enabled: boolean) => void): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  const handler = (event: Event) => {
    if (event instanceof CustomEvent && typeof event.detail === "boolean") {
      listener(event.detail);
    } else {
      listener(loadScrollRevealEnabled());
    }
  };
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
}

export function resolveScrollRevealDirection(
  itemTop: number,
  itemBottom: number,
  viewportTop: number,
  viewportBottom: number,
): "top" | "bottom" {
  const itemCenter = (itemTop + itemBottom) / 2;
  const viewportMid = viewportTop + (viewportBottom - viewportTop) * 0.48;
  return itemCenter < viewportMid ? "top" : "bottom";
}

/**
 * Pure hysteresis transition step for a tracked element's scroll-reveal state.
 * Prevents boundary jitter and never interrupts an active reveal animation.
 */
export function evaluateScrollRevealTransition(
  prevState: ScrollRevealPositionState | undefined,
  itemTop: number,
  itemBottom: number,
  viewportTop: number,
  viewportBottom: number,
): { nextState: ScrollRevealPositionState; trigger: "top" | "bottom" | null } {
  const isCompletelyAbove = itemBottom <= viewportTop - OFFSCREEN_HYSTERESIS_PX;
  const isCompletelyBelow = itemTop >= viewportBottom + OFFSCREEN_HYSTERESIS_PX;

  // Never interrupt an active reveal animation — its own transform can momentarily
  // shift its visual bounding box near the viewport edge.
  if (prevState === "animating") {
    return { nextState: "animating", trigger: null };
  }

  if (isCompletelyAbove) {
    return { nextState: "above", trigger: null };
  }
  if (isCompletelyBelow) {
    return { nextState: "below", trigger: null };
  }

  // Initial scan: items already in view stay immediately visible without animating.
  if (prevState === undefined) {
    return { nextState: "visible", trigger: null };
  }

  // Require clear entry past the viewport edge before revealing.
  const hasEnteredClearly =
    itemBottom > viewportTop + ENTER_THRESHOLD_PX &&
    itemTop < viewportBottom - ENTER_THRESHOLD_PX;

  if (!hasEnteredClearly) {
    return { nextState: prevState, trigger: null };
  }

  if (prevState === "below") {
    return { nextState: "animating", trigger: "bottom" };
  }
  if (prevState === "above") {
    return { nextState: "animating", trigger: "top" };
  }

  return { nextState: "visible", trigger: null };
}

let scrollRevealInstalled = false;

export function installGlobalScrollReveal(): void {
  if (scrollRevealInstalled) return;
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof MutationObserver === "undefined"
  ) {
    return;
  }
  scrollRevealInstalled = true;

  let reducedMotion = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  try {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    mq?.addEventListener?.("change", (ev) => {
      reducedMotion = ev.matches;
    });
  } catch {
    /* ignore restricted matchMedia */
  }

  const activeAnimations = new WeakMap<HTMLElement, Animation>();

  const cancelAllActive = () => {
    document.querySelectorAll<HTMLElement>("[data-scroll-revealing]").forEach((el) => {
      const anim = activeAnimations.get(el);
      if (anim) {
        anim.cancel();
        activeAnimations.delete(el);
      }
      el.removeAttribute("data-scroll-revealing");
    });
  };

  onScrollRevealChanged((enabled) => {
    if (!enabled) cancelAllActive();
  });

  const isEligibleElement = (el: HTMLElement, container: HTMLElement | null): boolean => {
    if (el.hasAttribute("data-no-scroll-reveal")) return false;
    if (el.closest("[data-no-scroll-reveal]")) return false;

    const explicit = el.hasAttribute("data-scroll-reveal");
    if (!explicit) {
      const tag = el.tagName;
      if (tag === "BUTTON" || tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
        return false;
      }
      const parentCard = el.parentElement?.closest(
        "[data-scroll-reveal], .settings-disclosure, main .rounded-2xl.bg-card, main article",
      );
      if (parentCard && (!container || container.contains(parentCard))) {
        return false;
      }
    }

    if (container === null && el.closest(ROOT_SELECTOR)) {
      return false;
    }

    const style = window.getComputedStyle(el);
    if (style.position === "fixed" || style.position === "sticky") return false;

    return true;
  };

  const createScope = (rootEl: HTMLElement | null) => {
    const tracked = new Set<HTMLElement>();
    const states = new WeakMap<HTMLElement, ScrollRevealPositionState>();

    const getViewportBounds = () => {
      if (rootEl) {
        const rect = rootEl.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, height: rect.height };
      }
      return { top: 0, bottom: window.innerHeight, height: window.innerHeight };
    };

    const runRevealAnimation = (el: HTMLElement, direction: "top" | "bottom") => {
      if (document.documentElement?.dataset?.scrollReveal === "off" || reducedMotion) {
        states.set(el, "visible");
        return;
      }
      if (typeof el.animate !== "function") {
        states.set(el, "visible");
        return;
      }

      const prevAnim = activeAnimations.get(el);
      if (prevAnim) {
        prevAnim.cancel();
        activeAnimations.delete(el);
      }

      const offsetY = direction === "bottom" ? 14 : -14;
      el.dataset.scrollRevealing = direction;

      // Use Web Animations API instead of toggling CSS classes so we NEVER
      // re-trigger existing CSS mount animations (.settings-disclosure, .animate-card-stack-in)
      // when the scroll reveal completes.
      const anim = el.animate(
        [
          {
            opacity: 0.12,
            transform: `translate3d(0, ${offsetY}px, 0) scale(0.82)`,
          },
          {
            opacity: 1,
            transform: "translate3d(0, 0, 0) scale(1)",
          },
        ],
        {
          duration: REVEAL_DURATION_MS,
          easing: REVEAL_EASING,
        },
      );

      activeAnimations.set(el, anim);

      const settle = () => {
        if (activeAnimations.get(el) === anim) {
          activeAnimations.delete(el);
          el.removeAttribute("data-scroll-revealing");
          states.set(el, "visible");
        }
      };

      anim.onfinish = settle;
      anim.oncancel = settle;
    };

    const checkAll = () => {
      if (tracked.size === 0) return;

      const enabled = document.documentElement?.dataset?.scrollReveal !== "off" && !reducedMotion;
      const bounds = getViewportBounds();
      if (bounds.height <= 0) return;

      const toRemove: HTMLElement[] = [];
      const pendingReveals: Array<{ el: HTMLElement; trigger: "top" | "bottom" }> = [];

      // Pass 1: Pure DOM reads (avoid interleaving reads and writes / forced reflows)
      for (const el of tracked) {
        if (!el.isConnected) {
          toRemove.push(el);
          continue;
        }

        // Ignore hidden/display:none elements (e.g. inactive keep-alive tabs).
        // Fixed and sticky elements are already excluded in isEligibleElement,
        // so we avoid calling getComputedStyle() on every scroll frame.
        if (el.offsetParent === null) {
          continue;
        }

        const prevState = states.get(el);
        if (prevState === "animating") {
          continue;
        }

        const rect = el.getBoundingClientRect();
        if (rect.height <= 0 || rect.width <= 0) continue;

        // Skip oversized expanded containers (e.g. a huge open accordion)
        if (rect.height > bounds.height * 0.85) {
          states.set(el, "visible");
          continue;
        }

        const { nextState, trigger } = evaluateScrollRevealTransition(
          prevState,
          rect.top,
          rect.bottom,
          bounds.top,
          bounds.bottom,
        );

        states.set(el, nextState);

        if (trigger && enabled) {
          pendingReveals.push({ el, trigger });
        } else if (trigger && !enabled) {
          states.set(el, "visible");
        }
      }

      // Pass 2: DOM writes & animations
      for (const el of toRemove) {
        tracked.delete(el);
      }
      for (const { el, trigger } of pendingReveals) {
        runRevealAnimation(el, trigger);
      }
    };

    // Leading-edge + trailing rAF scroll throttle:
    // fires synchronously on the very first scroll event in a frame (zero 1-frame flash)
    // and coalesces rapid events to at most one check per frame.
    let frameLocked = false;
    let needsTrailingCheck = false;

    const handleScroll = () => {
      if (!frameLocked) {
        frameLocked = true;
        checkAll();
        window.requestAnimationFrame(() => {
          frameLocked = false;
          if (needsTrailingCheck) {
            needsTrailingCheck = false;
            checkAll();
          }
        });
      } else {
        needsTrailingCheck = true;
      }
    };

    const scrollTarget: EventTarget = rootEl ?? window;
    scrollTarget.addEventListener("scroll", handleScroll, { passive: true });
    if (!rootEl) {
      window.addEventListener("resize", handleScroll, { passive: true });
      window.addEventListener(
        "hashchange",
        () => {
          window.requestAnimationFrame(() => checkAll());
        },
        { passive: true },
      );
    }

    const observeElement = (
      el: HTMLElement,
      cachedBounds?: { top: number; bottom: number; height: number },
    ) => {
      if (tracked.has(el)) return;
      if (!isEligibleElement(el, rootEl)) return;
      tracked.add(el);

      // Snapshot initial position without triggering an animation
      if (el.offsetParent !== null) {
        const bounds = cachedBounds ?? getViewportBounds();
        const rect = el.getBoundingClientRect();
        if (rect.height > 0 && bounds.height > 0) {
          const { nextState } = evaluateScrollRevealTransition(
            undefined,
            rect.top,
            rect.bottom,
            bounds.top,
            bounds.bottom,
          );
          states.set(el, nextState);
        }
      }
    };

    return { observeElement, checkAll, getViewportBounds };
  };

  const windowScope = createScope(null);
  const containerScopes = new WeakMap<HTMLElement, ReturnType<typeof createScope>>();

  const getOrCreateContainerScope = (container: HTMLElement) => {
    let scope = containerScopes.get(container);
    if (!scope) {
      scope = createScope(container);
      containerScopes.set(container, scope);
    }
    return scope;
  };

  const scanSubtree = (rootNode: ParentNode) => {
    const containers: HTMLElement[] = [];
    if (rootNode instanceof HTMLElement && rootNode.matches(ROOT_SELECTOR)) {
      containers.push(rootNode);
    }
    rootNode.querySelectorAll?.(ROOT_SELECTOR).forEach((node) => {
      if (node instanceof HTMLElement) containers.push(node);
    });

    for (const container of containers) {
      const scope = getOrCreateContainerScope(container);
      const bounds = scope.getViewportBounds();
      container.querySelectorAll("[data-scroll-reveal]").forEach((child) => {
        if (child instanceof HTMLElement) scope.observeElement(child, bounds);
      });
    }

    if (rootNode instanceof HTMLElement) {
      const nearestRoot = rootNode.closest(ROOT_SELECTOR);
      if (nearestRoot instanceof HTMLElement) {
        const scope = getOrCreateContainerScope(nearestRoot);
        const bounds = scope.getViewportBounds();
        if (rootNode.matches("[data-scroll-reveal]")) scope.observeElement(rootNode, bounds);
        rootNode.querySelectorAll("[data-scroll-reveal]").forEach((child) => {
          if (child instanceof HTMLElement) scope.observeElement(child, bounds);
        });
        return;
      }

      const winBounds = windowScope.getViewportBounds();
      if (rootNode.matches(TARGET_SELECTOR)) {
        windowScope.observeElement(rootNode, winBounds);
      }
      rootNode.querySelectorAll?.(TARGET_SELECTOR).forEach((node) => {
        if (node instanceof HTMLElement) windowScope.observeElement(node, winBounds);
      });
      return;
    }

    const winBounds = windowScope.getViewportBounds();
    rootNode.querySelectorAll?.(TARGET_SELECTOR).forEach((node) => {
      if (node instanceof HTMLElement) windowScope.observeElement(node, winBounds);
    });
  };

  scanSubtree(document);

  let pendingNodes: HTMLElement[] = [];
  let scanRaf: number | null = null;
  const flushScan = () => {
    scanRaf = null;
    const nodes = pendingNodes;
    pendingNodes = [];
    for (const node of nodes) {
      if (node.isConnected) scanSubtree(node);
    }
  };

  const mutationObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const added of mutation.addedNodes) {
        if (added instanceof HTMLElement) {
          pendingNodes.push(added);
        }
      }
    }
    if (pendingNodes.length > 0 && scanRaf === null) {
      scanRaf = window.requestAnimationFrame(flushScan);
    }
  });

  if (document.body) {
    mutationObserver.observe(document.body, { childList: true, subtree: true });
  }
}
