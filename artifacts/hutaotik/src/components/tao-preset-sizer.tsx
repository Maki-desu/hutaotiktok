import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Upload,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { saveBlobToDevice } from "@/lib/download-folder";
import { emitMascotReaction } from "@/lib/companion-quotes";
import {
  calculateTargetVideoBitrate,
  computeContainFitRect,
  computeCoverCropRect,
  formatBytesCompact,
  PRESET_SIZER_OPTIONS,
  type PresetSizerId,
  type PresetSizerOption,
} from "@/lib/tao-studio-tools";
import { useToast } from "@/hooks/use-toast";

interface Props {
  folderName: string | null;
  onOpenFolderPicker: () => void;
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode image file."));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Image encoding failed."))),
      mime,
      quality,
    );
  });
}

export function TaoPresetSizerSection({ folderName }: Props) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [selectedPresetId, setSelectedPresetId] = useState<PresetSizerId>("discord-10mb");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [result, setResult] = useState<{
    filename: string;
    size: number;
    blob: Blob;
  } | null>(null);

  const activePreset: PresetSizerOption =
    PRESET_SIZER_OPTIONS.find((p) => p.id === selectedPresetId) ?? PRESET_SIZER_OPTIONS[0];
  const isVideoFile = Boolean(
    file && (file.type.startsWith("video/") || /\.(mp4|mov|webm|mkv|m4v)$/i.test(file.name)),
  );

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFilePick = (nextFile: File | null) => {
    if (!nextFile) return;
    const ok =
      nextFile.type.startsWith("image/") ||
      nextFile.type.startsWith("video/") ||
      /\.(png|jpe?g|webp|gif|mp4|mov|webm|mkv)$/i.test(nextFile.name);
    if (!ok) {
      toast({
        title: "Unsupported file",
        description: "Pick any image (JPG, PNG, WebP) or video (MP4, MOV, WebM).",
        variant: "destructive",
      });
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(nextFile);
    setPreviewUrl(URL.createObjectURL(nextFile));
    setResult(null);
    setProgressPct(0);
  };

  const processImagePreset = async (sourceFile: File, preset: PresetSizerOption): Promise<{ blob: Blob; ext: string }> => {
    setProgressPct(25);
    const img = await loadImageFromFile(sourceFile);
    const canvas = document.createElement("canvas");
    const dstW = preset.targetWidth ?? Math.min(img.naturalWidth, preset.id === "discord-10mb" ? 1920 : 2560);
    const dstH = preset.targetHeight ?? Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * dstW);
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable.");

    if (preset.targetWidth && preset.targetHeight) {
      if (preset.fitMode === "contain") {
        ctx.clearRect(0, 0, dstW, dstH);
        const fit = computeContainFitRect(img.naturalWidth, img.naturalHeight, dstW, dstH);
        ctx.drawImage(img, fit.dx, fit.dy, fit.dw, fit.dh);
      } else {
        const crop = computeCoverCropRect(img.naturalWidth, img.naturalHeight, dstW, dstH);
        ctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, dstW, dstH);
      }
    } else {
      ctx.drawImage(img, 0, 0, dstW, dstH);
    }

    setProgressPct(65);
    const fmt = preset.outputImageFormat ?? "jpeg";
    const mime = fmt === "png" ? "image/png" : fmt === "webp" ? "image/webp" : "image/jpeg";
    const ext = fmt === "jpeg" ? "jpg" : fmt;

    let quality = 0.9;
    let blob = await canvasToBlob(canvas, mime, fmt === "png" ? undefined : quality);

    if (preset.maxBytes && blob.size > preset.maxBytes && fmt !== "png") {
      while (quality > 0.35 && blob.size > preset.maxBytes) {
        quality -= 0.1;
        blob = await canvasToBlob(canvas, mime, quality);
      }
    } else if (preset.maxBytes && blob.size > preset.maxBytes && fmt === "png") {
      // Sticker 512x512 exceeding 512KB -> fallback to WebP transparent for crisp sticker size
      const webpBlob = await canvasToBlob(canvas, "image/webp", 0.88);
      if (webpBlob.size < blob.size) {
        return { blob: webpBlob, ext: "webp" };
      }
    }

    setProgressPct(95);
    return { blob, ext };
  };

  const processVideoPreset = async (sourceFile: File, preset: PresetSizerOption): Promise<{ blob: Blob; ext: string }> => {
    setProgressPct(10);
    const url = URL.createObjectURL(sourceFile);
    const videoEl = document.createElement("video");
    videoEl.src = url;
    videoEl.playsInline = true;
    videoEl.preload = "auto";
    videoEl.muted = false;
    videoEl.volume = 0.001;

    try {
      await new Promise<void>((resolve, reject) => {
        videoEl.onloadedmetadata = () => resolve();
        videoEl.onerror = () => reject(new Error("Could not decode video file."));
      });

      const srcW = videoEl.videoWidth || 1280;
      const srcH = videoEl.videoHeight || 720;
      const dstW = preset.targetWidth ?? (preset.id === "discord-10mb" ? Math.min(srcW, 1280) : Math.min(srcW, 1920));
      const dstH = preset.targetHeight ?? Math.max(2, Math.round((srcH / Math.max(1, srcW)) * dstW) & ~1);

      const canvas = document.createElement("canvas");
      canvas.width = dstW;
      canvas.height = dstH;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable.");

      const videoStream = canvas.captureStream(30);
      const tracks = [...videoStream.getVideoTracks()];
      const maybeCapture = videoEl as HTMLVideoElement & {
        captureStream?: () => MediaStream;
        mozCaptureStream?: () => MediaStream;
      };
      const elStream = maybeCapture.captureStream?.() ?? maybeCapture.mozCaptureStream?.();
      if (elStream) {
        for (const aTrack of elStream.getAudioTracks()) {
          tracks.push(aTrack);
        }
      }
      const combined = new MediaStream(tracks);

      const videoBitsPerSecond = preset.maxBytes
        ? calculateTargetVideoBitrate(videoEl.duration || 15, preset.maxBytes)
        : 4_500_000;

      const mimeCandidate = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
        ? "video/webm;codecs=vp9,opus"
        : MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")
          ? "video/webm;codecs=vp8,opus"
          : "video/webm";

      const recorder = new MediaRecorder(combined, {
        mimeType: mimeCandidate,
        videoBitsPerSecond,
        audioBitsPerSecond: 96_000,
      });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      const done = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeCandidate }));
        recorder.onerror = () => reject(new Error("Preset video export failed."));
      });

      const crop =
        preset.targetWidth && preset.targetHeight
          ? computeCoverCropRect(srcW, srcH, dstW, dstH)
          : { sx: 0, sy: 0, sw: srcW, sh: srcH };

      recorder.start(250);
      await videoEl.play();
      const total = Math.max(0.5, videoEl.duration || 5);
      await new Promise<void>((resolve) => {
        const draw = () => {
          if (videoEl.paused || videoEl.ended) {
            resolve();
            return;
          }
          ctx.drawImage(videoEl, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, dstW, dstH);
          setProgressPct(Math.min(94, Math.max(12, Math.round((videoEl.currentTime / total) * 90))));
          requestAnimationFrame(draw);
        };
        videoEl.onended = () => resolve();
        requestAnimationFrame(draw);
      });

      if (recorder.state !== "inactive") recorder.stop();
      const blob = await done;
      setProgressPct(98);
      return { blob, ext: "webm" };
    } finally {
      videoEl.pause();
      URL.revokeObjectURL(url);
    }
  };

  const handleApplyPreset = async () => {
    if (!file) return;
    if (activePreset.mediaKind === "image" && isVideoFile) {
      toast({
        title: "Image preset selected",
        description: `${activePreset.label} works on photos/images. Choose a photo or pick a video-compatible preset.`,
        variant: "destructive",
      });
      return;
    }

    setProcessing(true);
    setProgressPct(8);
    setResult(null);
    try {
      const { blob, ext } = isVideoFile
        ? await processVideoPreset(file, activePreset)
        : await processImagePreset(file, activePreset);

      const base = file.name.replace(/\.[^.]+$/, "").replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").trim().slice(0, 50) || "media";
      const filename = `${base}_${activePreset.id}.${ext}`;
      await saveBlobToDevice(blob, filename, folderName || "HutaoTik Downloads");
      setResult({ filename, size: blob.size, blob });
      setProgressPct(100);
      emitMascotReaction("download_complete");
      toast({
        title: `${activePreset.label} Ready!`,
        description: `${filename} (${formatBytesCompact(blob.size)})`,
      });
    } catch (err) {
      toast({
        title: "Preset resize failed",
        description: err instanceof Error ? err.message : "Could not apply this preset.",
        variant: "destructive",
      });
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="bg-card rounded-2xl border border-border/80 p-4 sm:p-5 space-y-4 shadow-sm">
      <div>
        <h2 className="text-sm sm:text-base font-bold text-foreground">
          Discord, TikTok &amp; Avatar Preset Sizer
        </h2>
        <p className="text-xs text-muted-foreground">
          One-tap compress or resize photos &amp; videos for Discord 10 MB / 50 MB, 1:1 PFPs, 16:9 / 9:16 wallpapers, or 512×512 stickers.
        </p>
      </div>

      {/* 6 One-Tap Preset Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {PRESET_SIZER_OPTIONS.map((preset) => {
          const active = selectedPresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`preset-card-${preset.id}`}
              onClick={() => setSelectedPresetId(preset.id)}
              className={`rounded-xl border p-3 text-left transition-all cursor-pointer space-y-1 ${
                active
                  ? "border-primary bg-primary/12 shadow-sm"
                  : "border-border/80 bg-secondary/35 hover:border-primary/45"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-bold text-foreground leading-tight">{preset.label}</span>
              </div>
              <span className="inline-block rounded-md bg-background/80 border border-border/70 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-primary">
                {preset.badge}
              </span>
              <p className="text-[10.5px] text-muted-foreground leading-snug line-clamp-2">
                {preset.summary}
              </p>
            </button>
          );
        })}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => handleFilePick(e.target.files?.[0] ?? null)}
      />

      {!file ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleFilePick(e.dataTransfer.files?.[0] ?? null);
          }}
          className="w-full rounded-2xl border-2 border-dashed border-border hover:border-primary/60 bg-secondary/25 hover:bg-secondary/45 transition-colors p-7 text-center flex flex-col items-center justify-center gap-2 cursor-pointer"
        >
          <div className="w-10 h-10 rounded-2xl bg-primary/12 text-primary flex items-center justify-center">
            <Upload className="w-5 h-5" />
          </div>
          <p className="text-sm font-bold text-foreground">Drop a photo or video to size</p>
          <p className="text-xs text-muted-foreground">
            Active preset: <span className="text-primary font-semibold">{activePreset.label} ({activePreset.badge})</span>
          </p>
        </button>
      ) : (
        <div className="rounded-xl border border-border/80 bg-secondary/25 p-3 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
                {isVideoFile ? <Video className="w-4 h-4" /> : <ImageIcon className="w-4 h-4" />}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground truncate">{file.name}</p>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  Original: {formatBytesCompact(file.size)}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => inputRef.current?.click()}
              className="h-8 text-xs rounded-lg cursor-pointer shrink-0"
            >
              Swap File
            </Button>
          </div>

          {previewUrl &&
            (isVideoFile ? (
              <video src={previewUrl} controls className="w-full max-h-52 rounded-xl bg-black/80 object-contain" />
            ) : (
              <img src={previewUrl} alt="Selected preview" className="w-full max-h-52 rounded-xl bg-black/40 object-contain" />
            ))}

          {processing && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                  Applying {activePreset.label}…
                </span>
                <span className="font-bold text-primary tabular-nums">{progressPct}%</span>
              </div>
              <div className="h-2 rounded-full bg-secondary overflow-hidden">
                <div className="h-full bg-primary transition-all duration-200" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
          )}

          {result && !processing && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-300 truncate">{result.filename}</p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {formatBytesCompact(file.size)} → <strong className="text-emerald-300">{formatBytesCompact(result.size)}</strong>
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void saveBlobToDevice(result.blob, result.filename, folderName || "HutaoTik Downloads")}
                className="h-8 text-xs gap-1.5 shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Save Again
              </Button>
            </div>
          )}

          <Button
            type="button"
            disabled={processing}
            onClick={() => void handleApplyPreset()}
            className="w-full h-11 rounded-xl font-bold text-sm gap-2 cursor-pointer"
          >
            {processing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Exporting {activePreset.label}…</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-4 h-4" />
                <span>Export {activePreset.label} ({activePreset.badge})</span>
              </>
            )}
          </Button>
        </div>
      )}
    </div>
  );
}
