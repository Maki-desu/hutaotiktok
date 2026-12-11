import * as React from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  Loader2,
  Maximize2,
  Music2,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const PLAYBACK_SPEEDS = [1, 1.25, 1.5, 2, 0.5] as const;

export function formatMediaTime(rawSeconds: number): string {
  if (!Number.isFinite(rawSeconds) || rawSeconds < 0) return "0:00";
  const total = Math.floor(rawSeconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function buildWaveformBars(seedText: string, count = 32): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    const raw = (Math.abs(hash) % 1000) / 1000;
    // Shape with a gentle center swell so the waveform looks natural
    const envelope = 0.55 + 0.45 * Math.sin((i / Math.max(1, count - 1)) * Math.PI);
    const height = Math.round(24 + raw * 72 * envelope);
    bars.push(Math.min(100, Math.max(18, height)));
  }
  return bars;
}

function assignRef<T>(ref: React.ForwardedRef<T> | undefined, value: T | null): void {
  if (!ref) return;
  if (typeof ref === "function") {
    ref(value);
  } else {
    ref.current = value;
  }
}

export interface CustomVideoPreviewProps {
  src: string;
  poster?: string;
  title?: string;
  subtitle?: string;
  autoPlay?: boolean;
  muted?: boolean;
  loop?: boolean;
  preload?: "none" | "metadata" | "auto";
  compact?: boolean;
  size?: "compact" | "default" | "large";
  hideControls?: boolean;
  allowExpand?: boolean;
  initialTime?: number;
  maxHeightClassName?: string;
  videoClassName?: string;
  className?: string;
  onPlay?: () => void;
  onPause?: () => void;
  onLoadedMetadata?: (event: React.SyntheticEvent<HTMLVideoElement>) => void;
}

export const CustomVideoPreview = React.forwardRef<HTMLVideoElement, CustomVideoPreviewProps>(
  function CustomVideoPreview(
    {
      src,
      poster,
      title,
      subtitle,
      autoPlay = false,
      muted = false,
      loop: initialLoop = false,
      preload = "metadata",
      compact = false,
      size,
      hideControls = false,
      allowExpand = true,
      initialTime,
      maxHeightClassName,
      videoClassName,
      className,
      onPlay,
      onPause,
      onLoadedMetadata,
    },
    forwardedRef,
  ) {
    const internalVideoRef = React.useRef<HTMLVideoElement | null>(null);
    const hideTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const seekFlashTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastTapRef = React.useRef<{ time: number; side: "left" | "right" | "center" }>({
      time: 0,
      side: "center",
    });

    const [isPlaying, setIsPlaying] = React.useState(false);
    const [isBuffering, setIsBuffering] = React.useState(false);
    const [hasError, setHasError] = React.useState(false);
    const [currentTime, setCurrentTime] = React.useState(0);
    const [duration, setDuration] = React.useState(0);
    const [bufferedEnd, setBufferedEnd] = React.useState(0);
    const [isMuted, setIsMuted] = React.useState(muted);
    const [volume, setVolume] = React.useState(muted ? 0 : 1);
    const [speedIdx, setSpeedIdx] = React.useState(0);
    const [isLooping, setIsLooping] = React.useState(initialLoop);
    const [controlsVisible, setControlsVisible] = React.useState(true);
    const [isScrubbing, setIsScrubbing] = React.useState(false);
    const [hoverPercent, setHoverPercent] = React.useState<number | null>(null);
    const [seekFlash, setSeekFlash] = React.useState<"-5s" | "+5s" | null>(null);
    const [expandedOpen, setExpandedOpen] = React.useState(false);
    const [expandedStartTime, setExpandedStartTime] = React.useState(0);
    const [reloadNonce, setReloadNonce] = React.useState(0);

    const speed = PLAYBACK_SPEEDS[speedIdx];

    const setRefs = React.useCallback(
      (node: HTMLVideoElement | null) => {
        internalVideoRef.current = node;
        assignRef(forwardedRef, node);
      },
      [forwardedRef],
    );

    const scheduleAutoHide = React.useCallback(() => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      if (!isPlaying || isScrubbing) return;
      hideTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, 2600);
    }, [isPlaying, isScrubbing]);

    const revealControls = React.useCallback(() => {
      setControlsVisible(true);
      scheduleAutoHide();
    }, [scheduleAutoHide]);

    React.useEffect(() => {
      setHasError(false);
      setCurrentTime(0);
      setDuration(0);
      setBufferedEnd(0);
      setIsPlaying(false);
      setIsBuffering(false);
    }, [src, reloadNonce]);

    React.useEffect(() => {
      if (!isPlaying) {
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
        setControlsVisible(true);
      } else {
        scheduleAutoHide();
      }
      return () => {
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      };
    }, [isPlaying, scheduleAutoHide]);

    React.useEffect(() => {
      return () => {
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
        if (seekFlashTimerRef.current) clearTimeout(seekFlashTimerRef.current);
      };
    }, []);

    const togglePlay = React.useCallback(() => {
      const video = internalVideoRef.current;
      if (!video || hasError) return;
      if (video.paused || video.ended) {
        const playResult = video.play();
        if (playResult && typeof playResult.catch === "function") {
          playResult.catch(() => {
            setIsPlaying(false);
          });
        }
      } else {
        video.pause();
      }
      revealControls();
    }, [hasError, revealControls]);

    const seekBy = React.useCallback(
      (deltaSeconds: number) => {
        const video = internalVideoRef.current;
        if (!video) return;
        const maxDur = Number.isFinite(video.duration) ? video.duration : duration;
        const target = Math.max(0, Math.min(maxDur || 0, (video.currentTime || 0) + deltaSeconds));
        video.currentTime = target;
        setCurrentTime(target);
        setSeekFlash(deltaSeconds < 0 ? "-5s" : "+5s");
        if (seekFlashTimerRef.current) clearTimeout(seekFlashTimerRef.current);
        seekFlashTimerRef.current = setTimeout(() => setSeekFlash(null), 550);
        revealControls();
      },
      [duration, revealControls],
    );

    const handleScrubChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const nextTime = Number(event.target.value);
      const video = internalVideoRef.current;
      if (video && Number.isFinite(nextTime)) {
        video.currentTime = nextTime;
      }
      setCurrentTime(nextTime);
      revealControls();
    };

    const toggleMute = React.useCallback(() => {
      const video = internalVideoRef.current;
      const nextMuted = !isMuted;
      setIsMuted(nextMuted);
      if (video) {
        video.muted = nextMuted;
        if (!nextMuted && video.volume === 0) {
          video.volume = 0.85;
          setVolume(0.85);
        }
      }
      revealControls();
    }, [isMuted, revealControls]);

    const handleVolumeChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const nextVol = Number(event.target.value);
      const video = internalVideoRef.current;
      setVolume(nextVol);
      const mutedNext = nextVol <= 0.001;
      setIsMuted(mutedNext);
      if (video) {
        video.volume = nextVol;
        video.muted = mutedNext;
      }
      revealControls();
    };

    const cycleSpeed = React.useCallback(() => {
      const nextIdx = (speedIdx + 1) % PLAYBACK_SPEEDS.length;
      setSpeedIdx(nextIdx);
      const video = internalVideoRef.current;
      if (video) {
        video.playbackRate = PLAYBACK_SPEEDS[nextIdx];
      }
      revealControls();
    }, [speedIdx, revealControls]);

    const toggleLoop = React.useCallback(() => {
      const next = !isLooping;
      setIsLooping(next);
      const video = internalVideoRef.current;
      if (video) video.loop = next;
      revealControls();
    }, [isLooping, revealControls]);

    const openExpandedModal = React.useCallback(() => {
      const video = internalVideoRef.current;
      const t = video?.currentTime ?? currentTime;
      if (video && !video.paused) {
        video.pause();
      }
      setExpandedStartTime(t);
      setExpandedOpen(true);
    }, [currentTime]);

    const handleSurfaceClick = (event: React.MouseEvent<HTMLDivElement>) => {
      if (hideControls) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const relX = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
      const side: "left" | "right" | "center" =
        relX < 0.28 ? "left" : relX > 0.72 ? "right" : "center";
      const now = Date.now();
      if (
        side !== "center" &&
        lastTapRef.current.side === side &&
        now - lastTapRef.current.time < 300
      ) {
        lastTapRef.current = { time: 0, side: "center" };
        seekBy(side === "left" ? -5 : 5);
        return;
      }
      lastTapRef.current = { time: now, side };
      togglePlay();
    };

    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (hideControls) return;
      const targetTag = (event.target as HTMLElement)?.tagName;
      if (targetTag === "INPUT") return;

      if (event.key === " " || event.key.toLowerCase() === "k") {
        event.preventDefault();
        togglePlay();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        seekBy(-5);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        seekBy(5);
      } else if (event.key.toLowerCase() === "m") {
        event.preventDefault();
        toggleMute();
      } else if (event.key.toLowerCase() === "f" && allowExpand) {
        event.preventDefault();
        openExpandedModal();
      }
    };

    const resolvedSize: "compact" | "default" | "large" =
      size ?? (compact ? "compact" : "default");
    const isCompact = resolvedSize === "compact";
    const isLarge = resolvedSize === "large";
    const useDockedDeck = !isCompact;

    const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
    const bufferedPercent = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
    const showOverlayChrome = !hideControls && (controlsVisible || !isPlaying || isScrubbing);
    const stageHeightClass =
      maxHeightClassName ||
      (isCompact
        ? "max-h-48"
        : isLarge
          ? "min-h-[250px] sm:min-h-[340px] max-h-[540px]"
          : "min-h-[200px] sm:min-h-[260px] max-h-[460px]");
    const videoHeightClass =
      maxHeightClassName ||
      (isCompact ? "max-h-48" : isLarge ? "max-h-[540px]" : "max-h-[460px]");

    return (
      <>
        <div
          data-testid="custom-video-preview"
          data-player-size={resolvedSize}
          tabIndex={hideControls ? undefined : 0}
          onKeyDown={handleKeyDown}
          onMouseMove={revealControls}
          onTouchStart={revealControls}
          className={cn(
            "group/player relative w-full overflow-hidden rounded-2xl border border-border/80 bg-zinc-950 shadow-md outline-none focus-visible:ring-2 focus-visible:ring-primary/70 select-none",
            className,
          )}
        >
          {/* Ambient Cinema Surface */}
          <div
            onClick={handleSurfaceClick}
            className={cn(
              "relative flex w-full items-center justify-center bg-gradient-to-b from-zinc-900 via-black to-zinc-950 cursor-pointer overflow-hidden",
              stageHeightClass,
            )}
          >
            <video
              key={reloadNonce}
              ref={setRefs}
              src={src}
              poster={poster}
              autoPlay={autoPlay}
              muted={isMuted}
              loop={isLooping}
              playsInline
              controlsList="nodownload noplaybackrate noremoteplayback"
              disablePictureInPicture
              disableRemotePlayback
              preload={preload}
              onLoadedMetadata={(ev) => {
                const v = ev.currentTarget;
                if (Number.isFinite(v.duration) && v.duration > 0) {
                  setDuration(v.duration);
                }
                v.playbackRate = speed;
                v.muted = isMuted;
                if (initialTime && initialTime > 0 && Number.isFinite(v.duration)) {
                  const clamped = Math.min(initialTime, Math.max(0, v.duration - 0.25));
                  v.currentTime = clamped;
                  setCurrentTime(clamped);
                }
                onLoadedMetadata?.(ev);
              }}
              onTimeUpdate={(ev) => {
                if (!isScrubbing) {
                  setCurrentTime(ev.currentTarget.currentTime);
                }
              }}
              onProgress={(ev) => {
                const v = ev.currentTarget;
                if (v.buffered.length > 0) {
                  setBufferedEnd(v.buffered.end(v.buffered.length - 1));
                }
              }}
              onPlay={() => {
                setIsPlaying(true);
                setIsBuffering(false);
                onPlay?.();
              }}
              onPause={() => {
                setIsPlaying(false);
                onPause?.();
              }}
              onEnded={() => {
                setIsPlaying(false);
                setControlsVisible(true);
              }}
              onWaiting={() => setIsBuffering(true)}
              onCanPlay={() => setIsBuffering(false)}
              onError={() => {
                setIsBuffering(false);
                setIsPlaying(false);
                setHasError(true);
              }}
              className={cn(
                "w-full object-contain bg-black",
                videoHeightClass,
                hideControls ? "invisible" : "",
                videoClassName,
              )}
            />

            {/* Top Cinema HUD */}
            {!hideControls && (title || subtitle) && !isCompact && (
              <div
                className={cn(
                  "pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 bg-gradient-to-b from-black/80 via-black/35 to-transparent px-4 pt-3 pb-7 transition-opacity duration-200",
                  showOverlayChrome ? "opacity-100" : "opacity-0",
                )}
              >
                <div className="min-w-0">
                  {title && (
                    <p className="truncate text-xs sm:text-sm font-bold text-white drop-shadow-sm">
                      {title}
                    </p>
                  )}
                  {subtitle && (
                    <p className="truncate text-[11px] text-white/75">{subtitle}</p>
                  )}
                </div>
              </div>
            )}

            {/* Buffering spinner */}
            {!hideControls && isBuffering && !hasError && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
                <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-black/70 backdrop-blur-md">
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                </div>
              </div>
            )}

            {/* Quick-seek visual flash (-5s / +5s) */}
            {!hideControls && seekFlash && (
              <div
                className={cn(
                  "pointer-events-none absolute top-1/2 -translate-y-1/2 rounded-full border border-white/20 bg-black/75 px-3.5 py-1.5 font-mono text-xs font-bold tabular-nums text-white backdrop-blur-md shadow-lg",
                  seekFlash === "-5s" ? "left-6" : "right-6",
                )}
              >
                {seekFlash}
              </div>
            )}

            {/* Center Play Glass Medallion when paused */}
            {!hideControls && !isPlaying && !isBuffering && !hasError && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div
                  className={cn(
                    "flex items-center justify-center rounded-full border border-primary/50 bg-black/60 text-white shadow-2xl shadow-black/60 ring-4 ring-primary/15 backdrop-blur-md transition-transform duration-200 group-hover/player:scale-105",
                    isCompact ? "h-12 w-12" : isLarge ? "h-[68px] w-[68px]" : "h-15 w-15",
                  )}
                >
                  <Play
                    className={cn(
                      "fill-white text-white ml-0.5",
                      isCompact ? "h-5 w-5" : isLarge ? "h-7 w-7" : "h-6 w-6",
                    )}
                  />
                </div>
              </div>
            )}

            {/* Error fallback state */}
            {hasError && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/90 p-4 text-center"
              >
                <AlertCircle className="h-6 w-6 text-destructive" />
                <p className="text-xs font-medium text-white/90">
                  Preview could not be played in this view.
                </p>
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/20"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retry preview
                </button>
              </div>
            )}
          </div>

          {/* Custom Studio Transport Control Deck */}
          {!hideControls && !hasError && (
            <div
              onClick={(e) => e.stopPropagation()}
              data-testid="custom-video-controls"
              className={cn(
                useDockedDeck
                  ? "relative border-t border-white/10 bg-zinc-950/95 px-3.5 pt-2.5 pb-3 sm:px-4"
                  : "absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/65 to-transparent px-2.5 pt-4 pb-2 transition-opacity duration-200",
                !useDockedDeck && (showOverlayChrome ? "opacity-100" : "pointer-events-none opacity-0"),
              )}
            >
              {/* Scrubber Rail */}
              <div
                className="group/scrub relative flex h-6 items-center"
                onMouseMove={(ev) => {
                  const rect = ev.currentTarget.getBoundingClientRect();
                  if (rect.width > 0) {
                    const pct = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
                    setHoverPercent(pct);
                  }
                }}
                onMouseLeave={() => setHoverPercent(null)}
              >
                {hoverPercent !== null && duration > 0 && (
                  <div
                    style={{ left: `${Math.min(92, Math.max(8, hoverPercent * 100))}%` }}
                    className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md border border-white/15 bg-zinc-900/95 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-white shadow-md backdrop-blur-md"
                  >
                    {formatMediaTime(hoverPercent * duration)}
                  </div>
                )}

                <div
                  className={cn(
                    "relative w-full overflow-hidden rounded-full bg-white/20 transition-all",
                    useDockedDeck ? "h-1.5 group-hover/scrub:h-2" : "h-1 group-hover/scrub:h-1.5",
                  )}
                >
                  <div
                    className="absolute inset-y-0 left-0 rounded-full bg-white/35"
                    style={{ width: `${bufferedPercent}%` }}
                  />
                  <div
                    className="absolute inset-y-0 left-0 rounded-full bg-primary"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                {/* Tactile thumb dot */}
                <div
                  style={{ left: `${progressPercent}%` }}
                  className={cn(
                    "pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary shadow-md transition-transform group-hover/scrub:scale-125",
                    useDockedDeck ? "h-3.5 w-3.5" : "h-3 w-3",
                  )}
                />

                <input
                  type="range"
                  aria-label="Seek video timeline"
                  min={0}
                  max={duration || 0}
                  step={0.05}
                  value={Math.min(currentTime, duration || 0)}
                  onPointerDown={() => setIsScrubbing(true)}
                  onPointerUp={() => setIsScrubbing(false)}
                  onChange={handleScrubChange}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </div>

              {/* Timestamp strip on docked studio deck so transport buttons never overflow on mobile */}
              {useDockedDeck && (
                <div className="mt-0.5 flex items-center justify-between text-[11px] font-mono font-medium tabular-nums text-white/75">
                  <span>{formatMediaTime(currentTime)}</span>
                  <span data-testid="custom-video-time" className="sr-only">
                    {formatMediaTime(currentTime)} / {formatMediaTime(duration)}
                  </span>
                  <span className="text-white/55">{formatMediaTime(duration)}</span>
                </div>
              )}

              {/* Controls Row */}
              <div className="mt-1.5 flex items-center justify-between gap-1 text-white">
                <div className="flex items-center gap-1 min-w-0">
                  <button
                    type="button"
                    aria-label={isPlaying ? "Pause video" : "Play video"}
                    onClick={togglePlay}
                    className={cn(
                      "inline-flex items-center justify-center rounded-xl transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 shrink-0 cursor-pointer",
                      useDockedDeck
                        ? "h-9 w-9 sm:h-10 sm:w-10 bg-primary text-primary-foreground shadow-sm shadow-primary/30 hover:bg-primary/90"
                        : "h-8 w-8 text-white hover:bg-white/15",
                    )}
                  >
                    {isPlaying ? (
                      <Pause className="h-4 w-4 fill-current" />
                    ) : (
                      <Play className="h-4 w-4 fill-current ml-0.5" />
                    )}
                  </button>

                  {!isCompact && (
                    <>
                      <button
                        type="button"
                        aria-label="Seek back 5 seconds"
                        onClick={() => seekBy(-5)}
                        className="inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl text-white/85 transition-colors hover:bg-white/10 hover:text-white shrink-0 cursor-pointer"
                      >
                        <RotateCcw className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Seek forward 5 seconds"
                        onClick={() => seekBy(5)}
                        className="inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl text-white/85 transition-colors hover:bg-white/10 hover:text-white shrink-0 cursor-pointer"
                      >
                        <RotateCw className="h-4 w-4" />
                      </button>
                    </>
                  )}

                  {!useDockedDeck && (
                    <span
                      data-testid="custom-video-time"
                      className="px-1.5 font-mono text-xs font-semibold tabular-nums text-white/90 whitespace-nowrap shrink-0"
                    >
                      {formatMediaTime(currentTime)}
                      <span className="text-white/40 mx-1">/</span>
                      {formatMediaTime(duration)}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Playback speed ${speed}x`}
                    onClick={cycleSpeed}
                    className={cn(
                      "inline-flex items-center justify-center rounded-xl px-2 sm:px-2.5 font-mono text-xs font-bold tabular-nums text-white/90 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap shrink-0 cursor-pointer",
                      useDockedDeck ? "h-9 sm:h-10 border border-white/10 bg-white/5" : "h-8",
                    )}
                  >
                    {speed}x
                  </button>

                  {!isCompact && (
                    <button
                      type="button"
                      aria-label={isLooping ? "Disable loop" : "Enable loop"}
                      aria-pressed={isLooping}
                      onClick={toggleLoop}
                      className={cn(
                        "inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl transition-colors hover:bg-white/10 shrink-0 cursor-pointer",
                        isLooping
                          ? "bg-primary/20 text-primary border border-primary/35"
                          : "text-white/80 hover:text-white",
                      )}
                    >
                      <Repeat className="h-4 w-4" />
                    </button>
                  )}

                  <div className="group/vol flex items-center">
                    <button
                      type="button"
                      aria-label={isMuted ? "Unmute video" : "Mute video"}
                      onClick={toggleMute}
                      className={cn(
                        "inline-flex items-center justify-center rounded-xl text-white/85 transition-colors hover:bg-white/10 hover:text-white shrink-0 cursor-pointer",
                        useDockedDeck ? "h-9 w-9 sm:h-10 sm:w-10" : "h-8 w-8",
                      )}
                    >
                      {isMuted || volume === 0 ? (
                        <VolumeX className="h-4 w-4" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                    </button>
                    {!isCompact && (
                      <div className="hidden sm:flex w-0 overflow-hidden items-center transition-all duration-200 group-hover/vol:w-16 group-focus-within/vol:w-16">
                        <input
                          type="range"
                          aria-label="Volume"
                          min={0}
                          max={1}
                          step={0.05}
                          value={isMuted ? 0 : volume}
                          onChange={handleVolumeChange}
                          className="h-1 w-14 accent-primary cursor-pointer"
                        />
                      </div>
                    )}
                  </div>

                  {allowExpand && (
                    <button
                      type="button"
                      aria-label="Expand preview"
                      onClick={openExpandedModal}
                      className={cn(
                        "inline-flex items-center justify-center rounded-xl text-white/85 transition-colors hover:bg-white/10 hover:text-white shrink-0 cursor-pointer",
                        useDockedDeck ? "h-9 w-9 sm:h-10 sm:w-10 border border-white/10 bg-white/5" : "h-8 w-8",
                      )}
                    >
                      <Maximize2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {allowExpand && expandedOpen && (
          <MediaPreviewModal
            open={expandedOpen}
            onOpenChange={(nextOpen) => {
              if (!nextOpen) setExpandedOpen(false);
            }}
            kind="video"
            src={src}
            poster={poster}
            title={title || "Video Preview"}
            subtitle={subtitle}
            initialTime={expandedStartTime}
            muted={isMuted}
          />
        )}
      </>
    );
  },
);

export interface CustomAudioPreviewProps {
  src: string;
  title?: string;
  subtitle?: string;
  preload?: "none" | "metadata" | "auto";
  className?: string;
}

export function CustomAudioPreview({
  src,
  title,
  subtitle,
  preload = "metadata",
  className,
}: CustomAudioPreviewProps) {
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [duration, setDuration] = React.useState(0);
  const [isMuted, setIsMuted] = React.useState(false);
  const [speedIdx, setSpeedIdx] = React.useState(0);
  const [hasError, setHasError] = React.useState(false);

  const speed = PLAYBACK_SPEEDS[speedIdx];
  const bars = React.useMemo(() => buildWaveformBars(`${title ?? ""}:${src}`, 32), [title, src]);

  React.useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setHasError(false);
  }, [src]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || hasError) return;
    if (audio.paused || audio.ended) {
      const playResult = audio.play();
      if (playResult && typeof playResult.catch === "function") {
        playResult.catch(() => setIsPlaying(false));
      }
    } else {
      audio.pause();
    }
  };

  const handleSeek = (nextTime: number) => {
    const audio = audioRef.current;
    if (audio && Number.isFinite(nextTime)) {
      audio.currentTime = nextTime;
    }
    setCurrentTime(nextTime);
  };

  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    if (audioRef.current) audioRef.current.muted = next;
  };

  const cycleSpeed = () => {
    const nextIdx = (speedIdx + 1) % PLAYBACK_SPEEDS.length;
    setSpeedIdx(nextIdx);
    if (audioRef.current) audioRef.current.playbackRate = PLAYBACK_SPEEDS[nextIdx];
  };

  const progressFraction = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div
      data-testid="custom-audio-preview"
      className={cn(
        "w-full rounded-xl border border-border/75 bg-card/85 p-3 backdrop-blur-md shadow-sm",
        className,
      )}
    >
      <audio
        ref={audioRef}
        src={src}
        preload={preload}
        onLoadedMetadata={(ev) => {
          const a = ev.currentTarget;
          if (Number.isFinite(a.duration) && a.duration > 0) {
            setDuration(a.duration);
          }
          a.playbackRate = speed;
          a.muted = isMuted;
        }}
        onTimeUpdate={(ev) => setCurrentTime(ev.currentTarget.currentTime)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onError={() => {
          setIsPlaying(false);
          setHasError(true);
        }}
      />

      <div className="space-y-2.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label={isPlaying ? "Pause audio" : "Play audio"}
            disabled={hasError}
            onClick={togglePlay}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm transition-transform active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="h-4 w-4 fill-current ml-0.5" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0 text-xs">
              <Music2 className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="truncate font-semibold text-foreground">
                {title || "Audio Preview"}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              {subtitle && (
                <>
                  <span className="truncate">{subtitle}</span>
                  <span aria-hidden="true" className="opacity-50">·</span>
                </>
              )}
              <span className="font-mono font-medium tabular-nums whitespace-nowrap shrink-0">
                {formatMediaTime(currentTime)} / {formatMediaTime(duration)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              aria-label={`Audio playback speed ${speed}x`}
              onClick={cycleSpeed}
              className="inline-flex h-9 items-center justify-center rounded-lg px-2 font-mono text-[11px] font-semibold tabular-nums text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground whitespace-nowrap shrink-0 cursor-pointer"
            >
              {speed}x
            </button>
            <button
              type="button"
              aria-label={isMuted ? "Unmute audio" : "Mute audio"}
              onClick={toggleMute}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground shrink-0 cursor-pointer"
            >
              {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {hasError ? (
          <p className="text-[11px] text-destructive">
            Could not play audio preview in this browser.
          </p>
        ) : (
          <div className="relative flex h-7 items-end gap-[3px] px-0.5 pt-1">
            {bars.map((heightPct, idx) => {
              const barFrac = (idx + 0.5) / bars.length;
              const active = barFrac <= progressFraction;
              return (
                <span
                  key={idx}
                  style={{ height: `${heightPct}%` }}
                  className={cn(
                    "flex-1 rounded-full transition-colors duration-150",
                    active ? "bg-primary" : "bg-muted-foreground/25",
                    isPlaying && active ? "opacity-100" : "",
                  )}
                />
              );
            })}

            <input
              type="range"
              aria-label="Seek audio timeline"
              min={0}
              max={duration || 0}
              step={0.05}
              value={Math.min(currentTime, duration || 0)}
              onChange={(ev) => handleSeek(Number(ev.target.value))}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </div>
        )}
      </div>
    </div>
  );
}

export interface CustomImagePreviewProps {
  src: string;
  alt: string;
  title?: string;
  subtitle?: string;
  maxHeightClassName?: string;
  className?: string;
}

export function CustomImagePreview({
  src,
  alt,
  title,
  subtitle,
  maxHeightClassName = "max-h-44",
  className,
}: CustomImagePreviewProps) {
  const [open, setOpen] = React.useState(false);
  const [broken, setBroken] = React.useState(false);

  React.useEffect(() => {
    setBroken(false);
  }, [src]);

  if (broken) {
    return (
      <div
        className={cn(
          "flex min-h-[112px] w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-border/70 bg-secondary/30 p-4 text-center text-muted-foreground",
          className,
        )}
      >
        <ImageOff className="h-5 w-5 opacity-70" />
        <span className="text-xs font-medium">{alt || "Image preview unavailable"}</span>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Open full preview for ${title || alt}`}
        className={cn(
          "group/img relative flex w-full items-center justify-center overflow-hidden rounded-xl border border-border/75 bg-zinc-950/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 cursor-pointer",
          maxHeightClassName,
          className,
        )}
      >
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          className={cn(
            "w-auto max-w-full object-contain transition-transform duration-200 group-hover/img:scale-[1.02]",
            maxHeightClassName,
          )}
        />
        <span className="pointer-events-none absolute right-2 bottom-2 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-black/60 text-white opacity-85 backdrop-blur-md transition-opacity group-hover/img:opacity-100">
          <Maximize2 className="h-3.5 w-3.5" />
        </span>
      </button>

      {open && (
        <MediaPreviewModal
          open={open}
          onOpenChange={setOpen}
          kind="image"
          src={src}
          title={title || alt}
          subtitle={subtitle}
        />
      )}
    </>
  );
}

export interface MediaPreviewModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: "video" | "image" | "embed";
  src?: string;
  embedUrl?: string;
  images?: string[];
  initialIndex?: number;
  poster?: string;
  title?: string;
  subtitle?: string;
  initialTime?: number;
  muted?: boolean;
  loop?: boolean;
  footer?: React.ReactNode;
}

const ZOOM_LEVELS = [1, 1.5, 2] as const;

export function MediaPreviewModal({
  open,
  onOpenChange,
  kind,
  src,
  embedUrl,
  images,
  initialIndex = 0,
  poster,
  title,
  subtitle,
  initialTime,
  muted = false,
  loop = false,
  footer,
}: MediaPreviewModalProps) {
  const slideList = React.useMemo(() => {
    if (images && images.length > 0) return images;
    return src ? [src] : [];
  }, [images, src]);

  const [slideIdx, setSlideIdx] = React.useState(initialIndex);
  const [zoomIdx, setZoomIdx] = React.useState(0);

  React.useEffect(() => {
    if (open) {
      setSlideIdx(Math.min(Math.max(0, initialIndex), Math.max(0, slideList.length - 1)));
      setZoomIdx(0);
    }
  }, [open, initialIndex, slideList.length]);

  const activeImage = slideList[slideIdx] ?? src ?? "";
  const zoomScale = ZOOM_LEVELS[zoomIdx];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="custom-media-preview-modal"
        className="w-[calc(100vw-0.75rem)] max-w-4xl border-border/80 bg-zinc-950/95 p-0 text-white shadow-2xl backdrop-blur-2xl overflow-hidden rounded-3xl"
      >
        <DialogHeader className="border-b border-white/10 px-4 py-3.5 pr-12 text-left sm:px-5">
          <DialogTitle className="truncate text-sm sm:text-base font-bold text-white">
            {title || (kind === "image" ? "Image Preview" : "Video Preview")}
          </DialogTitle>
          <DialogDescription className="truncate text-xs text-white/65">
            {kind === "image" && slideList.length > 1
              ? `${subtitle ? `${subtitle} · ` : ""}Slide ${slideIdx + 1} of ${slideList.length}`
              : subtitle || (kind === "image" ? "Full-resolution preview" : "TaoTik Studio Player")}
          </DialogDescription>
        </DialogHeader>

        <div className="p-3 sm:p-4">
          {kind === "embed" && embedUrl ? (
            <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/10 bg-black">
              <iframe
                src={embedUrl}
                title={title || "Embedded video preview"}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                className="h-full w-full border-0"
              />
            </div>
          ) : kind === "video" && src ? (
            <CustomVideoPreview
              src={src}
              poster={poster}
              autoPlay
              muted={muted}
              loop={loop}
              size="large"
              initialTime={initialTime}
              allowExpand={false}
              maxHeightClassName="min-h-[300px] sm:min-h-[400px] max-h-[72vh]"
              className="border-white/10"
            />
          ) : (
            <div className="space-y-3">
              <div className="relative flex min-h-[260px] max-h-[66vh] items-center justify-center overflow-auto rounded-xl border border-white/10 bg-black/80">
                {activeImage ? (
                  <img
                    src={activeImage}
                    alt={title || `Preview ${slideIdx + 1}`}
                    referrerPolicy="no-referrer"
                    style={{ transform: `scale(${zoomScale})` }}
                    className="max-h-[64vh] w-auto max-w-full object-contain transition-transform duration-200 origin-center"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-white/60">
                    <ImageOff className="h-6 w-6" />
                    <span className="text-xs">No image to preview</span>
                  </div>
                )}

                {slideList.length > 1 && (
                  <>
                    <button
                      type="button"
                      aria-label="Previous image"
                      onClick={() => {
                        setZoomIdx(0);
                        setSlideIdx((i) => (i - 1 + slideList.length) % slideList.length);
                      }}
                      className="absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/65 text-white backdrop-blur-md transition-colors hover:bg-black/85"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next image"
                      onClick={() => {
                        setZoomIdx(0);
                        setSlideIdx((i) => (i + 1) % slideList.length);
                      }}
                      className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/65 text-white backdrop-blur-md transition-colors hover:bg-black/85"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 text-xs text-white/80">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Zoom out"
                    disabled={zoomIdx === 0}
                    onClick={() => setZoomIdx((z) => Math.max(0, z - 1))}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-white transition-colors hover:bg-white/15 disabled:opacity-40"
                  >
                    <ZoomOut className="h-4 w-4" />
                  </button>
                  <span className="min-w-[44px] text-center font-mono text-[11px] tabular-nums">
                    {Math.round(zoomScale * 100)}%
                  </span>
                  <button
                    type="button"
                    aria-label="Zoom in"
                    disabled={zoomIdx === ZOOM_LEVELS.length - 1}
                    onClick={() => setZoomIdx((z) => Math.min(ZOOM_LEVELS.length - 1, z + 1))}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-white transition-colors hover:bg-white/15 disabled:opacity-40"
                  >
                    <ZoomIn className="h-4 w-4" />
                  </button>
                </div>

                {slideList.length > 1 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
                    {slideList.map((slideUrl, idx) => (
                      <button
                        key={`${slideUrl}-${idx}`}
                        type="button"
                        aria-label={`View slide ${idx + 1}`}
                        onClick={() => {
                          setZoomIdx(0);
                          setSlideIdx(idx);
                        }}
                        className={cn(
                          "h-9 w-9 shrink-0 overflow-hidden rounded-lg border transition-all",
                          idx === slideIdx
                            ? "border-primary ring-2 ring-primary/40"
                            : "border-white/15 opacity-60 hover:opacity-100",
                        )}
                      >
                        <img
                          src={slideUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {footer && (
          <div className="border-t border-white/10 px-4 py-3">{footer}</div>
        )}
      </DialogContent>
    </Dialog>
  );
}
