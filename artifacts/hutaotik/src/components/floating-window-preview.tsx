import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  extractSupportedVideoUrl,
  FLOATING_WINDOW_PREVIEW_EVENT,
  loadFloatingWindowPrefs,
  onFloatingWindowPrefsChanged,
  resolveFloatingWindowIconMeta,
  type FloatingWindowIconMeta,
  type FloatingWindowPrefs,
} from "@/lib/floating-window";
import { onCompanionCharacterChanged } from "@/lib/companion-character";
import { onCompanionBrandingChanged } from "@/lib/companion-branding";
import { onSimpleModeChanged } from "@/lib/simple-mode";
import {
  SHARE_FAST_LANE_PRESETS,
  ShareFastLaneSheet,
} from "@/components/share-fast-lane-sheet";
import { loadShareFastLanePrefs } from "@/lib/share-fast-lane";

interface BubblePos {
  side: "left" | "right";
  y: number;
}

const BUBBLE_SIZE = 56;
const AUTO_HIDE_DELAY_MS = 2400;

export function FloatingWindowPreviewHost() {
  const [open, setOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [prefs, setPrefs] = useState<FloatingWindowPrefs>(() =>
    loadFloatingWindowPrefs(),
  );
  const [tucked, setTucked] = useState(false);
  const [detectedUrl, setDetectedUrl] = useState<string>(
    SHARE_FAST_LANE_PRESETS.find((p) => p.id === "twitter")?.url ??
      SHARE_FAST_LANE_PRESETS[0].url,
  );
  const [iconMeta, setIconMeta] = useState<FloatingWindowIconMeta>(() =>
    resolveFloatingWindowIconMeta(),
  );
  const [pos, setPos] = useState<BubblePos>({ side: "right", y: 240 });
  const idleTimerRef = useRef<number | null>(null);
  const hoveredRef = useRef(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originY: number;
    moved: boolean;
    active: boolean;
    liveX: number | null;
    liveY: number | null;
  }>({
    startX: 0,
    startY: 0,
    originY: 240,
    moved: false,
    active: false,
    liveX: null,
    liveY: null,
  });
  const [dragCoords, setDragCoords] = useState<{ x: number; y: number } | null>(
    null,
  );

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const scheduleAutoHide = useCallback(
    (enabledOverride?: boolean) => {
      clearIdleTimer();
      const shouldAutoHide =
        typeof enabledOverride === "boolean"
          ? enabledOverride
          : prefs.autoHideToEdge;
      if (!shouldAutoHide || sheetOpen || hoveredRef.current || dragRef.current.active) {
        return;
      }
      idleTimerRef.current = window.setTimeout(() => {
        setTucked(true);
      }, AUTO_HIDE_DELAY_MS);
    },
    [clearIdleTimer, prefs.autoHideToEdge, sheetOpen],
  );

  const refreshIcon = useCallback(() => {
    setIconMeta(resolveFloatingWindowIconMeta());
  }, []);

  useEffect(() => {
    const unsubChar = onCompanionCharacterChanged(refreshIcon);
    const unsubBranding = onCompanionBrandingChanged(refreshIcon);
    const unsubSimpleMode = onSimpleModeChanged(refreshIcon);
    const unsubPrefs = onFloatingWindowPrefsChanged((next) => {
      setPrefs(next);
      if (!next.autoHideToEdge) {
        clearIdleTimer();
        setTucked(false);
      } else if (open) {
        scheduleAutoHide(true);
      }
    });
    const onPreview = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail;
      refreshIcon();
      setPrefs(loadFloatingWindowPrefs());
      if (typeof detail?.open === "boolean") {
        setOpen(detail.open);
        if (detail.open) setTucked(false);
      } else {
        setOpen((prev) => {
          const next = !prev;
          if (next) setTucked(false);
          return next;
        });
      }
    };
    window.addEventListener(FLOATING_WINDOW_PREVIEW_EVENT, onPreview);
    return () => {
      clearIdleTimer();
      unsubChar();
      unsubBranding();
      unsubSimpleMode();
      unsubPrefs();
      window.removeEventListener(FLOATING_WINDOW_PREVIEW_EVENT, onPreview);
    };
  }, [clearIdleTimer, open, refreshIcon, scheduleAutoHide]);

  useEffect(() => {
    if (!open) {
      clearIdleTimer();
      setTucked(false);
      return;
    }
    if (prefs.autoHideToEdge && !sheetOpen && !tucked) {
      scheduleAutoHide(true);
    } else if (!prefs.autoHideToEdge) {
      clearIdleTimer();
      setTucked(false);
    }
    return clearIdleTimer;
  }, [clearIdleTimer, open, prefs.autoHideToEdge, scheduleAutoHide, sheetOpen, tucked]);

  const handleActivate = useCallback(async () => {
    let urlToUse =
      SHARE_FAST_LANE_PRESETS.find((p) => p.id === "twitter")?.url ??
      SHARE_FAST_LANE_PRESETS[0].url;
    try {
      if (navigator.clipboard?.readText) {
        const clip = await navigator.clipboard.readText();
        const found = extractSupportedVideoUrl(clip);
        if (found) urlToUse = found.url;
      }
    } catch {
      /* clipboard permission denied — use X sample preset */
    }
    setDetectedUrl(urlToUse);
    setSheetOpen(true);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    clearIdleTimer();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originY: rect.top,
      moved: false,
      active: true,
      liveX: rect.left,
      liveY: rect.top,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (!dragRef.current.moved && Math.hypot(dx, dy) > 6) {
      dragRef.current.moved = true;
      setTucked(false);
    }
    if (dragRef.current.moved) {
      const nextX = Math.max(
        8,
        Math.min(window.innerWidth - BUBBLE_SIZE - 8, (dragRef.current.liveX ?? 0) + dx),
      );
      const nextY = Math.max(
        16,
        Math.min(window.innerHeight - BUBBLE_SIZE - 16, dragRef.current.originY + dy),
      );
      setDragCoords({ x: nextX, y: nextY });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    if (dragRef.current.moved) {
      const side = e.clientX < window.innerWidth / 2 ? "left" : "right";
      const nextY = Math.max(
        16,
        Math.min(
          window.innerHeight - BUBBLE_SIZE - 16,
          dragCoords?.y ?? pos.y,
        ),
      );
      const releasedNearOuterEdge =
        e.clientX <= 22 || e.clientX >= window.innerWidth - 22;
      setPos({ side, y: nextY });
      setDragCoords(null);
      if (releasedNearOuterEdge) {
        setTucked(true);
      } else {
        setTucked(false);
        scheduleAutoHide();
      }
    } else {
      setDragCoords(null);
      if (tucked) {
        setTucked(false);
        scheduleAutoHide();
      } else {
        void handleActivate();
      }
    }
  };

  const handlePointerEnter = () => {
    hoveredRef.current = true;
    clearIdleTimer();
    if (tucked) {
      setTucked(false);
    }
  };

  const handlePointerLeave = () => {
    hoveredRef.current = false;
    if (!dragRef.current.active) {
      scheduleAutoHide();
    }
  };

  const handleTuckNow = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    clearIdleTimer();
    setTucked(true);
  };

  if (!open || typeof document === "undefined") return null;

  const isDragging = Boolean(dragCoords);
  const tuckedTransform =
    !isDragging && tucked
      ? pos.side === "left"
        ? "translateX(-42%)"
        : "translateX(42%)"
      : "translateX(0)";

  const bubblePositionClasses = isDragging
    ? "fixed z-[60] touch-none select-none cursor-grabbing"
    : `fixed z-[60] touch-none select-none cursor-grab transition-all duration-300 ease-out ${
        pos.side === "left" ? "left-0 pl-2" : "right-0 pr-2"
      }`;

  return (
    <>
      {createPortal(
        <div
          className={bubblePositionClasses}
          style={
            dragCoords
              ? { left: dragCoords.x, top: dragCoords.y }
              : {
                  top: pos.y,
                  transform: tuckedTransform,
                  opacity: tucked ? 0.52 : 1,
                }
          }
          onPointerEnter={handlePointerEnter}
          onPointerLeave={handlePointerLeave}
          data-testid="floating-window-preview-bubble"
          data-tucked={tucked ? "true" : "false"}
          data-side={pos.side}
        >
          <div className="relative group">
            <button
              type="button"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              title={
                tucked
                  ? `Show ${iconMeta.characterName} floating icon`
                  : `${iconMeta.characterName} floating icon — tap to detect & download video`
              }
              aria-label={
                tucked
                  ? `Show ${iconMeta.characterName} floating icon`
                  : `${iconMeta.characterName} floating downloader preview`
              }
              className={`flex h-14 w-14 items-center justify-center bg-background/95 p-[3px] shadow-2xl transition-all active:scale-95 ${
                tucked
                  ? pos.side === "left"
                    ? "rounded-r-full rounded-l-lg"
                    : "rounded-l-full rounded-r-lg"
                  : "rounded-full"
              }`}
              style={{ border: `3px solid ${iconMeta.accent}` }}
            >
              <span
                className={`flex h-full w-full items-center justify-center overflow-hidden bg-card ${
                  tucked
                    ? pos.side === "left"
                      ? "rounded-r-full rounded-l-md"
                      : "rounded-l-full rounded-r-md"
                    : "rounded-full"
                }`}
              >
                {iconMeta.iconSrc ? (
                  <img
                    src={iconMeta.iconSrc}
                    alt={iconMeta.characterName}
                    draggable={false}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-base font-bold text-foreground">
                    {iconMeta.characterName.slice(0, 1).toUpperCase()}
                  </span>
                )}
              </span>
            </button>

            {/* Quick edge-hide button shown on expanded bubble */}
            {!tucked && !isDragging && (
              <button
                type="button"
                onClick={handleTuckNow}
                data-testid="floating-preview-tuck-btn"
                title="Hide to side"
                aria-label="Hide floating icon to side"
                className={`absolute top-1/2 -translate-y-1/2 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-card/95 text-muted-foreground shadow-md transition-opacity hover:text-foreground cursor-pointer ${
                  pos.side === "left" ? "-right-2.5" : "-left-2.5"
                }`}
              >
                {pos.side === "left" ? (
                  <ChevronLeft className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
              </button>
            )}
          </div>
        </div>,
        document.body,
      )}

      <ShareFastLaneSheet
        open={sheetOpen}
        onClose={() => {
          setSheetOpen(false);
          scheduleAutoHide();
        }}
        defaultQuality={loadShareFastLanePrefs().defaultQuality}
        initialUrl={detectedUrl}
      />
    </>
  );
}
