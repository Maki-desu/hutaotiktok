import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Crop,
  Download,
  FileImage,
  FileVideo,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DownloadProgressCard } from "@/components/download-progress-card";
import {
  CustomImagePreview,
  CustomVideoPreview,
  formatMediaTime,
} from "@/components/custom-media-preview";
import type { DownloadProgressState } from "@/lib/download-progress";
import { useToast } from "@/hooks/use-toast";
import { useHutaoMediaPicker } from "@/components/hutaotik-media-picker";
import { inspectMediaFile, type DetectedMediaInfo } from "@/lib/tao-converter";
import {
  releaseConvertedMediaOutput,
  saveConvertedMediaOutput,
  shareConvertedMediaOutput,
  type ConvertedMediaOutput,
} from "@/lib/tao-converter-engine";
import {
  buildCroppedFilename,
  computeCenteredAspectCrop,
  CROP_ASPECT_PRESETS,
  FULL_CROP_RECT,
  isMotionCropSource,
  resizeCropRectFromHandle,
  runMediaCrop,
  toPixelCropBox,
  type CropAspectId,
  type CropDragHandle,
  type NormalizedCropRect,
} from "@/lib/tao-cropper";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${idx === 0 ? Math.round(val) : val.toFixed(val >= 100 ? 0 : 1)} ${units[idx]}`;
}

export interface TaoCropperInitialState {
  fileSummary?: { name: string; size: number };
  detected?: DetectedMediaInfo | null;
  naturalSize?: { width: number; height: number };
  aspectId?: CropAspectId;
  cropRect?: NormalizedCropRect;
}

export function TaoCropperSection({
  folderName,
  initialState,
}: {
  folderName?: string | null;
  onOpenFolderPicker?: () => void;
  initialState?: TaoCropperInitialState;
}) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileSummary, setFileSummary] = useState<{ name: string; size: number } | null>(
    initialState?.fileSummary ?? null,
  );
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [detected, setDetected] = useState<DetectedMediaInfo | null>(
    initialState?.detected ?? null,
  );
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number }>(
    initialState?.naturalSize ?? { width: 1080, height: 1080 },
  );
  const [durationSeconds, setDurationSeconds] = useState<number>(0);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [videoTime, setVideoTime] = useState(0);
  const [videoMuted, setVideoMuted] = useState(true);

  const [aspectId, setAspectId] = useState<CropAspectId>(initialState?.aspectId ?? "free");
  const [cropRect, setCropRect] = useState<NormalizedCropRect>(
    initialState?.cropRect ?? { ...FULL_CROP_RECT },
  );

  const [isCropping, setIsCropping] = useState(false);
  const [cropProgress, setCropProgress] = useState<DownloadProgressState>({ percent: 0 });
  const [croppedOutput, setCroppedOutput] = useState<ConvertedMediaOutput | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState<DownloadProgressState>({ percent: 0 });
  const [savedInfo, setSavedInfo] = useState<{ filename: string; folder: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    handle: CropDragHandle;
    startClientX: number;
    startClientY: number;
    stageWidth: number;
    stageHeight: number;
    startRect: NormalizedCropRect;
  } | null>(null);
  const cleanupRef = useRef<{ sourceUrl: string | null; output: ConvertedMediaOutput | null }>({
    sourceUrl: null,
    output: null,
  });
  const { toast } = useToast();

  useEffect(() => {
    cleanupRef.current = { sourceUrl: sourcePreviewUrl, output: croppedOutput };
  }, [sourcePreviewUrl, croppedOutput]);

  useEffect(() => {
    return () => {
      if (cleanupRef.current.sourceUrl) {
        URL.revokeObjectURL(cleanupRef.current.sourceUrl);
      }
      releaseConvertedMediaOutput(cleanupRef.current.output);
    };
  }, []);

  const currentAspect = useMemo(
    () => CROP_ASPECT_PRESETS.find((p) => p.id === aspectId) ?? CROP_ASPECT_PRESETS[0],
    [aspectId],
  );

  const isMotion = isMotionCropSource(detected);
  const pixelCrop = useMemo(
    () => toPixelCropBox(cropRect, naturalSize.width, naturalSize.height, isMotion),
    [cropRect, naturalSize.width, naturalSize.height, isMotion],
  );

  const clearCroppedResult = () => {
    if (croppedOutput) {
      releaseConvertedMediaOutput(croppedOutput);
      setCroppedOutput(null);
    }
    setSavedInfo(null);
    setError(null);
  };

  const handleResetAll = () => {
    if (isCropping || isSaving) return;
    if (sourcePreviewUrl) URL.revokeObjectURL(sourcePreviewUrl);
    releaseConvertedMediaOutput(croppedOutput);
    setSelectedFile(null);
    setFileSummary(null);
    setSourcePreviewUrl(null);
    setDetected(null);
    setNaturalSize({ width: 1080, height: 1080 });
    setDurationSeconds(0);
    setVideoPlaying(false);
    setVideoTime(0);
    setVideoMuted(true);
    setAspectId("free");
    setCropRect({ ...FULL_CROP_RECT });
    setCroppedOutput(null);
    setSavedInfo(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const { openMediaPicker } = useHutaoMediaPicker();

  const loadSelectedFile = async (file: File) => {
    if (sourcePreviewUrl) URL.revokeObjectURL(sourcePreviewUrl);
    clearCroppedResult();

    setInspecting(true);
    setError(null);

    try {
      const info = await inspectMediaFile(file);
      if (info.kind === "audio") {
        setInspecting(false);
        setError("Choose a video, GIF, WebP, or image file to crop.");
        if (fileInputRef.current) fileInputRef.current.value = "";
        return;
      }

      const previewUrl = URL.createObjectURL(file);
      setSelectedFile(file);
      setFileSummary({ name: file.name, size: file.size });
      setSourcePreviewUrl(previewUrl);
      setDetected(info);
      setVideoPlaying(false);
      setAspectId("free");
      setCropRect({ ...FULL_CROP_RECT });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the selected file.");
    } finally {
      setInspecting(false);
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    await loadSelectedFile(file);
  };

  const handleOpenPicker = async () => {
    const files = await openMediaPicker({
      accept:
        "video/*,image/*,.mp4,.mov,.webm,.mkv,.avi,.3gp,.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif,.svg",
      multiple: false,
      title: "Select Video or Image to Crop",
      subtitle: "MP4, MOV, WebM, PNG, JPG, GIF, or WebP",
    });
    if (files[0]) await loadSelectedFile(files[0]);
  };

  const applyAspectPreset = (nextId: CropAspectId) => {
    setAspectId(nextId);
    const preset = CROP_ASPECT_PRESETS.find((p) => p.id === nextId) ?? CROP_ASPECT_PRESETS[0];
    setCropRect(
      computeCenteredAspectCrop(naturalSize.width, naturalSize.height, preset.ratio),
    );
    clearCroppedResult();
  };

  const resetCropRegion = () => {
    setCropRect(
      computeCenteredAspectCrop(naturalSize.width, naturalSize.height, currentAspect.ratio),
    );
    clearCroppedResult();
  };

  const beginDrag = (handle: CropDragHandle) => (e: ReactPointerEvent<HTMLElement>) => {
    if (isCropping || isSaving) return;
    const stageEl = stageRef.current;
    if (!stageEl) return;
    const bounds = stageEl.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;

    e.stopPropagation();
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore synthetic pointer events */
    }

    dragStateRef.current = {
      pointerId: e.pointerId,
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      stageWidth: bounds.width,
      stageHeight: bounds.height,
      startRect: { ...cropRect },
    };
  };

  const onDragMove = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    e.preventDefault();

    const dxNorm = (e.clientX - drag.startClientX) / drag.stageWidth;
    const dyNorm = (e.clientY - drag.startClientY) / drag.stageHeight;
    const next = resizeCropRectFromHandle(
      drag.startRect,
      drag.handle,
      dxNorm,
      dyNorm,
      naturalSize.width,
      naturalSize.height,
      currentAspect.ratio,
    );
    setCropRect(next);
    if (croppedOutput) clearCroppedResult();
  };

  const endDrag = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const toggleVideoPreviewPlay = () => {
    const vid = previewVideoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid.play().then(() => setVideoPlaying(true)).catch(() => {});
    } else {
      vid.pause();
      setVideoPlaying(false);
    }
  };

  const handleCrop = async () => {
    if (!selectedFile || !detected) return;
    if (previewVideoRef.current && !previewVideoRef.current.paused) {
      previewVideoRef.current.pause();
      setVideoPlaying(false);
    }

    clearCroppedResult();
    setIsCropping(true);
    setCropProgress({
      percent: 4,
      status: isMotion ? "Preparing video crop…" : "Cropping image…",
    });

    try {
      const result = await runMediaCrop({
        file: selectedFile,
        detected,
        crop: pixelCrop,
        durationSeconds,
        onProgress: (percent, status) => {
          setCropProgress({
            percent,
            status: status ?? (isMotion ? "Cropping video…" : "Cropping image…"),
          });
        },
      });
      setCroppedOutput(result);
      toast({
        title: `Cropped ${pixelCrop.width}×${pixelCrop.height}!`,
        description: `Output size: ${formatBytes(result.size)}. Tap Save to store it on your device.`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Crop failed.";
      setError(message);
      toast({
        title: "Crop failed",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsCropping(false);
    }
  };

  const handleSave = async () => {
    if (!croppedOutput) return;
    const targetFolder = folderName || "HutaoTik Downloads";
    const sourceName = selectedFile?.name ?? fileSummary?.name ?? "media";
    const filename = buildCroppedFilename(sourceName, croppedOutput.extension);

    setIsSaving(true);
    setSaveProgress({ percent: 15, status: `Saving ${filename}…` });
    setError(null);

    try {
      const finalFilename = await saveConvertedMediaOutput(
        croppedOutput,
        filename,
        targetFolder,
        setSaveProgress,
      );
      setSavedInfo({ filename: finalFilename, folder: targetFolder });
      toast({
        title: "Saved Cropped File!",
        description: `Saved to Documents/${targetFolder}/${finalFilename}`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save cropped file.";
      setError(message);
      toast({
        title: "Save failed",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleShare = async () => {
    if (!croppedOutput) return;
    const sourceName = selectedFile?.name ?? fileSummary?.name ?? "media";
    const filename = buildCroppedFilename(sourceName, croppedOutput.extension);
    try {
      const shared = await shareConvertedMediaOutput(croppedOutput, filename);
      if (!shared) {
        toast({
          title: "Share unavailable",
          description: "Save the file first to share it from your device.",
        });
      }
    } catch {
      /* user dismissed share sheet */
    }
  };

  const activeSummary = selectedFile
    ? { name: selectedFile.name, size: selectedFile.size }
    : fileSummary;

  const SourceIcon = isMotion ? FileVideo : FileImage;

  return (
    <div
      data-testid="tao-cropper-section"
      className="bg-card rounded-3xl border border-border/80 p-4 sm:p-5 space-y-4 shadow-sm"
    >
      <input
        ref={fileInputRef}
        type="file"
        data-testid="tao-cropper-file-input"
        accept="video/*,image/*,.mp4,.mov,.webm,.mkv,.avi,.3gp,.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif,.svg"
        onChange={handleFileChange}
        className="sr-only"
        disabled={isCropping || isSaving}
      />

      {!activeSummary ? (
        <div className="space-y-2.5">
          <button
            type="button"
            data-testid="tao-cropper-pick-btn"
            onClick={() => void handleOpenPicker()}
            className="w-full rounded-2xl border-2 border-dashed border-primary/40 bg-primary/5 hover:bg-primary/10 hover:border-primary/70 transition-all py-10 px-5 flex flex-col items-center justify-center text-center gap-3 cursor-pointer"
          >
            <div className="w-14 h-14 rounded-2xl bg-primary/15 text-primary flex items-center justify-center shadow-sm">
              <Upload className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <p className="text-base font-bold text-foreground">
                Tap to select a video or image
              </p>
              <p className="text-xs text-muted-foreground">
                MP4, MOV, WebM, PNG, JPG, GIF, or WebP
              </p>
            </div>
          </button>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {error}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Source File Bar */}
          <div
            data-testid="tao-cropper-source-card"
            className="rounded-2xl border border-border/75 bg-background/55 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
                <SourceIcon className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-foreground truncate">
                  {activeSummary.name}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {formatBytes(activeSummary.size)}
                  </span>
                  {inspecting ? (
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Loading…
                    </span>
                  ) : (
                    detected && (
                      <Badge
                        variant="outline"
                        className="border-primary/35 bg-primary/10 text-primary text-[11px] font-bold px-2 py-0"
                      >
                        {detected.badgeLabel}
                      </Badge>
                    )
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isCropping || isSaving}
                onClick={() => void handleOpenPicker()}
                className="h-9 px-3 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Change
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={isCropping || isSaving}
                onClick={handleResetAll}
                aria-label="Clear selected media"
                className="h-9 w-9 rounded-xl text-muted-foreground hover:text-destructive cursor-pointer"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* Spacious Interactive Crop Stage */}
          <div className="rounded-2xl border border-border/80 bg-zinc-950 overflow-hidden shadow-md">
            <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/10 text-xs">
              <span className="text-white/75 font-medium">
                Drag corners or move crop frame
              </span>
              <span
                data-testid="tao-cropper-dimensions"
                className="font-mono font-bold text-primary tabular-nums"
              >
                {pixelCrop.width} × {pixelCrop.height} px
              </span>
            </div>

            <div className="flex min-h-[260px] sm:min-h-[340px] items-center justify-center overflow-hidden bg-black p-2.5">
              <div
                ref={stageRef}
                data-testid="tao-cropper-stage"
                style={{
                  aspectRatio: `${Math.max(1, naturalSize.width)} / ${Math.max(1, naturalSize.height)}`,
                }}
                className="relative max-h-[460px] max-w-full select-none touch-none overflow-hidden"
              >
                {sourcePreviewUrl && detected?.kind === "video" ? (
                  <video
                    ref={previewVideoRef}
                    src={sourcePreviewUrl}
                    muted={videoMuted}
                    loop
                    playsInline
                    controlsList="nodownload noplaybackrate noremoteplayback"
                    disablePictureInPicture
                    preload="metadata"
                    onLoadedMetadata={(ev) => {
                      const v = ev.currentTarget;
                      if (v.videoWidth > 0 && v.videoHeight > 0) {
                        setNaturalSize({ width: v.videoWidth, height: v.videoHeight });
                      }
                      if (Number.isFinite(v.duration) && v.duration > 0) {
                        setDurationSeconds(v.duration);
                      }
                    }}
                    onTimeUpdate={(ev) => setVideoTime(ev.currentTarget.currentTime)}
                    onPlay={() => setVideoPlaying(true)}
                    onPause={() => setVideoPlaying(false)}
                    className="block h-full w-full object-fill pointer-events-none"
                  />
                ) : sourcePreviewUrl ? (
                  <img
                    src={sourcePreviewUrl}
                    alt={activeSummary.name}
                    draggable={false}
                    onLoad={(ev) => {
                      const img = ev.currentTarget;
                      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                        setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
                      }
                    }}
                    className="block h-full w-full object-fill pointer-events-none"
                  />
                ) : (
                  <div className="h-56 w-56" />
                )}

                {/* Crop Selection Overlay */}
                <div
                  data-testid="tao-cropper-box"
                  onPointerDown={beginDrag("move")}
                  onPointerMove={onDragMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  style={{
                    left: `${cropRect.x * 100}%`,
                    top: `${cropRect.y * 100}%`,
                    width: `${cropRect.w * 100}%`,
                    height: `${cropRect.h * 100}%`,
                    boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.62)",
                  }}
                  className="absolute border-2 border-primary cursor-move touch-none"
                >
                  {/* Rule of thirds grid */}
                  <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                    <div className="border-r border-b border-white/25" />
                    <div className="border-r border-b border-white/25" />
                    <div className="border-b border-white/25" />
                    <div className="border-r border-b border-white/25" />
                    <div className="border-r border-b border-white/25" />
                    <div className="border-b border-white/25" />
                    <div className="border-r border-white/25" />
                    <div className="border-r border-white/25" />
                    <div />
                  </div>

                  {/* 4 Touch-friendly corner handles */}
                  {(
                    [
                      { id: "nw", pos: "-top-3.5 -left-3.5 cursor-nwse-resize", corner: "top-3 left-3 border-t-[3px] border-l-[3px] rounded-tl-xs" },
                      { id: "ne", pos: "-top-3.5 -right-3.5 cursor-nesw-resize", corner: "top-3 right-3 border-t-[3px] border-r-[3px] rounded-tr-xs" },
                      { id: "sw", pos: "-bottom-3.5 -left-3.5 cursor-nesw-resize", corner: "bottom-3 left-3 border-b-[3px] border-l-[3px] rounded-bl-xs" },
                      { id: "se", pos: "-bottom-3.5 -right-3.5 cursor-nwse-resize", corner: "bottom-3 right-3 border-b-[3px] border-r-[3px] rounded-br-xs" },
                    ] as const
                  ).map((h) => (
                    <div
                      key={h.id}
                      data-testid={`tao-cropper-handle-${h.id}`}
                      onPointerDown={beginDrag(h.id)}
                      onPointerMove={onDragMove}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      className={`absolute ${h.pos} h-9 w-9 touch-none`}
                    >
                      <span
                        className={`pointer-events-none absolute ${h.corner} h-4 w-4 border-primary drop-shadow`}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Custom Docked Video Transport Deck for Crop Stage */}
            {sourcePreviewUrl && detected?.kind === "video" && (
              <div className="border-t border-white/10 bg-zinc-950/95 px-3.5 py-2.5 flex items-center gap-2.5 text-white">
                <button
                  type="button"
                  onClick={toggleVideoPreviewPlay}
                  aria-label={videoPlaying ? "Pause preview" : "Play preview"}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 cursor-pointer"
                >
                  {videoPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </button>

                <div className="flex-1 min-w-0 flex items-center gap-2.5">
                  <input
                    type="range"
                    aria-label="Scrub crop preview timeline"
                    min={0}
                    max={durationSeconds || 0}
                    step={0.05}
                    value={Math.min(videoTime, durationSeconds || 0)}
                    onChange={(ev) => {
                      const next = Number(ev.target.value);
                      if (previewVideoRef.current && Number.isFinite(next)) {
                        previewVideoRef.current.currentTime = next;
                      }
                      setVideoTime(next);
                    }}
                    className="h-1.5 flex-1 accent-primary cursor-pointer"
                  />
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-white/85 whitespace-nowrap shrink-0">
                    {formatMediaTime(videoTime)} / {formatMediaTime(durationSeconds)}
                  </span>
                </div>

                <button
                  type="button"
                  aria-label={videoMuted ? "Unmute crop preview" : "Mute crop preview"}
                  onClick={() => {
                    const next = !videoMuted;
                    setVideoMuted(next);
                    if (previewVideoRef.current) previewVideoRef.current.muted = next;
                  }}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white/85 hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  {videoMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>
            )}
          </div>

          {/* Clean Aspect Ratio Dropdown + Reset */}
          <div className="space-y-1.5">
            <span className="block px-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Aspect ratio
            </span>
            <div className="flex items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isCropping || isSaving}
                    data-testid="tao-cropper-aspect-dropdown"
                    className="flex-1 h-10 justify-between rounded-xl border-primary/40 bg-primary/5 px-3 text-xs font-bold hover:bg-primary/10 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      <Crop className="h-4 w-4 text-primary shrink-0" />
                      <span className="truncate">{currentAspect.label}</span>
                    </span>
                    <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-[var(--radix-dropdown-menu-trigger-width)]"
                >
                  {CROP_ASPECT_PRESETS.map((preset) => (
                    <DropdownMenuItem
                      key={preset.id}
                      data-testid={`crop-aspect-${preset.id}`}
                      onSelect={() => applyAspectPreset(preset.id)}
                      className="flex items-center justify-between text-xs font-semibold cursor-pointer"
                    >
                      <span>{preset.label}</span>
                      {aspectId === preset.id && (
                        <Check className="h-4 w-4 text-primary shrink-0" />
                      )}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isCropping || isSaving}
                onClick={resetCropRegion}
                title="Reset crop box"
                className="h-10 px-3 rounded-xl text-xs font-semibold gap-1.5 shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </Button>
            </div>
          </div>

          {/* Live Progress */}
          {isCropping && (
            <DownloadProgressCard
              title={isMotion ? "Cropping video…" : "Cropping image…"}
              progress={cropProgress}
              className="px-0 pb-0"
            />
          )}

          {isSaving && (
            <DownloadProgressCard
              title={`Saving to ${folderName || "HutaoTik Downloads"}…`}
              progress={saveProgress}
              className="px-0 pb-0"
            />
          )}

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {error}
            </p>
          )}

          {/* Crop Action Button */}
          {!croppedOutput && (
            <Button
              type="button"
              data-testid="tao-cropper-crop-btn"
              disabled={isCropping || !selectedFile}
              onClick={() => void handleCrop()}
              className="w-full h-12 rounded-2xl font-bold text-sm gap-2 shadow-md shadow-primary/20 cursor-pointer"
            >
              {isCropping ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Cropping… {cropProgress.percent}%</span>
                </>
              ) : (
                <>
                  <Crop className="w-4 h-4" />
                  <span>{isMotion ? "Crop Video" : "Crop Image"}</span>
                </>
              )}
            </Button>
          )}

          {/* Cropped Output Preview + Save / Share */}
          {croppedOutput && (
            <div
              data-testid="tao-cropper-output-card"
              className="rounded-2xl border border-emerald-500/35 bg-emerald-500/5 p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-sm font-bold text-foreground truncate">
                    Cropped ({pixelCrop.width}×{pixelCrop.height} · .{croppedOutput.extension})
                  </span>
                </div>
                <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums shrink-0">
                  {formatBytes(croppedOutput.size)}
                </span>
              </div>

              <div>
                {croppedOutput.mimeType.startsWith("video/") ? (
                  <CustomVideoPreview
                    src={croppedOutput.previewUrl}
                    title={`Cropped Video (.${croppedOutput.extension})`}
                    subtitle={`${pixelCrop.width}×${pixelCrop.height} · ${formatBytes(croppedOutput.size)}`}
                    size="large"
                  />
                ) : (
                  <CustomImagePreview
                    src={croppedOutput.previewUrl}
                    alt="Cropped output preview"
                    title={`Cropped Image (.${croppedOutput.extension})`}
                    subtitle={`${pixelCrop.width}×${pixelCrop.height} · ${formatBytes(croppedOutput.size)}`}
                    maxHeightClassName="max-h-80"
                  />
                )}
              </div>

              {savedInfo && (
                <p className="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200 truncate">
                  Saved to <strong>Documents/{savedInfo.folder}/{savedInfo.filename}</strong>
                </p>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  type="button"
                  data-testid="tao-cropper-save-btn"
                  disabled={isSaving}
                  onClick={() => void handleSave()}
                  className="h-12 rounded-2xl font-bold text-xs gap-1.5 cursor-pointer"
                >
                  {isSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span className="truncate">
                    {savedInfo ? "Save Again" : `Save .${croppedOutput.extension.toUpperCase()}`}
                  </span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  data-testid="tao-cropper-share-btn"
                  disabled={isSaving}
                  onClick={() => void handleShare()}
                  className="h-12 rounded-2xl font-bold text-xs gap-1.5 border-primary/35 text-primary hover:bg-primary/10 cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share</span>
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
