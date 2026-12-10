import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  CheckCircle2,
  Download,
  FileVideo,
  FolderCheck,
  Gauge,
  Loader2,
  RefreshCw,
  Repeat2,
  Rewind,
  Share2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DownloadProgressCard } from "@/components/download-progress-card";
import { CustomVideoPreview, formatMediaTime } from "@/components/custom-media-preview";
import { useHutaoMediaPicker } from "@/components/hutaotik-media-picker";
import { useToast } from "@/hooks/use-toast";
import { getStoredFolderName } from "@/lib/download-folder";
import type { DownloadProgressState } from "@/lib/download-progress";
import {
  releaseConvertedMediaOutput,
  saveConvertedMediaOutput,
  shareConvertedMediaOutput,
  type ConvertedMediaOutput,
} from "@/lib/tao-converter-engine";
import {
  buildReversedFilename,
  buildReverseFilterSummary,
  estimateReversedDuration,
  REVERSE_AUDIO_OPTIONS,
  REVERSE_MODE_OPTIONS,
  REVERSE_SPEED_OPTIONS,
  runVideoReverse,
  type ReverseAudioMode,
  type ReversePlaybackMode,
  type ReverseSpeed,
} from "@/lib/tao-reverser";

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

export function TaoReverserSection({
  folderName,
  onOpenFolderPicker,
}: {
  folderName?: string | null;
  onOpenFolderPicker?: () => void;
}) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState<string | null>(null);
  const [durationSeconds, setDurationSeconds] = useState<number>(0);
  const [videoDimensions, setVideoDimensions] = useState<{ width: number; height: number } | null>(
    null,
  );

  const [mode, setMode] = useState<ReversePlaybackMode>("reverse");
  const [audioMode, setAudioMode] = useState<ReverseAudioMode>("reverse");
  const [speed, setSpeed] = useState<ReverseSpeed>(1);
  const [previewTab, setPreviewTab] = useState<"reversed" | "original">("reversed");

  const [isReversing, setIsReversing] = useState(false);
  const [reverseProgress, setReverseProgress] = useState<DownloadProgressState>({ percent: 0 });
  const [reversedOutput, setReversedOutput] = useState<ConvertedMediaOutput | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState<DownloadProgressState>({ percent: 0 });
  const [savedInfo, setSavedInfo] = useState<{ filename: string; folder: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cleanupRef = useRef<{ sourceUrl: string | null; output: ConvertedMediaOutput | null }>({
    sourceUrl: null,
    output: null,
  });
  const { toast } = useToast();
  const { openMediaPicker } = useHutaoMediaPicker();

  useEffect(() => {
    cleanupRef.current = { sourceUrl: sourcePreviewUrl, output: reversedOutput };
  }, [sourcePreviewUrl, reversedOutput]);

  useEffect(() => {
    return () => {
      if (cleanupRef.current.sourceUrl) {
        URL.revokeObjectURL(cleanupRef.current.sourceUrl);
      }
      releaseConvertedMediaOutput(cleanupRef.current.output);
    };
  }, []);

  const clearReversedResult = () => {
    if (reversedOutput) {
      releaseConvertedMediaOutput(reversedOutput);
      setReversedOutput(null);
    }
    setSavedInfo(null);
    setError(null);
  };

  const handleResetAll = () => {
    if (isReversing || isSaving) return;
    if (sourcePreviewUrl) URL.revokeObjectURL(sourcePreviewUrl);
    releaseConvertedMediaOutput(reversedOutput);
    setSelectedFile(null);
    setSourcePreviewUrl(null);
    setDurationSeconds(0);
    setVideoDimensions(null);
    setReversedOutput(null);
    setSavedInfo(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const loadSelectedVideo = (file: File) => {
    if (file.type && !file.type.startsWith("video/")) {
      toast({
        title: "Unsupported file",
        description: "Choose a video file (MP4, MOV, WebM, MKV) to reverse.",
        variant: "destructive",
      });
      return false;
    }

    if (sourcePreviewUrl) URL.revokeObjectURL(sourcePreviewUrl);
    clearReversedResult();
    setSelectedFile(file);
    setSourcePreviewUrl(URL.createObjectURL(file));
    setDurationSeconds(0);
    setVideoDimensions(null);
    setPreviewTab("original");
    setReverseProgress({ percent: 0 });
    return true;
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!loadSelectedVideo(file)) {
      event.target.value = "";
    }
  };

  const handleOpenPicker = async () => {
    const files = await openMediaPicker({
      accept: "video/*,.mp4,.mov,.webm,.mkv,.avi,.3gp",
      multiple: false,
      title: "Select Video to Reverse",
      subtitle: "MP4, MOV, WebM, or MKV · Reverse or Boomerang playback",
    });
    if (files[0]) loadSelectedVideo(files[0]);
  };

  const handleReverse = async () => {
    if (!selectedFile) return;

    clearReversedResult();
    setIsReversing(true);
    setReverseProgress({
      percent: 4,
      status: mode === "boomerang" ? "Preparing boomerang video…" : "Preparing video reverser…",
    });

    try {
      const result = await runVideoReverse({
        file: selectedFile,
        audioMode,
        speed,
        mode,
        durationSeconds,
        onProgress: (percent, status) => {
          setReverseProgress({
            percent,
            status:
              status ?? (mode === "boomerang" ? "Building boomerang…" : "Reversing video…"),
          });
        },
      });
      setReversedOutput(result);
      setPreviewTab("reversed");
      toast({
        title: mode === "boomerang" ? "Boomerang Video Ready!" : "Reversed Video Ready!",
        description: `Output size: ${formatBytes(result.size)}. Preview it above or tap Save.`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not reverse this video.";
      setError(message);
      toast({
        title: "Reverse Failed",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsReversing(false);
    }
  };

  const handleSave = async () => {
    if (!reversedOutput || !selectedFile) return;

    const targetFolder = folderName || getStoredFolderName() || "HutaoTik Downloads";
    if (!folderName && onOpenFolderPicker) {
      onOpenFolderPicker();
      return;
    }

    const filename = buildReversedFilename(selectedFile.name, reversedOutput.extension, mode);
    setIsSaving(true);
    setSaveProgress({ percent: 15, status: `Saving ${filename}…` });
    setError(null);

    try {
      const finalFilename = await saveConvertedMediaOutput(
        reversedOutput,
        filename,
        targetFolder,
        setSaveProgress,
      );
      setSavedInfo({ filename: finalFilename, folder: targetFolder });
      toast({
        title: "Saved Reversed Video!",
        description: `Saved to Documents/${targetFolder}/${finalFilename}`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save reversed video.";
      setError(message);
      toast({
        title: "Save Failed",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleShare = async () => {
    if (!reversedOutput || !selectedFile) return;
    const filename = buildReversedFilename(selectedFile.name, reversedOutput.extension, mode);
    try {
      const shared = await shareConvertedMediaOutput(reversedOutput, filename);
      if (!shared) {
        toast({
          title: "Share unavailable",
          description: "Save the video first, then share it from your Gallery or Downloads folder.",
        });
      }
    } catch {
      /* user dismissed share sheet */
    }
  };

  const estimatedDuration = useMemo(
    () => estimateReversedDuration(durationSeconds, speed, mode),
    [durationSeconds, speed, mode],
  );

  const filterSummary = useMemo(
    () => buildReverseFilterSummary(mode, audioMode, speed),
    [mode, audioMode, speed],
  );

  const showingReversed = Boolean(reversedOutput && previewTab === "reversed");
  const activeVideoSrc = showingReversed && reversedOutput ? reversedOutput.previewUrl : sourcePreviewUrl;

  return (
    <div
      data-testid="tao-reverser-section"
      className="bg-card rounded-3xl border border-border/80 p-4 sm:p-5 space-y-4 shadow-sm"
    >
      <input
        ref={fileInputRef}
        type="file"
        data-testid="tao-reverser-file-input"
        accept="video/*,.mp4,.mov,.webm,.mkv,.avi,.3gp"
        onChange={handleFileChange}
        className="sr-only"
        disabled={isReversing || isSaving}
      />

      {!sourcePreviewUrl || !selectedFile ? (
        <button
          type="button"
          data-testid="tao-reverser-pick-btn"
          onClick={() => void handleOpenPicker()}
          className="w-full rounded-2xl border-2 border-dashed border-primary/40 bg-primary/5 hover:bg-primary/10 hover:border-primary/70 transition-all py-10 px-5 flex flex-col items-center justify-center text-center gap-3 cursor-pointer"
        >
          <div className="w-14 h-14 rounded-2xl bg-primary/15 text-primary flex items-center justify-center shadow-sm">
            <Rewind className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <p className="text-base font-bold text-foreground">Tap to select a video to reverse</p>
            <p className="text-xs text-muted-foreground max-w-sm">
              MP4, MOV, WebM, or MKV · Flip video &amp; audio backwards or create a seamless Boomerang
            </p>
          </div>
        </button>
      ) : (
        <div className="space-y-4">
          {/* File Header + Switch Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-border/75 bg-background/55 px-3.5 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
                <FileVideo className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-foreground truncate">{selectedFile.name}</p>
                <p className="text-xs text-muted-foreground font-mono tabular-nums truncate">
                  {formatBytes(selectedFile.size)}
                  {durationSeconds > 0 ? ` · ${formatMediaTime(durationSeconds)}` : ""}
                  {videoDimensions ? ` · ${videoDimensions.width}×${videoDimensions.height}` : ""}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isReversing || isSaving}
                onClick={() => void handleOpenPicker()}
                className="h-9 px-3 rounded-xl text-xs font-semibold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 mr-1.5" />
                Change
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={isReversing || isSaving}
                onClick={handleResetAll}
                aria-label="Clear selected video"
                className="h-9 w-9 rounded-xl text-muted-foreground hover:text-destructive cursor-pointer"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* Before / After Preview Switcher (when reversed output exists) */}
          {reversedOutput && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Preview version"
                className="inline-flex items-center gap-1 rounded-xl border border-border/80 bg-background/70 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewTab === "reversed"}
                  data-testid="tao-reverser-preview-reversed"
                  onClick={() => setPreviewTab("reversed")}
                  className={`h-9 rounded-lg px-3.5 text-xs font-bold transition-colors cursor-pointer ${
                    previewTab === "reversed"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {mode === "boomerang" ? "Boomerang Output" : "Reversed Output"}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewTab === "original"}
                  data-testid="tao-reverser-preview-original"
                  onClick={() => setPreviewTab("original")}
                  className={`h-9 rounded-lg px-3.5 text-xs font-bold transition-colors cursor-pointer ${
                    previewTab === "original"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Original Video
                </button>
              </div>

              <span className="text-xs font-mono font-semibold text-emerald-400 tabular-nums">
                {formatBytes(reversedOutput.size)} · .{reversedOutput.extension.toUpperCase()}
              </span>
            </div>
          )}

          {/* Big Custom Studio Video Player */}
          {activeVideoSrc && (
            <div className="relative">
              <CustomVideoPreview
                key={showingReversed ? "reversed" : "original"}
                src={activeVideoSrc}
                title={
                  showingReversed
                    ? `${mode === "boomerang" ? "Boomerang" : "Reversed"} · ${selectedFile.name}`
                    : selectedFile.name
                }
                subtitle={showingReversed ? filterSummary : "Original source clip"}
                size="large"
                preload="metadata"
                loop={mode === "boomerang" && showingReversed}
                hideControls={isReversing}
                onLoadedMetadata={(ev) => {
                  if (showingReversed) return;
                  const v = ev.currentTarget;
                  if (Number.isFinite(v.duration) && v.duration > 0) {
                    setDurationSeconds(v.duration);
                  }
                  if (v.videoWidth > 0 && v.videoHeight > 0) {
                    setVideoDimensions({ width: v.videoWidth, height: v.videoHeight });
                  }
                }}
              />
              {isReversing && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-2xl bg-black/80 p-6 backdrop-blur-sm">
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                  <div className="w-full max-w-xs space-y-1.5 text-center">
                    <p className="flex items-center justify-between gap-2 font-mono text-xs font-bold text-primary">
                      <span className="truncate">{reverseProgress.status || "Reversing video…"}</span>
                      <span className="shrink-0">{reverseProgress.percent}%</span>
                    </p>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
                      <div
                        className="h-full rounded-full bg-primary transition-all duration-300"
                        style={{ width: `${reverseProgress.percent}%` }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Playback Mode (Reverse vs Boomerang) */}
          <div className="space-y-1.5">
            <span className="block px-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Playback Mode
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              {REVERSE_MODE_OPTIONS.map((opt) => {
                const active = mode === opt.id;
                const Icon = opt.id === "boomerang" ? Repeat2 : Rewind;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`tao-reverser-mode-${opt.id}`}
                    disabled={isReversing || isSaving}
                    onClick={() => {
                      setMode(opt.id);
                      clearReversedResult();
                    }}
                    className={`flex items-start gap-2.5 rounded-2xl border p-3 text-left transition-all cursor-pointer min-h-[56px] ${
                      active
                        ? "border-primary bg-primary/10 text-foreground shadow-sm"
                        : "border-border/80 bg-background/50 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                        active ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-tight text-foreground">{opt.label}</p>
                      <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                        {opt.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Audio Handling & Speed Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <span className="block px-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Audio Track
              </span>
              <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-border/80 bg-background/55 p-1">
                {REVERSE_AUDIO_OPTIONS.map((opt) => {
                  const active = audioMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`tao-reverser-audio-${opt.id}`}
                      disabled={isReversing || isSaving}
                      onClick={() => {
                        setAudioMode(opt.id);
                        clearReversedResult();
                      }}
                      className={`flex min-h-[42px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
                        active
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {opt.id === "mute" ? (
                        <VolumeX className="h-3.5 w-3.5" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                      <span className="truncate">
                        {opt.id === "reverse" ? "Reverse" : opt.id === "mute" ? "Mute" : "Keep"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1">
                  <Gauge className="h-3 w-3 text-primary" />
                  Speed
                </span>
                {estimatedDuration > 0 && (
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    Output ~{formatMediaTime(estimatedDuration)}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-4 gap-1.5 rounded-2xl border border-border/80 bg-background/55 p-1">
                {REVERSE_SPEED_OPTIONS.map((spd) => {
                  const active = speed === spd;
                  return (
                    <button
                      key={spd}
                      type="button"
                      data-testid={`tao-reverser-speed-${spd}`}
                      disabled={isReversing || isSaving}
                      onClick={() => {
                        setSpeed(spd);
                        clearReversedResult();
                      }}
                      className={`min-h-[42px] rounded-xl font-mono text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                        active
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {spd}x
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {isSaving && (
            <DownloadProgressCard
              title={`Saving to ${folderName || getStoredFolderName() || "HutaoTik Downloads"}…`}
              progress={saveProgress}
              className="px-0 pb-0"
            />
          )}

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-destructive/35 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
            >
              {error}
            </p>
          )}

          {savedInfo && !isSaving && (
            <div className="animate-success-pop flex items-start gap-2.5 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-3">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-emerald-400">
                  Saved {savedInfo.filename}
                </p>
                <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                  <FolderCheck className="h-3 w-3 shrink-0 text-emerald-400" />
                  <span className="truncate">{savedInfo.folder}</span>
                </p>
              </div>
            </div>
          )}

          {!reversedOutput ? (
            <Button
              type="button"
              data-testid="tao-reverser-run-btn"
              disabled={isReversing || !selectedFile}
              onClick={() => void handleReverse()}
              className="w-full h-12 rounded-2xl text-sm font-bold gap-2 shadow-md shadow-primary/20 cursor-pointer"
            >
              {isReversing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {mode === "boomerang" ? "Building Boomerang…" : "Reversing…"}{" "}
                    {reverseProgress.percent}%
                  </span>
                </>
              ) : (
                <>
                  {mode === "boomerang" ? (
                    <Repeat2 className="w-4 h-4" />
                  ) : (
                    <Rewind className="w-4 h-4" />
                  )}
                  <span>{mode === "boomerang" ? "Create Boomerang Video" : "Reverse Video"}</span>
                </>
              )}
            </Button>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <Button
                type="button"
                data-testid="tao-reverser-save-btn"
                disabled={isReversing || isSaving}
                onClick={() => void handleSave()}
                className="h-12 rounded-2xl font-bold text-xs gap-1.5 cursor-pointer col-span-2 sm:col-span-1"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving… {saveProgress.percent}%</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>{savedInfo ? "Save Again" : `Save .${reversedOutput.extension.toUpperCase()}`}</span>
                  </>
                )}
              </Button>

              <Button
                type="button"
                variant="outline"
                data-testid="tao-reverser-share-btn"
                disabled={isReversing || isSaving}
                onClick={() => void handleShare()}
                className="h-12 rounded-2xl font-bold text-xs gap-1.5 border-primary/35 text-primary hover:bg-primary/10 cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>Share</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                disabled={isReversing || isSaving}
                onClick={() => clearReversedResult()}
                className="h-12 rounded-2xl font-bold text-xs gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Re-run</span>
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
