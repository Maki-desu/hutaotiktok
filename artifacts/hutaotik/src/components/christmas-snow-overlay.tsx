import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import type { SnowIntensity } from "@/lib/seasonal-theme";

interface SnowParticle {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  driftX: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  rotation: number;
  spin: number;
  opacity: number;
  isCrystal: boolean;
  tintCool: boolean;
}

const INTENSITY_CONFIG: Record<
  SnowIntensity,
  { areaPerFlake: number; minCount: number; maxCount: number; speedScale: number; crystalRatio: number }
> = {
  gentle: {
    areaPerFlake: 28000,
    minCount: 16,
    maxCount: 44,
    speedScale: 0.65,
    crystalRatio: 0.28,
  },
  normal: {
    areaPerFlake: 17500,
    minCount: 28,
    maxCount: 74,
    speedScale: 1,
    crystalRatio: 0.34,
  },
  heavy: {
    areaPerFlake: 11000,
    minCount: 44,
    maxCount: 112,
    speedScale: 1.38,
    crystalRatio: 0.38,
  },
};

function createParticle(
  width: number,
  height: number,
  intensity: SnowIntensity,
  scatterY: boolean,
): SnowParticle {
  const cfg = INTENSITY_CONFIG[intensity];
  const isCrystal = Math.random() < cfg.crystalRatio;
  const radius = isCrystal
    ? 2.8 + Math.random() * 3.4
    : 1.2 + Math.random() * 2.5;
  const depthFactor = isCrystal ? 0.65 + (radius / 6.2) * 0.55 : 0.45 + (radius / 3.7) * 0.85;
  return {
    x: Math.random() * Math.max(width, 1),
    y: scatterY ? Math.random() * Math.max(height, 1) : -10 - Math.random() * 24,
    radius,
    speedY: (22 + Math.random() * 36) * depthFactor * cfg.speedScale,
    driftX: (-6 + Math.random() * 14) * cfg.speedScale,
    swayAmp: 8 + Math.random() * 18,
    swayFreq: 0.45 + Math.random() * 0.85,
    swayPhase: Math.random() * Math.PI * 2,
    rotation: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 0.9,
    opacity: isCrystal ? 0.42 + Math.random() * 0.36 : 0.34 + Math.random() * 0.42,
    isCrystal,
    tintCool: Math.random() < 0.42,
  };
}

function drawCrystal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rotation: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.8, r * 0.2);
  ctx.lineCap = "round";

  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r);
    const branchY = -r * 0.58;
    const branchLen = r * 0.34;
    ctx.moveTo(0, branchY);
    ctx.lineTo(-branchLen * 0.72, branchY - branchLen * 0.58);
    ctx.moveTo(0, branchY);
    ctx.lineTo(branchLen * 0.72, branchY - branchLen * 0.58);
    ctx.stroke();
  }
  ctx.restore();
}

export function ChristmasSnowCanvas({
  active,
  intensity = "normal",
  scoped = false,
  className,
}: {
  active: boolean;
  intensity?: SnowIntensity;
  scoped?: boolean;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !active) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let particles: SnowParticle[] = [];
    let rafId: number | null = null;
    let lastTime = 0;
    let elapsed = 0;
    let disposed = false;

    const calcTargetCount = (w: number, h: number): number => {
      const cfg = INTENSITY_CONFIG[intensity];
      const raw = Math.round((w * h) / cfg.areaPerFlake);
      const minC = scoped ? Math.max(10, Math.round(cfg.minCount * 0.45)) : cfg.minCount;
      const maxC = scoped ? Math.max(24, Math.round(cfg.maxCount * 0.55)) : cfg.maxCount;
      return Math.min(maxC, Math.max(minC, raw));
    };

    const resize = () => {
      const rect = scoped
        ? canvas.parentElement?.getBoundingClientRect() ?? canvas.getBoundingClientRect()
        : { width: window.innerWidth, height: window.innerHeight };
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const target = calcTargetCount(width, height);
      if (particles.length === 0) {
        particles = Array.from({ length: target }, () =>
          createParticle(width, height, intensity, true),
        );
      } else if (particles.length < target) {
        const extra = target - particles.length;
        for (let i = 0; i < extra; i++) {
          particles.push(createParticle(width, height, intensity, true));
        }
      } else if (particles.length > target) {
        particles.length = target;
      }
    };

    const renderFrame = (dt: number) => {
      elapsed += dt;
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (dt > 0) {
          p.y += p.speedY * dt;
          p.x += (p.driftX + Math.sin(elapsed * p.swayFreq + p.swayPhase) * p.swayAmp) * dt;
          p.rotation += p.spin * dt;

          if (p.y > height + p.radius * 2 + 4) {
            particles[i] = createParticle(width, height, intensity, false);
            continue;
          }
          if (p.x < -20) p.x = width + 18;
          else if (p.x > width + 20) p.x = -18;
        }

        const color = p.tintCool
          ? `rgba(212, 238, 255, ${p.opacity.toFixed(3)})`
          : `rgba(255, 255, 255, ${p.opacity.toFixed(3)})`;

        if (p.isCrystal) {
          drawCrystal(ctx, p.x, p.y, p.radius, p.rotation, color);
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
        }
      }
    };

    const loop = (now: number) => {
      if (disposed) return;
      if (document.hidden) {
        rafId = null;
        return;
      }
      if (!lastTime) lastTime = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      renderFrame(dt);
      rafId = window.requestAnimationFrame(loop);
    };

    const startLoop = () => {
      if (reducedMotion || disposed || document.hidden || rafId !== null) return;
      lastTime = 0;
      rafId = window.requestAnimationFrame(loop);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else {
        startLoop();
      }
    };

    resize();
    renderFrame(0);
    if (!reducedMotion) {
      startLoop();
    }

    const resizeObserver =
      scoped && typeof ResizeObserver !== "undefined" && canvas.parentElement
        ? new ResizeObserver(() => {
            resize();
            renderFrame(0);
          })
        : null;

    if (resizeObserver && canvas.parentElement) {
      resizeObserver.observe(canvas.parentElement);
    } else {
      window.addEventListener("resize", resize);
    }
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      disposed = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
      } else {
        window.removeEventListener("resize", resize);
      }
      document.removeEventListener("visibilitychange", handleVisibility);
      ctx.clearRect(0, 0, width, height);
    };
  }, [active, intensity, scoped]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="christmas-snow-canvas"
      className={cn(
        scoped ? "absolute inset-0" : "fixed inset-0",
        "pointer-events-none select-none transition-opacity duration-500",
        active ? "opacity-100" : "opacity-0",
        className,
      )}
    />
  );
}

/**
 * Subtle frosted top hairline and delicate festive micro-garland overlay.
 * Uses zero layout height so it never pushes sticky headers downward.
 */
export function FestiveTrim({
  active,
  className,
}: {
  active: boolean;
  className?: string;
}) {
  if (!active) return null;

  return (
    <div
      aria-hidden="true"
      data-testid="christmas-festive-trim"
      className={cn(
        "pointer-events-none absolute inset-x-0 top-0 z-30 h-3 overflow-hidden",
        className,
      )}
    >
      {/* Frosted ice shimmer along the upper edge */}
      <div
        className="h-[2px] w-full"
        style={{
          background:
            "linear-gradient(90deg, rgba(16,185,129,0.55) 0%, rgba(224,242,254,0.85) 22%, rgba(239,68,68,0.6) 44%, rgba(251,191,36,0.75) 62%, rgba(224,242,254,0.85) 82%, rgba(16,185,129,0.55) 100%)",
          boxShadow: "0 1px 10px rgba(186,230,253,0.45)",
        }}
      />
      {/* Delicate scalloped fairy lights / evergreen dots */}
      <svg
        viewBox="0 0 360 12"
        preserveAspectRatio="none"
        className="h-[10px] w-full opacity-85"
      >
        <path
          d="M0,1 Q30,7 60,1 T120,1 T180,1 T240,1 T300,1 T360,1"
          fill="none"
          stroke="rgba(16,185,129,0.38)"
          strokeWidth="0.9"
        />
        <circle cx="30" cy="4.2" r="1.4" fill="#fbbf24" opacity="0.9" />
        <circle cx="90" cy="4.2" r="1.3" fill="#ef4444" opacity="0.85" />
        <circle cx="150" cy="4.2" r="1.4" fill="#e0f2fe" opacity="0.92" />
        <circle cx="210" cy="4.2" r="1.3" fill="#10b981" opacity="0.88" />
        <circle cx="270" cy="4.2" r="1.4" fill="#fbbf24" opacity="0.9" />
        <circle cx="330" cy="4.2" r="1.3" fill="#ef4444" opacity="0.85" />
      </svg>
    </div>
  );
}
