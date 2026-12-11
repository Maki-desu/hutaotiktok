import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileAudio,
  Film,
  Loader2,
  Music,
  Upload,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { saveBlobToDevice } from "@/lib/download-folder";
import { emitMascotReaction } from "@/lib/companion-quotes";
import { encodePcmToWavBuffer, formatBytesCompact } from "@/lib/tao-studio-tools";
import { useToast } from "@/hooks/use-toast";

type AudioMuteMode = "extract-audio" | "mute-video";
type AudioExportFormat = "wav" | "mp3";

interface Props {
  folderName: string | null;
  onOpenFolderPicker: () => void;
}

function pickSupportedVideoMime(): { mimeType: string; ext: string } {
  const candidates = [
    { mimeType: "video/mp4;codecs=avc1", ext: "mp4" },
    { mimeType: "video/webm;codecs=vp9", ext: "webm" },
    { mimeType: "video/webm;codecs=vp8", ext: "webm" },
    { mimeType: "video/webm", ext: "webm" },
  ];
  if (typeof MediaRecorder !== "undefined") {
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    }
  }
  return { mimeType: "video/webm", ext: "webm" };
}

function pickSupportedAudioMime(): { mimeType: string; ext: string } {
  const candidates = [
    { mimeType: "audio/mp4", ext: "m4a" },
    { mimeType: "audio/webm;codecs=opus", ext: "webm" },
    { mimeType: "audio/webm", ext: "webm" },
  ];
  if (typeof MediaRecorder !== "undefined") {
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    }
  }
  return { mimeType: "audio/webm", ext: "webm" };
}

export function TaoAudioMuteSection({ folderName }: Props) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<AudioMuteMode>("extract-audio");
  const [audioFormat, setAudioFormat] = useState<AudioExportFormat>("wav");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState<number>(0);
  const [processing, setProcessing] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [statusText, setStatusText] = useState("");
  const [outputInfo, setOutputInfo] = useState<{
    filename: string;
    size: number;
    blob: Blob;
    blobUrl: string;
    kind: "audio" | "video";
  } | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (outputInfo?.blobUrl) URL.revokeObjectURL(outputInfo.blobUrl);
    };
  }, [outputInfo?.blobUrl]);

  const handleSelectFile = (nextFile: File | null) => {
    if (!nextFile) return;
    if (!nextFile.type.startsWith("video/") && !/\.(mp4|mov|webm|mkv|m4v)$/i.test(nextFile.name)) {
      toast({
        title: "Choose a video file",
        description: "Pick an MP4, MOV, WebM, or MKV video to extract audio or mute.",
        variant: "destructive",
      });
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (outputInfo?.blobUrl) URL.revokeObjectURL(outputInfo.blobUrl);
    setOutputInfo(null);
    setFile(nextFile);
    setPreviewUrl(URL.createObjectURL(nextFile));
    setDurationSec(0);
    setProgressPct(0);
    setStatusText("");
  };

  const extractAudioLocal = async (sourceFile: File): Promise<{ blob: Blob; ext: string }> => {
    setStatusText("Decoding audio track from video…");
    setProgressPct(25);
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    try {
      const arrayBuf = await sourceFile.arrayBuffer();
      setProgressPct(52);
      const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
      setProgressPct(78);

      if (audioFormat === "wav") {
        setStatusText("Encoding crisp lossless WAV…");
        const channels: Float32Array[] = [];
        const channelCount = Math.min(2, audioBuffer.numberOfChannels);
        for (let ch = 0; ch < channelCount; ch++) {
          channels.push(audioBuffer.getChannelData(ch));
        }
        const wavBuffer = encodePcmToWavBuffer(channels, audioBuffer.sampleRate);
        setProgressPct(95);
        return { blob: new Blob([wavBuffer], { type: "audio/wav" }), ext: "wav" };
      }

      // Compact audio export: play decoded AudioBuffer into MediaStreamDestination for crisp compact audio
      setStatusText("Encoding compact audio stream…");
      const { mimeType, ext } = pickSupportedAudioMime();
      if (typeof MediaRecorder === "undefined" || typeof ctx.createMediaStreamDestination !== "function") {
        const channels: Float32Array[] = [];
        for (let ch = 0; ch < Math.min(2, audioBuffer.numberOfChannels); ch++) {
          channels.push(audioBuffer.getChannelData(ch));
        }
        const wavBuffer = encodePcmToWavBuffer(channels, audioBuffer.sampleRate);
        return { blob: new Blob([wavBuffer], { type: "audio/wav" }), ext: "wav" };
      }

      const dest = ctx.createMediaStreamDestination();
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(dest);

      const recorder = new MediaRecorder(dest.stream, { mimeType, audioBitsPerSecond: 192_000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const done = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
        recorder.onerror = () => reject(new Error("Audio recording failed."));
      });

      recorder.start(250);
      source.start();
      source.onended = () => {
        if (recorder.state !== "inactive") recorder.stop();
      };
      const recordedBlob = await done;
      setProgressPct(96);
      return { blob: recordedBlob, ext };
    } finally {
      await ctx.close().catch(() => {});
    }
  };

  const muteVideoLocal = async (sourceFile: File): Promise<{ blob: Blob; ext: string }> => {
    setStatusText("Preparing silent video render…");
    setProgressPct(10);
    const objectUrl = URL.createObjectURL(sourceFile);
    const videoEl = document.createElement("video");
    videoEl.src = objectUrl;
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.preload = "auto";

    try {
      await new Promise<void>((resolve, reject) => {
        videoEl.onloadedmetadata = () => resolve();
        videoEl.onerror = () => reject(new Error("Could not decode this video in your browser."));
      });

      const width = videoEl.videoWidth || 1280;
      const height = videoEl.videoHeight || 720;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx2d = canvas.getContext("2d");
      if (!ctx2d) throw new Error("Canvas 2D context unavailable.");

      const stream = canvas.captureStream(30);
      const { mimeType, ext } = pickSupportedVideoMime();
      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 4_500_000,
      });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const finished = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
        recorder.onerror = () => reject(new Error("Silent video encoding failed."));
      });

      setStatusText("Stripping audio track…");
      recorder.start(250);
      await videoEl.play();

      const total = Math.max(0.5, videoEl.duration || durationSec || 5);
      await new Promise<void>((resolve) => {
        const draw = () => {
          if (videoEl.paused || videoEl.ended) {
            resolve();
            return;
          }
          ctx2d.drawImage(videoEl, 0, 0, width, height);
          const pct = Math.min(94, Math.max(12, Math.round((videoEl.currentTime / total) * 90)));
          setProgressPct(pct);
          requestAnimationFrame(draw);
        };
        videoEl.onended = () => resolve();
        requestAnimationFrame(draw);
      });

      if (recorder.state !== "inactive") recorder.stop();
      const blob = await finished;
      setProgressPct(98);
      return { blob, ext };
    } finally {
      videoEl.pause();
      URL.revokeObjectURL(objectUrl);
    }
  };

  const handleRun = async () => {
    if (!file) return;
    setProcessing(true);
    setProgressPct(5);
    setOutputInfo(null);

    try {
      const baseName = file.name.replace(/\.[^.]+$/, "").replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").trim().slice(0, 60) || "video";
      if (mode === "extract-audio") {
        const { blob, ext } = await extractAudioLocal(file);
        const filename = `${baseName}_audio.${ext}`;
        await saveBlobToDevice(blob, filename, folderName || "HutaoTik Downloads");
        setOutputInfo({
          filename,
          size: blob.size,
          blob,
          blobUrl: URL.createObjectURL(blob),
          kind: "audio",
        });
        emitMascotReaction("download_complete");
        toast({ title: "Audio Extracted!", description: `${filename} (${formatBytesCompact(blob.size)})` });
      } else {
        const { blob, ext } = await muteVideoLocal(file);
        const filename = `${baseName}_muted.${ext}`;
        await saveBlobToDevice(blob, filename, folderName || "HutaoTik Downloads");
        setOutputInfo({
          filename,
          size: blob.size,
          blob,
          blobUrl: URL.createObjectURL(blob),
          kind: "video",
        });
        emitMascotReaction("download_complete");
        toast({ title: "Muted Video Ready!", description: `${filename} (${formatBytesCompact(blob.size)})` });
      }
      setProgressPct(100);
    } catch (err) {
      toast({
        title: mode === "extract-audio" ? "Audio extraction failed" : "Mute video failed",
        description: err instanceof Error ? err.message : "Could not process this video file.",
        variant: "destructive",
      });
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="bg-card rounded-2xl border border-border/80 p-4 sm:p-5 space-y-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-foreground">Video-to-Audio &amp; Mute Video</h2>
          <p className="text-xs text-muted-foreground">
            Extract crisp WAV / compressed audio from a local video, or strip audio to create silent edit clips.
          </p>
        </div>
      </div>

      {/* Mode toggle */}
      <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-secondary/60 border border-border/70">
        <button
          type="button"
          data-testid="audiomute-mode-extract"
          onClick={() => setMode("extract-audio")}
          className={`flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-bold transition-all cursor-pointer ${
            mode === "extract-audio"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Music className="w-4 h-4" />
          <span>Extract Audio</span>
        </button>
        <button
          type="button"
          data-testid="audiomute-mode-mute"
          onClick={() => setMode("mute-video")}
          className={`flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-bold transition-all cursor-pointer ${
            mode === "mute-video"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <VolumeX className="w-4 h-4" />
          <span>Mute Video</span>
        </button>
      </div>

      {/* Dropzone */}
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
      />

      {!file ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleSelectFile(e.dataTransfer.files?.[0] ?? null);
          }}
          className="w-full rounded-2xl border-2 border-dashed border-border hover:border-primary/60 bg-secondary/25 hover:bg-secondary/45 transition-colors p-8 text-center flex flex-col items-center justify-center gap-2 cursor-pointer"
        >
          <div className="w-11 h-11 rounded-2xl bg-primary/12 text-primary flex items-center justify-center">
            <Upload className="w-5 h-5" />
          </div>
          <p className="text-sm font-bold text-foreground">Drop a local video or tap to browse</p>
          <p className="text-xs text-muted-foreground">MP4, MOV, WebM, MKV · processed privately on your device</p>
        </button>
      ) : (
        <div className="rounded-xl border border-border/80 bg-secondary/25 p-3 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
                <Film className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground truncate">{file.name}</p>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {formatBytesCompact(file.size)}
                  {durationSec > 0 ? ` · ${Math.round(durationSec)}s` : ""}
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
              Change Video
            </Button>
          </div>

          {previewUrl && (
            <video
              src={previewUrl}
              controls
              muted={mode === "mute-video"}
              onLoadedMetadata={(e) => setDurationSec(e.currentTarget.duration || 0)}
              className="w-full max-h-56 rounded-xl bg-black/80 object-contain"
            />
          )}

          {mode === "extract-audio" && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground">Format:</span>
              <button
                type="button"
                onClick={() => setAudioFormat("wav")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  audioFormat === "wav"
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-background/60 text-muted-foreground"
                }`}
              >
                WAV (Lossless Studio · Instant)
              </button>
              <button
                type="button"
                onClick={() => setAudioFormat("mp3")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  audioFormat === "mp3"
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-background/60 text-muted-foreground"
                }`}
              >
                Compact Audio (M4A / Opus)
              </button>
            </div>
          )}

          {processing && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                  {statusText || "Processing…"}
                </span>
                <span className="font-bold tabular-nums text-primary">{progressPct}%</span>
              </div>
              <div className="h-2 rounded-full bg-secondary overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {outputInfo && !processing && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-300 truncate">{outputInfo.filename}</p>
                  <p className="text-[11px] text-muted-foreground">{formatBytesCompact(outputInfo.size)} saved</p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  void saveBlobToDevice(outputInfo.blob, outputInfo.filename, folderName || "HutaoTik Downloads")
                }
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
            onClick={() => void handleRun()}
            className="w-full h-11 rounded-xl font-bold text-sm gap-2 cursor-pointer"
          >
            {processing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{mode === "extract-audio" ? "Extracting Audio…" : "Muting Video…"}</span>
              </>
            ) : mode === "extract-audio" ? (
              <>
                <FileAudio className="w-4 h-4" />
                <span>Extract {audioFormat === "wav" ? "Lossless WAV Audio" : "Compact Audio"}</span>
              </>
            ) : (
              <>
                <VolumeX className="w-4 h-4" />
                <span>Create Silent Muted Video</span>
              </>
            )}
          </Button>
        </div>
      )}
    </div>
  );
}
