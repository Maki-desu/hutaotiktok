import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  ArrowRight,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  FileAudio,
  FileImage,
  FileVideo,
  Loader2,
  Music,
  Share2,
  Upload,
  Video,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { DownloadProgressCard } from "@/components/download-progress-card";
import {
  CustomAudioPreview,
  CustomImagePreview,
  CustomVideoPreview,
} from "@/components/custom-media-preview";
import type { DownloadProgressState } from "@/lib/download-progress";
import { useToast } from "@/hooks/use-toast";
import { useHutaoMediaPicker } from "@/components/hutaotik-media-picker";
import {
  buildConvertedFilename,
  DEFAULT_CONVERSION_OPTIONS,
  getAvailableTargets,
  inspectMediaFile,
  type ConversionOptions,
  type DetectedMediaInfo,
  type Mp3BitrateKbps,
  type TargetFormatId,
  type TargetFormatOption,
} from "@/lib/tao-converter";
import {
  releaseConvertedMediaOutput,
  runMediaConversion,
  saveConvertedMediaOutput,
  shareConvertedMediaOutput,
  type ConvertedMediaOutput,
} from "@/lib/tao-converter-engine";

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

export interface TaoConverterInitialState {
  fileSummary?: { name: string; size: number };
  detected?: DetectedMediaInfo | null;
  selectedTargetId?: TargetFormatId | null;
  options?: Partial<ConversionOptions>;
}

const MP3_BITRATE_LABELS: Record<Mp3BitrateKbps, string> = {
  128: "128 kbps · Compact",
  192: "192 kbps · Standard",
  320: "320 kbps · High Quality",
};

export function TaoConverterSection({
  folderName,
  initialState,
}: {
  folderName?: string | null;
  onOpenFolderPicker?: () => void;
  initialState?: TaoConverterInitialState;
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
  const [selectedTargetId, setSelectedTargetId] = useState<TargetFormatId | null>(
    initialState?.selectedTargetId ?? null,
  );
  const [options, setOptions] = useState<ConversionOptions>({
    ...DEFAULT_CONVERSION_OPTIONS,
    ...initialState?.options,
  });

  const [isConverting, setIsConverting] = useState(false);
  const [convertProgress, setConvertProgress] = useState<DownloadProgressState>({ percent: 0 });
  const [convertedOutput, setConvertedOutput] = useState<ConvertedMediaOutput | null>(null);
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

  useEffect(() => {
    cleanupRef.current = { sourceUrl: sourcePreviewUrl, output: convertedOutput };
  }, [sourcePreviewUrl, convertedOutput]);

  useEffect(() => {
    return () => {
      if (cleanupRef.current.sourceUrl) {
        URL.revokeObjectURL(cleanupRef.current.sourceUrl);
      }
      releaseConvertedMediaOutput(cleanupRef.current.output);
    };
  }, []);

  const availableTargets = useMemo(
    () => (detected ? getAvailableTargets(detected) : []),
    [detected],
  );

  const selectedTarget: TargetFormatOption | null = useMemo(() => {
    if (availableTargets.length === 0) return null;
    return (
      availableTargets.find((item) => item.id === selectedTargetId) ?? availableTargets[0]
    );
  }, [availableTargets, selectedTargetId]);

  const groupedTargets = useMemo(() => {
    const video = availableTargets.filter((t) => t.group === "video");
    const audio = availableTargets.filter((t) => t.group === "audio");
    const image = availableTargets.filter((t) => t.group === "image");
    return { video, audio, image };
  }, [availableTargets]);

  const clearConvertedResult = () => {
    if (convertedOutput) {
      releaseConvertedMediaOutput(convertedOutput);
      setConvertedOutput(null);
    }
    setSavedInfo(null);
    setError(null);
  };

  const handleResetAll = () => {
    if (isConverting || isSaving) return;
    if (sourcePreviewUrl) URL.revokeObjectURL(sourcePreviewUrl);
    releaseConvertedMediaOutput(convertedOutput);
    setSelectedFile(null);
    setFileSummary(null);
    setSourcePreviewUrl(null);
    setDetected(null);
    setSelectedTargetId(null);
    setConvertedOutput(null);
    setSavedInfo(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const { openMediaPicker } = useHutaoMediaPicker();

  const loadSelectedFile = async (file: File) => {
    if (sourcePreviewUrl) URL.revokeObjectURL(sourcePreviewUrl);
    clearConvertedResult();

    setSelectedFile(file);
    setFileSummary({ name: file.name, size: file.size });
    setSourcePreviewUrl(URL.createObjectURL(file));
    setInspecting(true);
    setError(null);

    try {
      const info = await inspectMediaFile(file);
      setDetected(info);
      const targets = getAvailableTargets(info);
      setSelectedTargetId(targets[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not inspect the selected file.");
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
        "video/*,audio/*,image/*,.webp,.gif,.mp4,.mov,.mkv,.webm,.avi,.3gp,.mp3,.m4a,.wav,.ogg,.opus,.flac,.aac,.png,.jpg,.jpeg,.bmp,.avif,.svg",
      multiple: false,
      title: "Select Media for TaoConverter",
      subtitle: "Video, Audio, Image, GIF, or WebP",
    });
    if (files[0]) await loadSelectedFile(files[0]);
  };

  const handleSelectTarget = (targetId: TargetFormatId) => {
    if (targetId === selectedTarget?.id) return;
    setSelectedTargetId(targetId);
    clearConvertedResult();
  };

  const handleConvert = async () => {
    if (!selectedFile || !detected || !selectedTarget) return;

    clearConvertedResult();
    setIsConverting(true);
    setConvertProgress({
      percent: 2,
      status: `Preparing ${selectedTarget.label}…`,
    });

    try {
      const result = await runMediaConversion(
        selectedFile,
        detected,
        selectedTarget,
        options,
        (percent, status) => {
          setConvertProgress({
            percent,
            status: status ?? `Converting to ${selectedTarget.label}…`,
          });
        },
      );
      setConvertedOutput(result);
      toast({
        title: `Converted to ${selectedTarget.label}!`,
        description: `Output size: ${formatBytes(result.size)}. Tap Save to store it on your device.`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Conversion failed.";
      setError(message);
      toast({
        title: "Conversion failed",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsConverting(false);
    }
  };

  const handleSave = async () => {
    if (!convertedOutput || !selectedTarget) return;
    const targetFolder = folderName || "HutaoTik Downloads";
    const sourceName = selectedFile?.name ?? fileSummary?.name ?? "media";
    const filename = buildConvertedFilename(sourceName, selectedTarget);

    setIsSaving(true);
    setSaveProgress({ percent: 15, status: `Saving ${filename}…` });
    setError(null);

    try {
      const finalFilename = await saveConvertedMediaOutput(
        convertedOutput,
        filename,
        targetFolder,
        setSaveProgress,
      );
      setSavedInfo({ filename: finalFilename, folder: targetFolder });
      toast({
        title: "Saved Converted File!",
        description: `Saved to Documents/${targetFolder}/${finalFilename}`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save converted file.";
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
    if (!convertedOutput || !selectedTarget) return;
    const sourceName = selectedFile?.name ?? fileSummary?.name ?? "media";
    const filename = buildConvertedFilename(sourceName, selectedTarget);
    try {
      const shared = await shareConvertedMediaOutput(convertedOutput, filename);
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

  const SourceCategoryIcon =
    detected?.kind === "audio"
      ? FileAudio
      : detected?.kind === "video" || detected?.isAnimated
        ? FileVideo
        : FileImage;

  const TargetGroupIcon =
    selectedTarget?.group === "audio"
      ? Music
      : selectedTarget?.group === "video"
        ? Video
        : FileImage;

  return (
    <div data-testid="tao-converter-section" className="bg-card rounded-2xl border border-border p-4 space-y-3.5 shadow-sm">
      <input
        ref={fileInputRef}
        type="file"
        data-testid="tao-converter-file-input"
        accept="video/*,audio/*,image/*,.webp,.gif,.mp4,.mov,.mkv,.webm,.avi,.3gp,.mp3,.m4a,.wav,.ogg,.opus,.flac,.aac,.png,.jpg,.jpeg,.bmp,.avif,.svg"
        onChange={handleFileChange}
        className="sr-only"
        disabled={isConverting || isSaving}
      />

      {!activeSummary ? (
        <button
          type="button"
          data-testid="tao-converter-pick-btn"
          onClick={() => void handleOpenPicker()}
          className="w-full rounded-2xl border-2 border-dashed border-primary/40 bg-primary/5 hover:bg-primary/10 hover:border-primary/70 transition-all py-7 px-4 flex flex-col items-center justify-center text-center gap-2 cursor-pointer"
        >
          <div className="w-11 h-11 rounded-2xl bg-primary/15 text-primary flex items-center justify-center">
            <Upload className="w-5 h-5" />
          </div>
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-foreground">Tap to select a file</p>
            <p className="text-xs text-muted-foreground">
              Video, Audio, Image, GIF, or WebP
            </p>
          </div>
        </button>
      ) : (
        <div className="space-y-3.5">
          {/* Compact Source File Pill */}
          <div
            data-testid="tao-converter-detected-card"
            className="rounded-xl border border-border bg-background/60 p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
                  <SourceCategoryIcon className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-foreground truncate">
                    {activeSummary.name}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {formatBytes(activeSummary.size)}
                    </span>
                    {inspecting ? (
                      <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                        Detecting…
                      </span>
                    ) : (
                      detected && (
                        <Badge
                          data-testid="tao-converter-detected-badge"
                          variant="outline"
                          className="border-primary/35 bg-primary/10 text-primary text-[10px] font-bold px-1.5 py-0"
                        >
                          {detected.badgeLabel}
                        </Badge>
                      )
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isConverting || isSaving}
                  onClick={() => void handleOpenPicker()}
                  className="h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                >
                  Change
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={isConverting || isSaving}
                  onClick={handleResetAll}
                  aria-label="Clear selected file"
                  className="h-7 w-7 rounded-lg text-muted-foreground hover:text-destructive cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>

            {sourcePreviewUrl && detected && (
              <div>
                {detected.kind === "video" ? (
                  <CustomVideoPreview
                    src={sourcePreviewUrl}
                    title={activeSummary.name}
                    subtitle={detected.format.toUpperCase()}
                    compact
                    preload="metadata"
                    maxHeightClassName="max-h-36"
                    className="rounded-xl"
                  />
                ) : detected.kind === "audio" ? (
                  <CustomAudioPreview
                    src={sourcePreviewUrl}
                    title={activeSummary.name}
                    subtitle={detected.format.toUpperCase()}
                  />
                ) : (
                  <CustomImagePreview
                    src={sourcePreviewUrl}
                    alt={activeSummary.name}
                    title={activeSummary.name}
                    subtitle={detected.format.toUpperCase()}
                    maxHeightClassName="max-h-36"
                  />
                )}
              </div>
            )}
          </div>

          {/* Clean Dropdown Target Format Picker */}
          {detected && availableTargets.length > 0 && selectedTarget && (
            <div className="space-y-3" data-testid="tao-converter-targets">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Convert to
                  </span>
                  <span className="text-[11px] text-primary font-semibold inline-flex items-center gap-1">
                    <span>{detected.format.toUpperCase()}</span>
                    <ArrowRight className="w-3 h-3" />
                    <span>{selectedTarget.label}</span>
                  </span>
                </div>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isConverting || isSaving}
                      data-testid="tao-converter-format-dropdown"
                      className="w-full h-10 justify-between rounded-xl border-primary/40 bg-primary/5 px-3 text-xs font-bold hover:bg-primary/10 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <TargetGroupIcon className="h-4 w-4 text-primary shrink-0" />
                        <span>{selectedTarget.label}</span>
                        <span className="text-[11px] font-normal text-muted-foreground truncate">
                          · {selectedTarget.description}
                        </span>
                      </span>
                      <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    className="w-[var(--radix-dropdown-menu-trigger-width)] max-h-72"
                  >
                    {groupedTargets.video.length > 0 && (
                      <>
                        <DropdownMenuLabel className="text-[11px] text-muted-foreground">
                          Video &amp; Motion
                        </DropdownMenuLabel>
                        {groupedTargets.video.map((target) => (
                          <DropdownMenuItem
                            key={target.id}
                            data-testid={`target-option-${target.id}`}
                            onSelect={() => handleSelectTarget(target.id)}
                            className="flex items-center justify-between gap-2 py-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold leading-tight">{target.label}</p>
                              <p className="text-[10px] text-muted-foreground truncate">
                                {target.description}
                              </p>
                            </div>
                            {selectedTarget.id === target.id && (
                              <Check className="h-4 w-4 text-primary shrink-0" />
                            )}
                          </DropdownMenuItem>
                        ))}
                      </>
                    )}

                    {groupedTargets.video.length > 0 && groupedTargets.audio.length > 0 && (
                      <DropdownMenuSeparator />
                    )}

                    {groupedTargets.audio.length > 0 && (
                      <>
                        <DropdownMenuLabel className="text-[11px] text-muted-foreground">
                          Audio
                        </DropdownMenuLabel>
                        {groupedTargets.audio.map((target) => (
                          <DropdownMenuItem
                            key={target.id}
                            data-testid={`target-option-${target.id}`}
                            onSelect={() => handleSelectTarget(target.id)}
                            className="flex items-center justify-between gap-2 py-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold leading-tight">{target.label}</p>
                              <p className="text-[10px] text-muted-foreground truncate">
                                {target.description}
                              </p>
                            </div>
                            {selectedTarget.id === target.id && (
                              <Check className="h-4 w-4 text-primary shrink-0" />
                            )}
                          </DropdownMenuItem>
                        ))}
                      </>
                    )}

                    {(groupedTargets.video.length > 0 || groupedTargets.audio.length > 0) &&
                      groupedTargets.image.length > 0 && <DropdownMenuSeparator />}

                    {groupedTargets.image.length > 0 && (
                      <>
                        <DropdownMenuLabel className="text-[11px] text-muted-foreground">
                          {detected.isAnimated ? "Still Frame" : "Image"}
                        </DropdownMenuLabel>
                        {groupedTargets.image.map((target) => (
                          <DropdownMenuItem
                            key={target.id}
                            data-testid={`target-option-${target.id}`}
                            onSelect={() => handleSelectTarget(target.id)}
                            className="flex items-center justify-between gap-2 py-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold leading-tight">{target.label}</p>
                              <p className="text-[10px] text-muted-foreground truncate">
                                {target.description}
                              </p>
                            </div>
                            {selectedTarget.id === target.id && (
                              <Check className="h-4 w-4 text-primary shrink-0" />
                            )}
                          </DropdownMenuItem>
                        ))}
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {/* Clean Dropdown for MP3 Bitrate */}
              {selectedTarget.supportsMp3Bitrate && (
                <div data-testid="tao-converter-mp3-bitrate" className="space-y-1.5">
                  <span className="block px-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Audio quality
                  </span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isConverting || isSaving}
                        className="w-full h-9 justify-between rounded-xl border-border bg-background/60 px-3 text-xs font-semibold cursor-pointer"
                      >
                        <span>{MP3_BITRATE_LABELS[options.mp3BitrateKbps]}</span>
                        <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="start"
                      className="w-[var(--radix-dropdown-menu-trigger-width)]"
                    >
                      {([128, 192, 320] as Mp3BitrateKbps[]).map((kbps) => (
                        <DropdownMenuItem
                          key={kbps}
                          onSelect={() => {
                            setOptions((prev) => ({ ...prev, mp3BitrateKbps: kbps }));
                            clearConvertedResult();
                          }}
                          className="flex items-center justify-between text-xs font-semibold cursor-pointer"
                        >
                          <span>{MP3_BITRATE_LABELS[kbps]}</span>
                          {options.mp3BitrateKbps === kbps && (
                            <Check className="h-4 w-4 text-primary shrink-0" />
                          )}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )}

              {/* Compact Image Settings (only for WebP / JPG) */}
              {(selectedTarget.supportsQualitySlider || selectedTarget.supportsLosslessToggle) && (
                <div
                  data-testid="tao-converter-image-settings"
                  className="rounded-xl border border-border bg-background/50 px-3 py-2.5 space-y-2.5"
                >
                  {selectedTarget.supportsLosslessToggle && (
                    <div className="flex items-center justify-between gap-3">
                      <label htmlFor="webp-lossless-toggle" className="text-xs font-semibold text-foreground cursor-pointer">
                        Lossless WebP
                      </label>
                      <Switch
                        id="webp-lossless-toggle"
                        data-testid="webp-lossless-toggle"
                        checked={options.webpLossless}
                        disabled={isConverting || isSaving}
                        onCheckedChange={(checked) => {
                          setOptions((prev) => ({ ...prev, webpLossless: checked }));
                          clearConvertedResult();
                        }}
                      />
                    </div>
                  )}

                  {selectedTarget.supportsQualitySlider &&
                    !(selectedTarget.supportsLosslessToggle && options.webpLossless) && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-foreground">
                            {selectedTarget.label} Quality
                          </span>
                          <span className="font-mono font-bold text-primary">
                            {options.imageQuality}%
                          </span>
                        </div>
                        <Slider
                          min={10}
                          max={100}
                          step={5}
                          value={[options.imageQuality]}
                          disabled={isConverting || isSaving}
                          onValueChange={([val]) => {
                            setOptions((prev) => ({ ...prev, imageQuality: val ?? 90 }));
                            clearConvertedResult();
                          }}
                        />
                      </div>
                    )}
                </div>
              )}

              {/* Live Progress */}
              {isConverting && (
                <DownloadProgressCard
                  title={`Converting to ${selectedTarget.label}…`}
                  progress={convertProgress}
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

              {/* Convert Action Button */}
              {!convertedOutput && (
                <Button
                  type="button"
                  data-testid="tao-converter-convert-btn"
                  disabled={isConverting || !selectedFile || !selectedTarget}
                  onClick={() => void handleConvert()}
                  className="w-full h-11 rounded-xl font-bold text-sm gap-2 shadow-md shadow-primary/20 cursor-pointer"
                >
                  {isConverting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Converting… {convertProgress.percent}%</span>
                    </>
                  ) : (
                    <>
                      <ArrowRightLeft className="w-4 h-4" />
                      <span>Convert to {selectedTarget.label}</span>
                    </>
                  )}
                </Button>
              )}

              {/* Clean Converted Output Card */}
              {convertedOutput && (
                <div
                  data-testid="tao-converter-output-card"
                  className="rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span className="text-xs font-bold text-foreground truncate">
                        {selectedTarget.label} (.{convertedOutput.extension})
                      </span>
                    </div>
                    <Badge
                      variant="outline"
                      className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300 font-mono text-[10px]"
                    >
                      {formatBytes(convertedOutput.size)}
                    </Badge>
                  </div>

                  <div>
                    {convertedOutput.mimeType.startsWith("video/") ? (
                      <CustomVideoPreview
                        src={convertedOutput.previewUrl}
                        title={`${selectedTarget.label} (.${convertedOutput.extension})`}
                        subtitle={formatBytes(convertedOutput.size)}
                        compact
                        maxHeightClassName="max-h-44"
                        className="rounded-xl"
                      />
                    ) : convertedOutput.mimeType.startsWith("audio/") ? (
                      <CustomAudioPreview
                        src={convertedOutput.previewUrl}
                        title={`${selectedTarget.label} (.${convertedOutput.extension})`}
                        subtitle={formatBytes(convertedOutput.size)}
                      />
                    ) : (
                      <CustomImagePreview
                        src={convertedOutput.previewUrl}
                        alt="Converted output preview"
                        title={`${selectedTarget.label} (.${convertedOutput.extension})`}
                        subtitle={formatBytes(convertedOutput.size)}
                        maxHeightClassName="max-h-44"
                      />
                    )}
                  </div>

                  {savedInfo && (
                    <p className="rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] text-emerald-200 truncate">
                      Saved to <strong>Documents/{savedInfo.folder}/{savedInfo.filename}</strong>
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      data-testid="tao-converter-save-btn"
                      disabled={isSaving}
                      onClick={() => void handleSave()}
                      className="h-10 rounded-xl font-bold text-xs gap-1.5 cursor-pointer"
                    >
                      {isSaving ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      <span className="truncate">
                        {savedInfo ? "Save Again" : `Save .${convertedOutput.extension.toUpperCase()}`}
                      </span>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      data-testid="tao-converter-share-btn"
                      disabled={isSaving}
                      onClick={() => void handleShare()}
                      className="h-10 rounded-xl font-bold text-xs gap-1.5 border-primary/35 text-primary hover:bg-primary/10 cursor-pointer"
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
      )}
    </div>
  );
}
