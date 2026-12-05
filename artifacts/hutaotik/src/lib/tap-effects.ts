export const TAP_EFFECT_IDS = [
  "ember",
  "azure",
  "butterfly",
  "sakura",
  "sparkles",
  "ripple",
  "off",
] as const;

export type TapEffectId = (typeof TAP_EFFECT_IDS)[number];

export interface TapEffectOption {
  id: TapEffectId;
  name: string;
  subtitle: string;
}

export const TAP_EFFECT_OPTIONS: readonly TapEffectOption[] = [
  { id: "ember", name: "Ember Sparks", subtitle: "Glowing sparks & ring" },
  { id: "azure", name: "Azure Wave", subtitle: "Electric blue glow & drops" },
  { id: "butterfly", name: "Butterflies", subtitle: "Crimson spirit flutter" },
  { id: "sakura", name: "Sakura", subtitle: "Drifting blossom petals" },
  { id: "sparkles", name: "Sparkles", subtitle: "Starlight twinkle burst" },
  { id: "ripple", name: "Ripple", subtitle: "Clean glass shockwave" },
  { id: "off", name: "Off", subtitle: "No tap bursts" },
] as const;

export const DEFAULT_TAP_EFFECT: TapEffectId = "ember";
export const TAP_EFFECT_STORAGE_KEY = "hutaotik-tap-effect-v1";
export const TAP_EFFECT_CHANGED_EVENT = "hutaotik:tap-effect-changed";

export interface TapParticleSpec {
  dx: number;
  dy: number;
  rotateDeg: number;
  scale: number;
  delayMs: number;
  color: string;
  shape: "spark" | "droplet" | "butterfly" | "petal" | "star";
}

export function isTapEffectId(value: unknown): value is TapEffectId {
  return (
    typeof value === "string" &&
    (TAP_EFFECT_IDS as readonly string[]).includes(value)
  );
}

export function getTapEffectOption(id: string | null | undefined): TapEffectOption {
  return (
    TAP_EFFECT_OPTIONS.find((item) => item.id === id) ?? TAP_EFFECT_OPTIONS[0]
  );
}

export function loadTapEffect(): TapEffectId {
  try {
    const raw = localStorage.getItem(TAP_EFFECT_STORAGE_KEY);
    return isTapEffectId(raw) ? raw : DEFAULT_TAP_EFFECT;
  } catch {
    return DEFAULT_TAP_EFFECT;
  }
}

export function applyTapEffect(id: TapEffectId): void {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.tapEffect = id;
  }
}

export function saveTapEffect(id: TapEffectId): TapEffectOption {
  const normalized: TapEffectId = isTapEffectId(id) ? id : DEFAULT_TAP_EFFECT;
  applyTapEffect(normalized);
  try {
    localStorage.setItem(TAP_EFFECT_STORAGE_KEY, normalized);
  } catch {
    /* ignore storage quota errors */
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(
        new CustomEvent<TapEffectId>(TAP_EFFECT_CHANGED_EVENT, { detail: normalized }),
      );
    } catch {
      window.dispatchEvent(new Event(TAP_EFFECT_CHANGED_EVENT));
    }
  }
  return getTapEffectOption(normalized);
}

export function onTapEffectChanged(
  listener: (id: TapEffectId) => void,
): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  const handler = (event: Event) => {
    if (event instanceof CustomEvent && isTapEffectId(event.detail)) {
      listener(event.detail);
    } else {
      listener(loadTapEffect());
    }
  };
  window.addEventListener(TAP_EFFECT_CHANGED_EVENT, handler);
  return () => window.removeEventListener(TAP_EFFECT_CHANGED_EVENT, handler);
}

const PALETTES: Record<Exclude<TapEffectId, "off" | "ripple">, readonly string[]> = {
  ember: [
    "hsl(var(--primary))",
    "#fb923c",
    "#fbbf24",
    "#f97316",
    "#fde047",
  ],
  azure: [
    "#38bdf8",
    "#0ea5e9",
    "#60a5fa",
    "#7dd3fc",
    "#bae6fd",
  ],
  butterfly: [
    "#f97316",
    "#ef4444",
    "#fb7185",
    "#fbbf24",
    "#ff5a1f",
  ],
  sakura: [
    "#f9a8d4",
    "#f472b6",
    "#fbcfe8",
    "#fda4af",
    "#fff1f2",
  ],
  sparkles: [
    "#fde047",
    "#93c5fd",
    "#f9a8d4",
    "#ffffff",
    "hsl(var(--primary))",
  ],
};

function shapeForEffect(effect: Exclude<TapEffectId, "off" | "ripple">): TapParticleSpec["shape"] {
  if (effect === "butterfly") return "butterfly";
  if (effect === "sakura") return "petal";
  if (effect === "sparkles") return "star";
  if (effect === "azure") return "droplet";
  return "spark";
}

/**
 * Pure deterministic/seeded particle layout generator for tap bursts.
 * Lite mode cuts particle counts to keep lower-end devices locked at 60fps.
 */
export function buildTapBurstParticles(
  effect: TapEffectId,
  liteMode: boolean,
  seed = 0,
): TapParticleSpec[] {
  if (effect === "off" || effect === "ripple") return [];

  const count =
    effect === "butterfly"
      ? liteMode
        ? 3
        : 5
      : liteMode
        ? 4
        : 7;

  const palette = PALETTES[effect];
  const shape = shapeForEffect(effect);

  const particles: TapParticleSpec[] = [];
  const baseAngleOffset = ((seed * 37) % 360) * (Math.PI / 180);

  for (let i = 0; i < count; i += 1) {
    const jitter = (((seed + i * 19) % 17) - 8) * 0.04;
    const angle = baseAngleOffset + (i / count) * Math.PI * 2 + jitter;
    const baseDist =
      effect === "butterfly" ? 42 : effect === "sakura" ? 38 : 35;
    const dist = baseDist + ((seed + i * 13) % 18);
    // Butterflies & sakura gently float slightly upward
    const liftY = effect === "butterfly" ? -14 : effect === "sakura" ? -6 : 0;

    const dx = Math.round(Math.cos(angle) * dist);
    const dy = Math.round(Math.sin(angle) * dist + liftY);
    const rotateDeg =
      effect === "butterfly" || effect === "azure"
        ? Math.round((Math.atan2(dy, dx) * 180) / Math.PI + 90)
        : Math.round(((seed + i * 53) % 180) - 90);
    const scale = Number((0.78 + (((seed + i * 7) % 5) * 0.1)).toFixed(2));
    const delayMs = (i % 3) * 18;
    const color = palette[(seed + i) % palette.length];

    particles.push({ dx, dy, rotateDeg, scale, delayMs, color, shape });
  }

  return particles;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function createShapeSvg(shape: TapParticleSpec["shape"], color: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", color);

  const path = document.createElementNS(SVG_NS, "path");
  if (shape === "butterfly") {
    path.setAttribute(
      "d",
      "M12 11C10 6 4 4 2.5 8.5C1.5 11.5 5 13.5 8.5 13C5.5 14.5 4.5 18 7.5 19.5C9.5 20.5 11.5 18 12 15.5C12.5 18 14.5 20.5 16.5 19.5C19.5 18 18.5 14.5 15.5 13C19 13.5 22.5 11.5 21.5 8.5C20 4 14 6 12 11Z",
    );
  } else if (shape === "petal") {
    path.setAttribute(
      "d",
      "M12 2C8 5.5 5.5 10 7 15C8 18.2 10.2 20.5 12 22C13.8 20.5 16 18.2 17 15C18.5 10 16 5.5 12 2ZM12 6C13.2 8.2 13.5 11 12 14C10.5 11 10.8 8.2 12 6Z",
    );
  } else if (shape === "star") {
    path.setAttribute(
      "d",
      "M12 1.5L14.4 9.6L22.5 12L14.4 14.4L12 22.5L9.6 14.4L1.5 12L9.6 9.6L12 1.5Z",
    );
  } else if (shape === "droplet") {
    // Hydro water droplet / azure crystal
    path.setAttribute(
      "d",
      "M12 2.2C12 2.2 5.5 10.1 5.5 14.8C5.5 18.5 8.4 21.5 12 21.5C15.6 21.5 18.5 18.5 18.5 14.8C18.5 10.1 12 2.2 12 2.2Z",
    );
  } else {
    // Ember diamond spark
    path.setAttribute("d", "M12 2L16.2 12L12 22L7.8 12L12 2Z");
  }
  svg.appendChild(path);
  return svg;
}

const LAYER_ID = "hutaotik-tap-effects-layer";
const BURST_CONTAINER_CLASS = "tap-fx-bursts";
const MAX_ACTIVE_BURSTS = 6;
const MIN_BURST_INTERVAL_MS = 45;

let tapEffectsInstalled = false;
let burstSeed = 1;
let lastBurstAt = 0;

function getOrCreateLayer(): HTMLDivElement | null {
  if (typeof document === "undefined" || !document.body) return null;
  let layer = document.getElementById(LAYER_ID) as HTMLDivElement | null;
  if (!layer) {
    layer = document.createElement("div");
    layer.id = LAYER_ID;
    layer.setAttribute("aria-hidden", "true");
    layer.className = "tap-fx-layer";
    document.body.appendChild(layer);
  }
  return layer;
}

function getOrCreateSubContainer(className: string): HTMLDivElement | null {
  const layer = getOrCreateLayer();
  if (!layer) return null;
  let container = layer.querySelector(`.${className}`) as HTMLDivElement | null;
  if (!container) {
    container = document.createElement("div");
    container.className = className;
    layer.appendChild(container);
  }
  return container;
}

function getActiveEffect(): TapEffectId {
  const attr = document.documentElement?.dataset?.tapEffect;
  return isTapEffectId(attr) ? attr : loadTapEffect();
}

export function spawnTapEffectAt(
  x: number,
  y: number,
  overrideEffect?: TapEffectId,
): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;

  const effect = overrideEffect ?? getActiveEffect();
  if (!isTapEffectId(effect) || effect === "off") return;

  const burstsContainer = getOrCreateSubContainer(BURST_CONTAINER_CLASS);
  if (!burstsContainer) return;

  // Enforce strict active burst cap for smooth mobile performance
  while (burstsContainer.childElementCount >= MAX_ACTIVE_BURSTS) {
    burstsContainer.firstElementChild?.remove();
  }

  const liteMode = document.documentElement?.dataset?.effectivePerformance === "lite";
  const burst = document.createElement("div");
  burst.className = `tap-fx-burst tap-fx-burst--${effect}`;
  burst.dataset.tapFx = effect;
  burst.style.left = `${Math.round(x)}px`;
  burst.style.top = `${Math.round(y)}px`;

  // Expanding tactile ring
  const ring = document.createElement("span");
  ring.className = "tap-fx-ring";
  burst.appendChild(ring);

  if (effect === "ripple") {
    const ring2 = document.createElement("span");
    ring2.className = "tap-fx-ring tap-fx-ring--outer";
    burst.appendChild(ring2);
  }

  const particles = buildTapBurstParticles(effect, liteMode, burstSeed++);
  for (const spec of particles) {
    const node = document.createElement("span");
    node.className = `tap-fx-particle tap-fx-particle--${spec.shape}`;
    node.style.setProperty("--fx-x", `${spec.dx}px`);
    node.style.setProperty("--fx-y", `${spec.dy}px`);
    node.style.setProperty("--fx-rot", `${spec.rotateDeg}deg`);
    node.style.setProperty("--fx-scale", String(spec.scale));
    node.style.animationDelay = `${spec.delayMs}ms`;
    node.appendChild(createShapeSvg(spec.shape, spec.color));
    burst.appendChild(node);
  }

  burstsContainer.appendChild(burst);

  const lifetimeMs = effect === "butterfly" || effect === "sakura" ? 760 : 620;
  window.setTimeout(() => {
    burst.remove();
  }, lifetimeMs);
}

/**
 * Installs a single passive global pointerdown listener that spawns
 * GPU-accelerated tap bursts on press (without drag trails).
 */
export function installGlobalTapEffects(): void {
  if (tapEffectsInstalled) return;
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof document.addEventListener !== "function"
  ) {
    return;
  }
  tapEffectsInstalled = true;
  applyTapEffect(loadTapEffect());

  document.addEventListener(
    "pointerdown",
    (event: PointerEvent) => {
      if (event.button > 0) return; // Ignore right/middle clicks

      if (
        event.target instanceof Element &&
        event.target.closest("[data-tap-effect-picker]")
      ) {
        return;
      }

      const now = performance.now();
      if (now - lastBurstAt < MIN_BURST_INTERVAL_MS) return;
      lastBurstAt = now;
      spawnTapEffectAt(event.clientX, event.clientY);
    },
    { passive: true, capture: true },
  );
}
