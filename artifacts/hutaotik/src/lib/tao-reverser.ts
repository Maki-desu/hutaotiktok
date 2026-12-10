import type { ConvertedMediaOutput } from "@/lib/tao-converter-engine";
import { hasNativeVideoReverser, reverseVideoNative } from "@/lib/native-media";

export type ReverseAudioMode = "reverse" | "mute" | "keep";
export type ReversePlaybackMode = "reverse" | "boomerang";
export type ReverseSpeed = 0.5 | 1 | 1.5 | 2;

export interface ReverseModeOption {
  id: ReversePlaybackMode;
  label: string;
  description: string;
}

export interface ReverseAudioOption {
  id: ReverseAudioMode;
  label: string;
  description: string;
}

export const REVERSE_MODE_OPTIONS: ReverseModeOption[] = [
  {
    id: "reverse",
    label: "Reverse",
    description: "Play entire clip backwards from end to start",
  },
  {
    id: "boomerang",
    label: "Boomerang",
    description: "Forward playback seamlessly followed by reverse",
  },
];

export const REVERSE_AUDIO_OPTIONS: ReverseAudioOption[] = [
  {
    id: "reverse",
    label: "Reverse Audio",
    description: "Flip sound backwards in sync with video",
  },
  {
    id: "mute",
    label: "Mute Audio",
    description: "Remove audio track for clean visual playback",
  },
  {
    id: "keep",
    label: "Original Audio",
    description: "Keep original forward sound over reversed video",
  },
];

export const REVERSE_SPEED_OPTIONS: ReverseSpeed[] = [0.5, 1, 1.5, 2];

export function clampReverseSpeed(speed: number): ReverseSpeed {
  if (!Number.isFinite(speed)) return 1;
  let best: ReverseSpeed = 1;
  let bestDist = Infinity;
  for (const candidate of REVERSE_SPEED_OPTIONS) {
    const dist = Math.abs(candidate - speed);
    if (dist < bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

export function estimateReversedDuration(
  durationSeconds: number,
  speed: ReverseSpeed,
  mode: ReversePlaybackMode,
): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0;
  const safeSpeed = clampReverseSpeed(speed);
  const multiplier = mode === "boomerang" ? 2 : 1;
  return (durationSeconds * multiplier) / safeSpeed;
}

export function buildReversedFilename(
  originalName: string,
  extension: string,
  mode: ReversePlaybackMode = "reverse",
): string {
  const trimmed = (originalName || "video").trim();
  const dot = trimmed.lastIndexOf(".");
  const stem = (dot > 0 ? trimmed.slice(0, dot) : trimmed)
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const safeStem = stem || "video";
  const cleanExt = extension.replace(/^\.+/, "").toLowerCase() || "mp4";
  const suffix = mode === "boomerang" ? "boomerang" : "reversed";
  return `${safeStem}_${suffix}.${cleanExt}`;
}

export function buildReverseFilterSummary(
  mode: ReversePlaybackMode,
  audioMode: ReverseAudioMode,
  speed: ReverseSpeed,
): string {
  const parts: string[] = [mode === "boomerang" ? "Boomerang" : "Reversed"];
  if (speed !== 1) parts.push(`${speed}x speed`);
  if (audioMode === "reverse") parts.push("Reversed audio");
  else if (audioMode === "mute") parts.push("Muted");
  else parts.push("Original audio");
  return parts.join(" · ");
}

function getSupportedBrowserVideoMime(withAudio: boolean): { mimeType: string; extension: string } {
  if (typeof MediaRecorder !== "undefined") {
    const candidates: Array<{ mimeType: string; extension: string }> = withAudio
      ? [
          { mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", extension: "mp4" },
          { mimeType: "video/mp4", extension: "mp4" },
          { mimeType: "video/webm;codecs=vp9,opus", extension: "webm" },
          { mimeType: "video/webm;codecs=vp8,opus", extension: "webm" },
          { mimeType: "video/webm", extension: "webm" },
        ]
      : [
          { mimeType: "video/mp4;codecs=avc1.42E01E", extension: "mp4" },
          { mimeType: "video/mp4", extension: "mp4" },
          { mimeType: "video/webm;codecs=vp9", extension: "webm" },
          { mimeType: "video/webm;codecs=vp8", extension: "webm" },
          { mimeType: "video/webm", extension: "webm" },
        ];
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    }
  }
  return { mimeType: "", extension: "mp4" };
}

async function seekVideoToTime(video: HTMLVideoElement, targetTime: number): Promise<void> {
  const clamped = Math.max(0, Math.min(Math.max(0, (video.duration || 0) - 0.001), targetTime));
  if (Math.abs(video.currentTime - clamped) < 0.004 && video.readyState >= 2) {
    return;
  }
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener("seeked", finish);
      resolve();
    };
    const timer = window.setTimeout(finish, 900);
    video.addEventListener("seeked", finish, { once: true });
    try {
      video.currentTime = clamped;
    } catch {
      finish();
    }
  });
}

async function prepareProcessedAudioBuffer(
  file: File,
  audioMode: ReverseAudioMode,
  mode: ReversePlaybackMode,
): Promise<{ ctx: AudioContext; buffer: AudioBuffer } | null> {
  if (audioMode === "mute") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  const ctx = new AudioCtx();
  try {
    const raw = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(raw.slice(0));
    const channels = decoded.numberOfChannels;
    const len = decoded.length;
    if (channels <= 0 || len <= 0) {
      await ctx.close().catch(() => {});
      return null;
    }

    if (mode === "boomerang") {
      const out = ctx.createBuffer(channels, len * 2, decoded.sampleRate);
      for (let ch = 0; ch < channels; ch++) {
        const src = decoded.getChannelData(ch);
        const dst = out.getChannelData(ch);
        dst.set(src, 0);
        if (audioMode === "reverse") {
          for (let i = 0; i < len; i++) {
            dst[len + i] = src[len - 1 - i];
          }
        } else {
          dst.set(src, len);
        }
      }
      return { ctx, buffer: out };
    }

    if (audioMode === "reverse") {
      const out = ctx.createBuffer(channels, len, decoded.sampleRate);
      for (let ch = 0; ch < channels; ch++) {
        const src = decoded.getChannelData(ch);
        const dst = out.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          dst[i] = src[len - 1 - i];
        }
      }
      return { ctx, buffer: out };
    }

    return { ctx, buffer: decoded };
  } catch {
    await ctx.close().catch(() => {});
    return null;
  }
}

async function reverseVideoInBrowserFallback(
  file: File,
  options: {
    audioMode: ReverseAudioMode;
    speed: ReverseSpeed;
    mode: ReversePlaybackMode;
  },
  onProgress?: (percent: number, status?: string) => void,
): Promise<{ blob: Blob; mimeType: string; extension: string }> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = objectUrl;
  video.playsInline = true;
  video.muted = true;
  video.preload = "auto";

  let audioBundle: { ctx: AudioContext; buffer: AudioBuffer } | null = null;
  const capturedBitmaps: Array<ImageBitmap | HTMLCanvasElement> = [];

  try {
    onProgress?.(4, "Loading video metadata…");
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error("Timed out loading video for reversing.")),
        15000,
      );
      video.onloadeddata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("Could not decode this video in the browser."));
      };
    });

    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error("Could not read video duration.");
    }

    // Cap dimensions to 720p max in browser fallback so frame capture stays responsive and memory-safe
    let w = video.videoWidth || 640;
    let h = video.videoHeight || 360;
    const maxEdge = 720;
    if (Math.max(w, h) > maxEdge) {
      const ratio = maxEdge / Math.max(w, h);
      w = Math.round(w * ratio);
      h = Math.round(h * ratio);
    }
    w = Math.max(2, w & ~1);
    h = Math.max(2, h & ~1);

    const targetFps = duration <= 12 ? 20 : duration <= 25 ? 15 : 10;
    const maxFrames = 320;
    const frameCount = Math.max(2, Math.min(maxFrames, Math.ceil(duration * targetFps)));
    const effectiveFps = frameCount / duration;

    const captureCanvas = document.createElement("canvas");
    captureCanvas.width = w;
    captureCanvas.height = h;
    const captureCtx = captureCanvas.getContext("2d");
    if (!captureCtx) {
      throw new Error("2D canvas context is unavailable.");
    }

    onProgress?.(10, "Extracting frames…");
    for (let i = 0; i < frameCount; i++) {
      const t = frameCount === 1 ? 0 : (i / (frameCount - 1)) * Math.max(0.01, duration - 0.02);
      await seekVideoToTime(video, t);
      captureCtx.drawImage(video, 0, 0, w, h);

      if (typeof createImageBitmap === "function") {
        capturedBitmaps.push(await createImageBitmap(captureCanvas));
      } else {
        const frameCanvas = document.createElement("canvas");
        frameCanvas.width = w;
        frameCanvas.height = h;
        frameCanvas.getContext("2d")?.drawImage(captureCanvas, 0, 0);
        capturedBitmaps.push(frameCanvas);
      }

      if (i % 4 === 0 || i === frameCount - 1) {
        const pct = 10 + Math.round(((i + 1) / frameCount) * 44);
        onProgress?.(pct, `Extracting frame ${i + 1} of ${frameCount}…`);
      }
    }

    if (options.audioMode !== "mute") {
      onProgress?.(56, options.audioMode === "reverse" ? "Reversing audio track…" : "Preparing audio track…");
      audioBundle = await prepareProcessedAudioBuffer(file, options.audioMode, options.mode);
    }

    const playbackFrames: Array<ImageBitmap | HTMLCanvasElement> =
      options.mode === "boomerang"
        ? [...capturedBitmaps, ...[...capturedBitmaps].reverse().slice(1)]
        : [...capturedBitmaps].reverse();

    const outCanvas = document.createElement("canvas");
    outCanvas.width = w;
    outCanvas.height = h;
    const outCtx = outCanvas.getContext("2d");
    if (!outCtx || !outCanvas.captureStream) {
      throw new Error("Video recording is not supported in this browser.");
    }

    const outFps = Math.max(6, Math.min(30, Math.round(effectiveFps * options.speed)));
    const stream = outCanvas.captureStream(outFps);

    let audioSource: AudioBufferSourceNode | null = null;
    let hasAudioTrack = false;
    if (audioBundle) {
      try {
        if (audioBundle.ctx.state === "suspended") {
          await audioBundle.ctx.resume();
        }
        const dest = audioBundle.ctx.createMediaStreamDestination();
        audioSource = audioBundle.ctx.createBufferSource();
        audioSource.buffer = audioBundle.buffer;
        audioSource.playbackRate.value = options.speed;
        audioSource.connect(dest);
        const audioTrack = dest.stream.getAudioTracks()[0];
        if (audioTrack && audioTrack.readyState === "live") {
          stream.addTrack(audioTrack);
          hasAudioTrack = true;
        }
      } catch {
        hasAudioTrack = false;
      }
    }

    const chosen = getSupportedBrowserVideoMime(hasAudioTrack);
    if (!chosen.mimeType) {
      throw new Error(
        "Browser video encoding is unavailable here. Use the HutaoTik Android app for on-device FFmpeg reversing.",
      );
    }

    const recorder = new MediaRecorder(stream, {
      mimeType: chosen.mimeType,
      videoBitsPerSecond: 2_600_000,
      ...(hasAudioTrack ? { audioBitsPerSecond: 128_000 } : {}),
    });

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        const out = new Blob(chunks, { type: chosen.mimeType.split(";")[0] });
        if (out.size === 0) reject(new Error("Reversed video output was empty."));
        else resolve(out);
      };
      recorder.onerror = () => reject(new Error("Video encoder stopped unexpectedly."));
    });

    const frameIntervalMs = Math.max(16, Math.round(1000 / (effectiveFps * options.speed)));
    onProgress?.(60, options.mode === "boomerang" ? "Encoding boomerang video…" : "Encoding reversed video…");

    recorder.start(200);
    if (audioSource) {
      try {
        audioSource.start(0);
      } catch {
        /* ignore audio start failure */
      }
    }

    for (let i = 0; i < playbackFrames.length; i++) {
      outCtx.drawImage(playbackFrames[i], 0, 0, w, h);
      if (i % 4 === 0 || i === playbackFrames.length - 1) {
        const pct = 60 + Math.round(((i + 1) / playbackFrames.length) * 37);
        onProgress?.(
          Math.min(97, pct),
          options.mode === "boomerang" ? "Encoding boomerang video…" : "Encoding reversed video…",
        );
      }
      await new Promise<void>((r) => window.setTimeout(r, frameIntervalMs));
    }

    if (audioSource) {
      try {
        audioSource.stop();
      } catch {
        /* already stopped */
      }
    }
    if (recorder.state !== "inactive") recorder.stop();
    const outBlob = await donePromise;
    stream.getTracks().forEach((track) => track.stop());

    return {
      blob: outBlob,
      mimeType: chosen.mimeType.split(";")[0],
      extension: chosen.extension,
    };
  } finally {
    for (const frame of capturedBitmaps) {
      if ("close" in frame && typeof frame.close === "function") {
        frame.close();
      }
    }
    if (audioBundle) {
      await audioBundle.ctx.close().catch(() => {});
    }
    video.pause();
    video.removeAttribute("src");
    URL.revokeObjectURL(objectUrl);
  }
}

export async function runVideoReverse(params: {
  file: File;
  audioMode: ReverseAudioMode;
  speed: ReverseSpeed;
  mode: ReversePlaybackMode;
  durationSeconds?: number;
  onProgress?: (percent: number, status?: string) => void;
}): Promise<ConvertedMediaOutput> {
  const { file, audioMode, speed, mode, durationSeconds = 0, onProgress } = params;
  const safeSpeed = clampReverseSpeed(speed);
  const boomerang = mode === "boomerang";

  // Primary Android path: bundled on-device FFmpeg with full quality H.264 MP4 + reversed audio
  if (hasNativeVideoReverser()) {
    const ext = file.name.split(".").pop() || "mp4";
    const nativeOut = await reverseVideoNative(
      file,
      ext,
      {
        audioMode,
        speedMultiplier: safeSpeed,
        boomerang,
        durationSeconds,
      },
      onProgress,
    );
    return {
      size: nativeOut.size,
      mimeType: nativeOut.mimeType,
      extension: nativeOut.extension,
      previewUrl: nativeOut.previewUrl,
      nativeConvertedId: nativeOut.convertedId,
      webBlob: null,
    };
  }

  // Web / browser fallback: local frame-reversal + Web Audio reversal
  const webOut = await reverseVideoInBrowserFallback(
    file,
    { audioMode, speed: safeSpeed, mode },
    onProgress,
  );
  onProgress?.(100, boomerang ? "Boomerang complete" : "Reversed video ready");
  return {
    size: webOut.blob.size,
    mimeType: webOut.mimeType,
    extension: webOut.extension,
    previewUrl: URL.createObjectURL(webOut.blob),
    nativeConvertedId: null,
    webBlob: webOut.blob,
  };
}
