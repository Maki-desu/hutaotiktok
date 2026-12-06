const STORAGE_KEY = "hutaotik-scroll-reveal";
const CHANGE_EVENT = "hutaotik:scroll-reveal-changed";

export const SCROLL_REVEAL_FROM_BOTTOM_CLASS = "scroll-reveal-from-bottom";
export const SCROLL_REVEAL_FROM_TOP_CLASS = "scroll-reveal-from-top";

const TARGET_SELECTOR = [
  "[data-scroll-reveal]",
  ".settings-disclosure",
  "main .rounded-2xl.bg-card",
  "main .rounded-xl.border",
  "main article",
].join(", ");

const ROOT_SELECTOR = "[data-scroll-reveal-root]";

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

let scrollRevealInstalled = false;

export function installGlobalScrollReveal(): void {
  if (scrollRevealInstalled) return;
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof IntersectionObserver === "undefined" ||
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

  const cleanupTimers = new WeakMap<HTMLElement, number>();
  const clearRevealClasses = (el: HTMLElement) => {
    el.classList.remove(SCROLL_REVEAL_FROM_BOTTOM_CLASS, SCROLL_REVEAL_FROM_TOP_CLASS);
    const timer = cleanupTimers.get(el);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      cleanupTimers.delete(el);
    }
  };

  const triggerReveal = (el: HTMLElement, direction: "top" | "bottom") => {
    if (document.documentElement?.dataset?.scrollReveal === "off") return;
    if (reducedMotion) return;
    if (el.hasAttribute("data-no-scroll-reveal")) return;

    const rect = el.getBoundingClientRect();
    if (rect.height > window.innerHeight * 0.85) return;

    const nextClass =
      direction === "top" ? SCROLL_REVEAL_FROM_TOP_CLASS : SCROLL_REVEAL_FROM_BOTTOM_CLASS;

    const alreadyHadClass =
      el.classList.contains(SCROLL_REVEAL_FROM_BOTTOM_CLASS) ||
      el.classList.contains(SCROLL_REVEAL_FROM_TOP_CLASS);
    clearRevealClasses(el);
    if (alreadyHadClass) {
      // Force restart only if re-triggering while a previous reveal class was still attached
      void el.offsetWidth;
    }

    el.classList.add(nextClass);
    const onDone = () => clearRevealClasses(el);
    el.addEventListener("animationend", onDone, { once: true });
    cleanupTimers.set(el, window.setTimeout(onDone, 520));
  };

  const isEligibleElement = (el: HTMLElement, container: HTMLElement | null): boolean => {
    if (el.hasAttribute("data-no-scroll-reveal")) return false;
    if (el.closest("[data-no-scroll-reveal]")) return false;

    // Avoid nesting scroll reveals inside another non-root revealed card
    const explicit = el.hasAttribute("data-scroll-reveal");
    if (!explicit) {
      const parentCard = el.parentElement?.closest("[data-scroll-reveal], .settings-disclosure, main .rounded-2xl.bg-card");
      if (parentCard && (!container || container.contains(parentCard))) {
        return false;
      }
    }

    if (container === null) {
      // Skip elements living inside a dedicated inner scroll-reveal container
      if (el.closest(ROOT_SELECTOR)) return false;
    }

    const style = window.getComputedStyle(el);
    if (style.position === "fixed" || style.position === "sticky") return false;

    // Skip giant wrapper panels taller than 88% of viewport unless explicitly opted in
    if (!explicit) {
      const rect = el.getBoundingClientRect();
      if (rect.height > window.innerHeight * 0.88) return false;
    }

    return true;
  };

  const createScopedObserver = (rootEl: HTMLElement | null) => {
    const observed = new WeakSet<HTMLElement>();
    const offscreen = new WeakSet<HTMLElement>();

    const observer = new IntersectionObserver(
      (entries) => {
        const rootTop = rootEl ? rootEl.getBoundingClientRect().top : 0;
        const rootBottom = rootEl ? rootEl.getBoundingClientRect().bottom : window.innerHeight;

        for (const entry of entries) {
          const target = entry.target;
          if (!(target instanceof HTMLElement)) continue;

          // Ignore hidden/display:none elements (e.g. inactive keep-alive tabs)
          if (target.offsetParent === null && window.getComputedStyle(target).position !== "fixed") {
            continue;
          }

          if (!entry.isIntersecting) {
            offscreen.add(target);
            clearRevealClasses(target);
            continue;
          }

          if (offscreen.has(target)) {
            offscreen.delete(target);
            const rect = entry.boundingClientRect;
            const direction = resolveScrollRevealDirection(
              rect.top,
              rect.bottom,
              rootTop,
              rootBottom,
            );
            triggerReveal(target, direction);
          }
        }
      },
      {
        root: rootEl,
        threshold: 0.03,
        rootMargin: "0px 0px -4px 0px",
      },
    );

    const observeElement = (el: HTMLElement) => {
      if (observed.has(el)) return;
      if (!isEligibleElement(el, rootEl)) return;
      observed.add(el);
      observer.observe(el);
    };

    return { observer, observeElement };
  };

  const windowScope = createScopedObserver(null);
  const containerScopes = new WeakMap<HTMLElement, ReturnType<typeof createScopedObserver>>();

  const getOrCreateContainerScope = (container: HTMLElement) => {
    let scope = containerScopes.get(container);
    if (!scope) {
      scope = createScopedObserver(container);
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
      container.querySelectorAll("[data-scroll-reveal]").forEach((child) => {
        if (child instanceof HTMLElement) scope.observeElement(child);
      });
    }

    if (rootNode instanceof HTMLElement) {
      const nearestRoot = rootNode.closest(ROOT_SELECTOR);
      if (nearestRoot instanceof HTMLElement) {
        const scope = getOrCreateContainerScope(nearestRoot);
        if (rootNode.matches("[data-scroll-reveal]")) scope.observeElement(rootNode);
        rootNode.querySelectorAll("[data-scroll-reveal]").forEach((child) => {
          if (child instanceof HTMLElement) scope.observeElement(child);
        });
        return;
      }

      if (rootNode.matches(TARGET_SELECTOR)) {
        windowScope.observeElement(rootNode);
      }
    }

    rootNode.querySelectorAll?.(TARGET_SELECTOR).forEach((node) => {
      if (node instanceof HTMLElement) windowScope.observeElement(node);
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
