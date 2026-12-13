import { useState, useRef, useEffect, ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  Archive,
  Upload,
  Download,
  Check,
  CheckCircle2,
  ChevronDown,
  FolderCheck,
  RefreshCw,
  Share2,
  Loader2,
  FileVideo,
  ArrowRight,
  X,
  Maximize2,
  Images,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { saveBlobToDevice, getStoredFolderName } from "@/lib/download-folder";
import { type DownloadProgressState } from "@/lib/download-progress";
import {
  compressVideoNative,
  discardCompressedVideoNative,
  hasNativeVideoCompressor,
  saveCompressedVideoNative,
  shareCompressedVideoNative,
} from "@/lib/native-media";
import { DownloadProgressCard } from "@/components/download-progress-card";
import { CustomVideoPreview } from "@/components/custom-media-preview";
import { useToast } from "@/hooks/use-toast";
import { useHutaoMediaPicker } from "@/components/hutaotik-media-picker";
import { TaoPresetSizerSection } from "@/components/tao-preset-sizer";
import { TaoBatchImagesSection } from "@/components/tao-batch-images";

function formatBytes(bytes: number, decimals = 2) {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + " " + sizes[i];
}

// Prefer MP4 (H.264/AAC) FIRST for Messenger, WhatsApp, and mobile Gallery compatibility
function getSupportedMimeType(withAudio: boolean): string {
  if (typeof MediaRecorder === "undefined") return "";
  const types = withAudio
    ? [
        "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
        "video/mp4;codecs=avc1,mp4a.40.2",
        "video/mp4",
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm",
      ]
    : [
        "video/mp4;codecs=avc1.42E01E",
        "video/mp4;codecs=avc1",
        "video/mp4",
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm",
      ];
  for (const t of types) {
    if (MediaRecorder.isTypeSupported(t)) {
      return t;
    }
  }
  return "";
}

function resolveMaxHeight(scale: "100%" | "720p" | "480p" | "360p"): number {
  if (scale === "720p") return 720;
  if (scale === "480p") return 480;
  if (scale === "360p") return 360;
  return 0;
}

const mediaAudioCache = new WeakMap<
  HTMLMediaElement,
  { ctx: AudioContext; dest: MediaStreamAudioDestinationNode; speakerGain: GainNode }
>();

export type CompressorSubMode = "video" | "presets" | "batch";

export function TaoCompressorSection({
  folderName,
  onOpenFolderPicker,
  initialSubMode = "video",
}: {
  folderName?: string | null;
  onOpenFolderPicker?: () => void;
  initialSubMode?: CompressorSubMode;
}) {
  const [subMode, setSubMode] = useState<CompressorSubMode>(initialSubMode);
  useEffect(() => {
    setSubMode(initialSubMode);
  }, [initialSubMode]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [originalSize, setOriginalSize] = useState<number>(0);
  const [compressedSize, setCompressedSize] = useState<number>(0);
  const [hasCompressed, setHasCompressed] = useState(false);
  const [crfQuality, setCrfQuality] = useState(24);
  const [targetScale, setTargetScale] = useState<"100%" | "720p" | "480p" | "360p">("720p");
  const [preset, setPreset] = useState<"small" | "balanced" | "high">("balanced");
  const [isCompressing, setIsCompressing] = useState(false);
  const [compressProgress, setCompressProgress] = useState(0);
  const [compressStatus, setCompressStatus] = useState("Compressing Video…");
  const [compressedBlob, setCompressedBlob] = useState<Blob | null>(null);
  const [nativeCompressedId, setNativeCompressedId] = useState<string | null>(null);
  const [compressedUrl, setCompressedUrl] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<DownloadProgressState>({ percent: 0 });
  const [downloadSuccessInfo, setDownloadSuccessInfo] = useState<{ filename: string; folder: string } | null>(null);

  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const urlsRef = useRef<{ video: string | null; compressed: string | null; nativeId: string | null }>({
    video: null,
    compressed: null,
    nativeId: null,
  });

  useEffect(() => {
    urlsRef.current = {
      video: videoSrc,
      compressed: compressedUrl,
      nativeId: nativeCompressedId,
    };
  }, [videoSrc, compressedUrl, nativeCompressedId]);

  useEffect(() => {
    return () => {
      if (urlsRef.current.video) URL.revokeObjectURL(urlsRef.current.video);
      if (urlsRef.current.compressed?.startsWith("blob:")) {
        URL.revokeObjectURL(urlsRef.current.compressed);
      }
      discardCompressedVideoNative(urlsRef.current.nativeId);
    };
  }, []);

  const clearCompressedOutput = () => {
    if (compressedUrl?.startsWith("blob:")) URL.revokeObjectURL(compressedUrl);
    discardCompressedVideoNative(nativeCompressedId);
    setCompressedUrl(null);
    setCompressedBlob(null);
    setNativeCompressedId(null);
    setCompressedSize(0);
    setHasCompressed(false);
    setDownloadSuccessInfo(null);
  };

  const markSettingsDirty = () => {
    if (hasCompressed || compressedUrl) {
      clearCompressedOutput();
    }
  };

  const { openMediaPicker } = useHutaoMediaPicker();

  const loadSelectedVideo = (file: File) => {
    if (file.type && !file.type.startsWith("video/")) {
      toast({
        title: "Unsupported file",
        description: "Choose a video file to compress.",
        variant: "destructive",
      });
      return false;
    }

    if (videoSrc) URL.revokeObjectURL(videoSrc);
    clearCompressedOutput();
    setSelectedFile(file);
    setOriginalSize(file.size);
    const url = URL.createObjectURL(file);
    setVideoSrc(url);
    setCompressProgress(0);
    return true;
  };

  const handleVideoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!loadSelectedVideo(file)) {
      e.target.value = "";
    }
  };

  const handleOpenPicker = async () => {
    const files = await openMediaPicker({
      accept: "video/*",
      multiple: false,
      title: "Select Video to Compress",
      subtitle: "MP4, MOV, or WebM · Outputs H.264 MP4",
    });
    if (files[0]) loadSelectedVideo(files[0]);
  };

  const applyPreset = (p: "small" | "balanced" | "high") => {
    markSettingsDirty();
    setPreset(p);
    if (p === "small") {
      setCrfQuality(28);
      setTargetScale("480p");
    } else if (p === "balanced") {
      setCrfQuality(23);
      setTargetScale("720p");
    } else if (p === "high") {
      setCrfQuality(19);
      setTargetScale("100%");
    }
  };

  const compressVideo = async () => {
    if (!videoSrc) return;
    clearCompressedOutput();
    setIsCompressing(true);
    setCompressProgress(2);
    setCompressStatus("Preparing video…");

    // Primary Android path: native FFmpeg H.264 Main + yuv420p + AAC + faststart MP4
    // Guaranteed to play & share in Facebook Messenger, WhatsApp, Discord, and Android Gallery
    if (selectedFile && hasNativeVideoCompressor()) {
      try {
        const result = await compressVideoNative(
          selectedFile,
          {
            crf: crfQuality,
            maxHeight: resolveMaxHeight(targetScale),
          },
          (percent, status) => {
            setCompressProgress(percent);
            if (status) setCompressStatus(status);
          },
        );
        setNativeCompressedId(result.compressedId);
        setCompressedSize(result.size);
        setCompressedUrl(result.previewUrl);
        setHasCompressed(true);
        setCompressProgress(100);
        setIsCompressing(false);
        return;
      } catch (nativeErr) {
        console.warn("Native FFmpeg compression failed, falling back to browser encoder:", nativeErr);
      }
    }

    // Web / fallback path (prioritizing H.264 MP4 over WebM with even dimensions)
    if (!videoRef.current) {
      setIsCompressing(false);
      return;
    }
    const video = videoRef.current;
    let stream: MediaStream | null = null;
    video.playsInline = true;

    try {
      setCompressProgress(5);
      setCompressStatus("Loading video frames…");
      if (video.readyState < 2) {
        await new Promise<void>((resolve, reject) => {
          const timeout = window.setTimeout(() => {
            cleanup();
            reject(new Error("The video did not finish loading."));
          }, 15000);
          const cleanup = () => {
            window.clearTimeout(timeout);
            video.removeEventListener("loadeddata", onLoaded);
            video.removeEventListener("error", onError);
          };
          const onLoaded = () => {
            cleanup();
            resolve();
          };
          const onError = () => {
            cleanup();
            reject(new Error("This video format could not be decoded."));
          };
          video.addEventListener("loadeddata", onLoaded, { once: true });
          video.addEventListener("error", onError, { once: true });
          video.load();
        });
      }

      setCompressProgress(15);
      setCompressStatus("Compressing video…");

      const canvas = canvasRef.current;
      if (!canvas?.captureStream) {
        throw new Error("Video compression is not supported by this browser.");
      }

      let w = video.videoWidth;
      let h = video.videoHeight;
      if (w === 0 || h === 0) throw new Error("Video dimensions could not be read.");

      const maxH = resolveMaxHeight(targetScale);
      if (maxH > 0 && h > maxH) {
        const ratio = maxH / h;
        w = Math.round(w * ratio);
        h = maxH;
      }
      // Enforce even dimensions (required by H.264 encoders & Messenger/WhatsApp decoders)
      w = Math.max(2, w & ~1);
      h = Math.max(2, h & ~1);

      canvas.width = w;
      canvas.height = h;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Could not initialize the video encoder.");
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      const targetBitrate = Math.max(250_000, Math.round(2_000_000 * Math.pow(0.85, crfQuality - 18)));
      stream = canvas.captureStream(24);

      let hasAudioTrack = false;
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          let cached = mediaAudioCache.get(video);
          if (!cached) {
            const audioCtx = new AudioCtx();
            const source = audioCtx.createMediaElementSource(video);
            const dest = audioCtx.createMediaStreamDestination();
            const speakerGain = audioCtx.createGain();
            source.connect(dest);
            source.connect(speakerGain);
            speakerGain.connect(audioCtx.destination);
            cached = { ctx: audioCtx, dest, speakerGain };
            mediaAudioCache.set(video, cached);
          }
          cached.speakerGain.gain.value = 0;
          if (cached.ctx.state === "suspended") {
            await cached.ctx.resume();
          }
          const audioTrack = cached.dest.stream.getAudioTracks()[0];
          if (audioTrack && audioTrack.readyState === "live") {
            video.muted = false;
            stream.addTrack(audioTrack);
            hasAudioTrack = true;
          }
        }
      } catch {
        video.muted = true;
      }

      const mimeType = getSupportedMimeType(hasAudioTrack) || getSupportedMimeType(false);
      if (!mimeType) {
        throw new Error("This browser does not support a compatible video encoder.");
      }

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, {
          mimeType,
          videoBitsPerSecond: targetBitrate,
          ...(hasAudioTrack ? { audioBitsPerSecond: 96_000 } : {}),
        });
      } catch {
        stream = canvas.captureStream(24);
        const fallbackMime = getSupportedMimeType(false);
        recorder = new MediaRecorder(stream, {
          mimeType: fallbackMime,
          videoBitsPerSecond: targetBitrate,
        });
      }
      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0) {
        throw new Error("The video duration could not be read.");
      }
      video.currentTime = 0;
      const chunks: Blob[] = [];
      let animationFrame = 0;
      let lastProgressUpdate = 0;
      const blob = await new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = (event) => {
          if (event.data.size > 0) chunks.push(event.data);
        };
        recorder.onerror = () => {
          stopRecording();
          reject(new Error("The video encoder stopped unexpectedly."));
        };
        recorder.onstop = () => {
          cancelAnimationFrame(animationFrame);
          const result = new Blob(chunks, { type: recorder.mimeType || mimeType });
          if (result.size === 0) {
            reject(new Error("The video encoder produced an empty file."));
          } else {
            resolve(result);
          }
        };

        const stopRecording = () => {
          if (recorder.state === "recording") recorder.stop();
        };
        const drawFrame = () => {
          if (video.paused && !video.ended) {
            stopRecording();
            reject(new Error("Video playback stopped before compression finished."));
            return;
          }
          if (video.ended || video.currentTime >= duration) {
            stopRecording();
            return;
          }

          try {
            ctx.drawImage(video, 0, 0, w, h);
          } catch {
            stopRecording();
            reject(new Error("Could not read frames from this video."));
            return;
          }

          const now = performance.now();
          if (now - lastProgressUpdate >= 250) {
            setCompressProgress(Math.min(99, Math.round((video.currentTime / duration) * 100)));
            lastProgressUpdate = now;
          }
          animationFrame = requestAnimationFrame(drawFrame);
        };

        recorder.start(250);
        video.play().then(drawFrame).catch(() => {
          stopRecording();
          reject(new Error("Playback was blocked. Tap Compress again to retry."));
        });
      });

      const blobUrl = URL.createObjectURL(blob);
      setCompressedBlob(blob);
      setCompressedSize(blob.size);
      setCompressedUrl(blobUrl);
      setHasCompressed(true);
      setCompressProgress(100);
    } catch (e) {
      console.error("Video compression error:", e);
      setCompressProgress(0);
      toast({
        title: "Compression Error",
        description: e instanceof Error ? e.message : "Could not compress this video file.",
        variant: "destructive",
      });
    } finally {
      const cachedAudio = mediaAudioCache.get(video);
      if (cachedAudio) cachedAudio.speakerGain.gain.value = 1;
      video.muted = true;
      stream?.getVideoTracks().forEach((track) => track.stop());
      setIsCompressing(false);
    }
  };

  const handleDownloadCompressed = async () => {
    if (!nativeCompressedId && !compressedBlob) return;

    const targetFolder = folderName || getStoredFolderName() || "HutaoTik Downloads";
    if (!folderName && onOpenFolderPicker) {
      onOpenFolderPicker();
      return;
    }

    setIsExporting(true);
    setExportProgress({ percent: 0, status: "Saving compressed MP4…" });
    try {
      let savedFilename: string;
      if (nativeCompressedId) {
        const filename = `Taocompress_${Date.now()}.mp4`;
        const res = await saveCompressedVideoNative(
          nativeCompressedId,
          filename,
          targetFolder,
          setExportProgress,
        );
        savedFilename = res.filename;
      } else if (compressedBlob) {
        const extension = compressedBlob.type.includes("mp4") ? "mp4" : "webm";
        savedFilename = `Taocompress_${Date.now()}.${extension}`;
        await saveBlobToDevice(compressedBlob, savedFilename, targetFolder, setExportProgress, {
          startPercent: 0,
          endPercent: 100,
        });
      } else {
        return;
      }

      setDownloadSuccessInfo({ filename: savedFilename, folder: targetFolder });
      toast({
        title: "Taocompress Export Complete!",
        description: `Saved compatible MP4 to Movies/${targetFolder}/${savedFilename}`,
      });
    } catch (e) {
      console.error("Video export error:", e);
      toast({
        title: "Export Failed",
        description: e instanceof Error ? e.message : "Could not save compressed video.",
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
      setExportProgress({ percent: 0 });
    }
  };

  const handleShareCompressed = () => {
    if (!nativeCompressedId) return;
    const filename = `Taocompress_${Date.now()}.mp4`;
    const ok = shareCompressedVideoNative(nativeCompressedId, filename);
    if (!ok) {
      toast({
        title: "Could not open Share menu",
        description: "Save the video first, then share it from your Gallery or Movies folder.",
        variant: "destructive",
      });
    }
  };

  const savedPercent = originalSize > 0 && compressedSize > 0
    ? Math.max(0, Math.round(((originalSize - compressedSize) / originalSize) * 100))
    : 0;

  const PRESET_LABELS: Record<"balanced" | "small" | "high", string> = {
    balanced: "Balanced (~50% smaller)",
    small: "Smallest File (~70% smaller)",
    high: "High Quality (~30% smaller)",
  };

  return (
    <div className="bg-card rounded-3xl border border-border/75 overflow-hidden shadow-sm p-4 sm:p-6 space-y-5">
      {/* Sub-mode Switcher: Video Compressor / Presets / Batch Images */}
      <div
        role="tablist"
        aria-label="Compressor mode"
        className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-muted/45"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subMode === "video"}
          data-testid="tao-compressor-mode-video"
          onClick={() => setSubMode("video")}
          className={`flex min-h-[42px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            subMode === "video"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Archive className="w-3.5 h-3.5 shrink-0" />
          <span>Video</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subMode === "presets"}
          data-testid="tao-compressor-mode-presets"
          onClick={() => setSubMode("presets")}
          className={`flex min-h-[42px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            subMode === "presets"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Maximize2 className="w-3.5 h-3.5 shrink-0" />
          <span>Presets</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subMode === "batch"}
          data-testid="tao-compressor-mode-batch"
          onClick={() => setSubMode("batch")}
          className={`flex min-h-[42px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            subMode === "batch"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Images className="w-3.5 h-3.5 shrink-0" />
          <span>Batch</span>
        </button>
      </div>

      <div
        data-testid="tao-compressor-panel-video"
        hidden={subMode !== "video"}
        aria-hidden={subMode !== "video"}
        className={subMode === "video" ? "space-y-5" : "hidden"}
      >
      <canvas ref={canvasRef} className="hidden" />
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleVideoUpload}
        accept="video/*"
        className="sr-only"
        disabled={isCompressing || isExporting}
      />

      {/* Upload Box */}
      {!videoSrc ? (
        <button
          type="button"
          onClick={() => void handleOpenPicker()}
          className="w-full min-h-[210px] rounded-2xl border border-dashed border-primary/35 bg-primary/[0.04] hover:bg-primary/[0.08] hover:border-primary/60 transition-all px-6 py-10 flex flex-col items-center justify-center text-center gap-3.5 cursor-pointer"
        >
          <div className="w-14 h-14 rounded-2xl bg-primary/12 flex items-center justify-center text-primary">
            <Upload className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <p className="text-base font-bold text-foreground">Select a video to compress</p>
            <p className="text-xs text-muted-foreground">
              MP4, MOV, or WebM · Exports H.264 MP4
            </p>
          </div>
        </button>
      ) : (
        <div className="space-y-5">
          {/* Flat Source File Header + Studio Video Player */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-border/60">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-10 h-10 rounded-xl bg-primary/12 text-primary flex items-center justify-center shrink-0">
                  <FileVideo className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-foreground truncate">
                    {selectedFile?.name || "Original Video File"}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5 text-xs">
                    <span className="text-muted-foreground font-mono tabular-nums">
                      {formatBytes(originalSize)}
                    </span>
                    {hasCompressed && compressedSize > 0 && (
                      <>
                        <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <span className="font-mono font-bold text-emerald-400 tabular-nums">
                          {formatBytes(compressedSize)} (-{savedPercent}%)
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isCompressing || isExporting}
                  onClick={() => void handleOpenPicker()}
                  className="h-9 px-3 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Change
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={isCompressing || isExporting}
                  onClick={() => {
                    if (videoSrc) URL.revokeObjectURL(videoSrc);
                    clearCompressedOutput();
                    setSelectedFile(null);
                    setVideoSrc(null);
                    setOriginalSize(0);
                    setCompressProgress(0);
                  }}
                  aria-label="Clear selected video"
                  className="h-9 w-9 rounded-xl text-muted-foreground hover:text-destructive cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            </div>

            <div className="relative rounded-2xl overflow-hidden">
              <CustomVideoPreview
                ref={videoRef}
                src={compressedUrl || videoSrc}
                title={selectedFile?.name || "Compressed Video"}
                subtitle={
                  compressedUrl
                    ? `Compressed · ${formatBytes(compressedSize)} (-${savedPercent}%)`
                    : `Original · ${formatBytes(originalSize)}`
                }
                size="large"
                hideControls={isCompressing}
              />
              {isCompressing && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center p-6 space-y-3 bg-black/80 backdrop-blur-sm">
                  <Loader2 className="w-8 h-8 text-primary animate-spin" />
                  <div className="w-full max-w-xs space-y-1.5 text-center">
                    <p className="text-xs font-bold text-primary flex items-center justify-between gap-2 font-mono">
                      <span className="truncate">{compressStatus}</span>
                      <span className="shrink-0 tabular-nums">{compressProgress}%</span>
                    </p>
                    <div className="w-full bg-white/15 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-primary h-full rounded-full transition-all duration-300"
                        style={{ width: `${compressProgress}%` }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Preset & Resolution Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-muted-foreground">
                Preset
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isCompressing || isExporting}
                    className="w-full h-11 justify-between rounded-xl border-border/80 bg-background/60 px-3.5 text-xs font-semibold hover:border-primary/45 hover:bg-primary/5 cursor-pointer"
                  >
                    <span className="truncate">{PRESET_LABELS[preset]}</span>
                    <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-[var(--radix-dropdown-menu-trigger-width)]"
                >
                  {(["balanced", "small", "high"] as const).map((p) => (
                    <DropdownMenuItem
                      key={p}
                      onSelect={() => applyPreset(p)}
                      className="flex items-center justify-between text-xs font-semibold cursor-pointer"
                    >
                      <span>{PRESET_LABELS[p]}</span>
                      {preset === p && <Check className="h-4 w-4 text-primary shrink-0" />}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-muted-foreground">
                Max resolution
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isCompressing || isExporting}
                    className="w-full h-11 justify-between rounded-xl border-border/80 bg-background/60 px-3.5 text-xs font-semibold hover:border-primary/45 hover:bg-primary/5 cursor-pointer"
                  >
                    <span>{targetScale === "100%" ? "Original (100%)" : targetScale}</span>
                    <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-[var(--radix-dropdown-menu-trigger-width)]"
                >
                  {(["100%", "720p", "480p", "360p"] as const).map((scale) => (
                    <DropdownMenuItem
                      key={scale}
                      onSelect={() => {
                        markSettingsDirty();
                        setTargetScale(scale);
                      }}
                      className="flex items-center justify-between text-xs font-semibold cursor-pointer"
                    >
                      <span>{scale === "100%" ? "Original (100%)" : scale}</span>
                      {targetScale === scale && <Check className="h-4 w-4 text-primary shrink-0" />}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <div className="rounded-2xl bg-muted/35 px-4 py-3.5 space-y-2">
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-foreground">Compression level (CRF)</span>
              <span className="text-primary font-mono tabular-nums">{crfQuality}</span>
            </div>
            <Slider
              value={[crfQuality]}
              disabled={isCompressing || isExporting}
              onValueChange={(v) => {
                markSettingsDirty();
                setCrfQuality(v[0]);
              }}
              min={18}
              max={32}
              step={1}
            />
          </div>

          {/* Compress Action Button */}
          {!hasCompressed && (
            <Button
              type="button"
              onClick={compressVideo}
              disabled={isCompressing}
              className="w-full h-12 text-sm font-bold rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              {isCompressing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Compressing… {compressProgress}%</span>
                </>
              ) : (
                <>
                  <Archive className="w-4 h-4" />
                  <span>Compress Video</span>
                </>
              )}
            </Button>
          )}

          {/* Saving Export Progress */}
          {isExporting && (
            <DownloadProgressCard
              title={`Saving compressed MP4 to ${folderName || getStoredFolderName() || "HutaoTik Downloads"}…`}
              progress={exportProgress}
              className=""
            />
          )}

          {/* Export Success Visual */}
          {downloadSuccessInfo && !isExporting && (
            <div className="bg-emerald-500/10 rounded-2xl px-3.5 py-3 flex items-start gap-2.5 animate-success-pop">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-emerald-400 truncate">
                  Saved {downloadSuccessInfo.filename}
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-1">
                  <FolderCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span className="truncate">{downloadSuccessInfo.folder}</span>
                </p>
              </div>
            </div>
          )}

          {/* Save / Share Actions */}
          {hasCompressed && (
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <Button
                type="button"
                onClick={handleDownloadCompressed}
                disabled={isCompressing || isExporting}
                className="h-12 rounded-2xl font-bold text-xs gap-1.5 cursor-pointer"
              >
                {isExporting ? (
                  <>
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                    <span className="truncate">Saving… {exportProgress.percent}%</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4 shrink-0" />
                    <span className="truncate">Save MP4</span>
                  </>
                )}
              </Button>

              {nativeCompressedId ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleShareCompressed}
                  disabled={isCompressing || isExporting}
                  className="h-12 rounded-2xl font-bold text-xs gap-1.5 border-primary/35 text-primary hover:bg-primary/10 cursor-pointer"
                >
                  <Share2 className="w-4 h-4 shrink-0" />
                  <span>Share</span>
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => markSettingsDirty()}
                  disabled={isCompressing || isExporting}
                  className="h-12 rounded-2xl font-bold text-xs gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4 shrink-0" />
                  <span>Re-compress</span>
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      </div>

      <div
        data-testid="taotools-panel-presetsizer"
        hidden={subMode !== "presets"}
        aria-hidden={subMode !== "presets"}
        className={subMode === "presets" ? "" : "hidden"}
      >
        <TaoPresetSizerSection
          embedded
          folderName={folderName ?? null}
          onOpenFolderPicker={onOpenFolderPicker ?? (() => {})}
        />
      </div>

      <div
        data-testid="taotools-panel-batchimages"
        hidden={subMode !== "batch"}
        aria-hidden={subMode !== "batch"}
        className={subMode === "batch" ? "" : "hidden"}
      >
        <TaoBatchImagesSection
          embedded
          folderName={folderName ?? null}
          onOpenFolderPicker={onOpenFolderPicker ?? (() => {})}
        />
      </div>
    </div>
  );
}
