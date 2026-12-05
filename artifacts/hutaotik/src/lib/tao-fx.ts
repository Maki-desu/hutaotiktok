export type FxMediaKind = "audio" | "image";

export interface AudioFxSettings {
  presetId: AudioFxPresetId;
  speed: number;       // 0.50 .. 1.60
  reverb: number;      // 0 .. 100 (%)
  bassDb: number;      // -6 .. +15 (dB)
  trebleDb: number;    // -6 .. +10 (dB)
  lowpassHz: number;   // 400 .. 20000 (Hz)
  pan8d: number;       // 0 .. 100 (%)
}

export type AudioFxPresetId =
  | "original"
  | "slowed-reverb"
  | "nightcore"
  | "bass-boost"
  | "8d-audio"
  | "lofi-radio"
  | "underwater"
  | "daycore"
  | "custom";

export interface AudioFxPreset {
  id: Exclude<AudioFxPresetId, "custom">;
  label: string;
  tagline: string;
  settings: Omit<AudioFxSettings, "presetId">;
}

export const DEFAULT_AUDIO_FX: AudioFxSettings = {
  presetId: "original",
  speed: 1.0,
  reverb: 0,
  bassDb: 0,
  trebleDb: 0,
  lowpassHz: 20000,
  pan8d: 0,
};

export const AUDIO_FX_PRESETS: readonly AudioFxPreset[] = [
  {
    id: "original",
    label: "Original",
    tagline: "Clean bypass",
    settings: { speed: 1.0, reverb: 0, bassDb: 0, trebleDb: 0, lowpassHz: 20000, pan8d: 0 },
  },
  {
    id: "slowed-reverb",
    label: "Slowed + Reverb",
    tagline: "Dreamy 0.82× hall",
    settings: { speed: 0.82, reverb: 48, bassDb: 3, trebleDb: -1, lowpassHz: 14500, pan8d: 0 },
  },
  {
    id: "nightcore",
    label: "Nightcore",
    tagline: "Fast 1.24× bright",
    settings: { speed: 1.24, reverb: 8, bassDb: 2, trebleDb: 4, lowpassHz: 20000, pan8d: 0 },
  },
  {
    id: "bass-boost",
    label: "Bass Boost",
    tagline: "+11 dB punchy sub",
    settings: { speed: 1.0, reverb: 5, bassDb: 11, trebleDb: 1, lowpassHz: 20000, pan8d: 0 },
  },
  {
    id: "8d-audio",
    label: "8D Audio",
    tagline: "Orbiting stereo pan",
    settings: { speed: 1.0, reverb: 32, bassDb: 2, trebleDb: 1, lowpassHz: 18500, pan8d: 90 },
  },
  {
    id: "lofi-radio",
    label: "Lo-Fi Radio",
    tagline: "Warm dusty tape",
    settings: { speed: 0.95, reverb: 24, bassDb: -2, trebleDb: -4, lowpassHz: 3400, pan8d: 0 },
  },
  {
    id: "underwater",
    label: "Underwater",
    tagline: "Deep muffled wave",
    settings: { speed: 0.92, reverb: 58, bassDb: 5, trebleDb: -6, lowpassHz: 650, pan8d: 25 },
  },
  {
    id: "daycore",
    label: "Daycore",
    tagline: "Chill 0.88× crisp",
    settings: { speed: 0.88, reverb: 22, bassDb: 2, trebleDb: 2, lowpassHz: 17500, pan8d: 0 },
  },
] as const;

export interface ImageFxSettings {
  presetId: ImageFxPresetId;
  brightness: number; // 50 .. 150 (%)
  contrast: number;   // 50 .. 170 (%)
  saturation: number; // 0 .. 200 (%)
  hue: number;        // -180 .. 180 (deg)
  sepia: number;      // 0 .. 100 (%)
  blur: number;       // 0 .. 12 (px)
  vignette: number;   // 0 .. 100 (%)
  grain: number;      // 0 .. 60 (%)
  scanlines: boolean;
}

export type ImageFxPresetId =
  | "original"
  | "warm-ember"
  | "vhs-retro"
  | "cyberpunk"
  | "noir-bw"
  | "dreamy-glow"
  | "vintage-film"
  | "crisp-vivid"
  | "custom";

export interface ImageFxPreset {
  id: Exclude<ImageFxPresetId, "custom">;
  label: string;
  tagline: string;
  settings: Omit<ImageFxSettings, "presetId">;
}

export const DEFAULT_IMAGE_FX: ImageFxSettings = {
  presetId: "original",
  brightness: 100,
  contrast: 100,
  saturation: 100,
  hue: 0,
  sepia: 0,
  blur: 0,
  vignette: 0,
  grain: 0,
  scanlines: false,
};

export const IMAGE_FX_PRESETS: readonly ImageFxPreset[] = [
  {
    id: "original",
    label: "Original",
    tagline: "No filter",
    settings: {
      brightness: 100, contrast: 100, saturation: 100, hue: 0,
      sepia: 0, blur: 0, vignette: 0, grain: 0, scanlines: false,
    },
  },
  {
    id: "warm-ember",
    label: "Warm Ember",
    tagline: "Golden sunset glow",
    settings: {
      brightness: 104, contrast: 116, saturation: 128, hue: -8,
      sepia: 18, blur: 0, vignette: 35, grain: 8, scanlines: false,
    },
  },
  {
    id: "vhs-retro",
    label: "VHS Retro",
    tagline: "90s tape & scanlines",
    settings: {
      brightness: 102, contrast: 118, saturation: 115, hue: 6,
      sepia: 22, blur: 0.4, vignette: 48, grain: 30, scanlines: true,
    },
  },
  {
    id: "cyberpunk",
    label: "Cyberpunk",
    tagline: "Neon magenta-cyan",
    settings: {
      brightness: 104, contrast: 132, saturation: 155, hue: -26,
      sepia: 0, blur: 0, vignette: 42, grain: 10, scanlines: false,
    },
  },
  {
    id: "noir-bw",
    label: "Noir B&W",
    tagline: "Dramatic mono",
    settings: {
      brightness: 98, contrast: 142, saturation: 0, hue: 0,
      sepia: 0, blur: 0, vignette: 58, grain: 18, scanlines: false,
    },
  },
  {
    id: "dreamy-glow",
    label: "Dreamy Glow",
    tagline: "Soft pastel haze",
    settings: {
      brightness: 112, contrast: 92, saturation: 118, hue: 4,
      sepia: 8, blur: 1.2, vignette: 20, grain: 4, scanlines: false,
    },
  },
  {
    id: "vintage-film",
    label: "Vintage Film",
    tagline: "Warm analog print",
    settings: {
      brightness: 103, contrast: 108, saturation: 85, hue: -4,
      sepia: 46, blur: 0, vignette: 44, grain: 26, scanlines: false,
    },
  },
  {
    id: "crisp-vivid",
    label: "Crisp Vivid",
    tagline: "Punchy color pop",
    settings: {
      brightness: 104, contrast: 122, saturation: 142, hue: 0,
      sepia: 0, blur: 0, vignette: 14, grain: 0, scanlines: false,
    },
  },
] as const;

export function getAudioPresetSettings(id: Exclude<AudioFxPresetId, "custom">): AudioFxSettings {
  const found = AUDIO_FX_PRESETS.find((p) => p.id === id) ?? AUDIO_FX_PRESETS[0];
  return { presetId: found.id, ...found.settings };
}

export function getImagePresetSettings(id: Exclude<ImageFxPresetId, "custom">): ImageFxSettings {
  const found = IMAGE_FX_PRESETS.find((p) => p.id === id) ?? IMAGE_FX_PRESETS[0];
  return { presetId: found.id, ...found.settings };
}

export function clampAudioFxSettings(input: AudioFxSettings): AudioFxSettings {
  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
  return {
    presetId: input.presetId,
    speed: Number(clamp(input.speed, 0.5, 1.6).toFixed(2)),
    reverb: Math.round(clamp(input.reverb, 0, 100)),
    bassDb: Math.round(clamp(input.bassDb, -6, 15)),
    trebleDb: Math.round(clamp(input.trebleDb, -6, 10)),
    lowpassHz: Math.round(clamp(input.lowpassHz, 400, 20000)),
    pan8d: Math.round(clamp(input.pan8d, 0, 100)),
  };
}

export function buildImageCssFilter(settings: ImageFxSettings): string {
  const parts: string[] = [];
  if (settings.brightness !== 100) parts.push(`brightness(${settings.brightness}%)`);
  if (settings.contrast !== 100) parts.push(`contrast(${settings.contrast}%)`);
  if (settings.saturation !== 100) parts.push(`saturate(${settings.saturation}%)`);
  if (settings.hue !== 0) parts.push(`hue-rotate(${settings.hue}deg)`);
  if (settings.sepia > 0) parts.push(`sepia(${settings.sepia}%)`);
  if (settings.blur > 0) parts.push(`blur(${settings.blur}px)`);
  return parts.length > 0 ? parts.join(" ") : "none";
}

export function buildFxFilename(
  originalName: string,
  presetId: string,
  outputExtension: string,
): string {
  const base = originalName.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "").trim() || "media";
  const suffix = presetId === "original" ? "fx" : presetId.replace(/[^a-z0-9-]+/gi, "-");
  return `${base}_${suffix}.${outputExtension.replace(/^\./, "")}`;
}

/**
 * Generates a smooth decaying stereo hall reverb impulse response buffer.
 * Pure deterministic pseudo-random math (reproducible in tests, zero external assets).
 */
export function generateStereoImpulseSamples(
  sampleRate: number,
  durationSec = 2.4,
  decay = 2.8,
): { left: Float32Array; right: Float32Array } {
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  let seed = 0x51a7c3d1;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  let lpL = 0;
  let lpR = 0;
  for (let i = 0; i < length; i += 1) {
    const t = i / length;
    const env = Math.pow(1 - t, decay);
    // Gentle 1-pole damping makes the reverb tail warm instead of harsh white noise
    lpL = lpL * 0.58 + nextRand() * 0.42;
    lpR = lpR * 0.58 + nextRand() * 0.42;
    left[i] = lpL * env;
    right[i] = lpR * env;
  }
  return { left, right };
}

export function createReverbImpulseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const { left, right } = generateStereoImpulseSamples(ctx.sampleRate, 2.3, 2.7);
  const impulse = ctx.createBuffer(2, left.length, ctx.sampleRate);
  impulse.copyToChannel(new Float32Array(left), 0);
  impulse.copyToChannel(new Float32Array(right), 1);
  return impulse;
}

/**
 * Encodes planar float32 channel arrays into a standard 16-bit PCM WAV byte array.
 */
export function encodePcmToWavBytes(
  channels: Float32Array[],
  sampleRate: number,
): Uint8Array {
  const numChannels = Math.max(1, channels.length);
  const frameCount = channels[0]?.length ?? 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = frameCount * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  const writeStr = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      bytes[offset + i] = text.charCodeAt(i);
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  let writePos = 44;
  for (let i = 0; i < frameCount; i += 1) {
    for (let ch = 0; ch < numChannels; ch += 1) {
      const sample = channels[ch]?.[i] ?? 0;
      const clamped = Math.max(-1, Math.min(1, Number.isFinite(sample) ? sample : 0));
      const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
      view.setInt16(writePos, int16, true);
      writePos += 2;
    }
  }

  return bytes;
}

/**
 * Renders the full audio DSP effect chain offline at full quality and returns a WAV Blob.
 */
export async function renderAudioFxToWavBlob(
  sourceBuffer: AudioBuffer,
  rawSettings: AudioFxSettings,
): Promise<Blob> {
  const settings = clampAudioFxSettings(rawSettings);
  const sampleRate = sourceBuffer.sampleRate;
  const tailSeconds = settings.reverb > 0 ? 2.1 : 0.12;
  const outputDuration = sourceBuffer.duration / settings.speed + tailSeconds;
  const outputLength = Math.max(1, Math.ceil(outputDuration * sampleRate));

  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;
  const offline = new OfflineCtx(2, outputLength, sampleRate);

  const src = offline.createBufferSource();
  src.buffer = sourceBuffer;
  src.playbackRate.value = settings.speed;

  const bassFilter = offline.createBiquadFilter();
  bassFilter.type = "lowshelf";
  bassFilter.frequency.value = 90;
  bassFilter.gain.value = settings.bassDb;

  const trebleFilter = offline.createBiquadFilter();
  trebleFilter.type = "highshelf";
  trebleFilter.frequency.value = 4800;
  trebleFilter.gain.value = settings.trebleDb;

  const lowpassFilter = offline.createBiquadFilter();
  lowpassFilter.type = "lowpass";
  lowpassFilter.frequency.value = settings.lowpassHz;
  lowpassFilter.Q.value = settings.lowpassHz < 2000 ? 1.8 : 0.7;

  const panner = offline.createStereoPanner();
  if (settings.pan8d > 0) {
    const lfo = offline.createOscillator();
    const lfoGain = offline.createGain();
    lfo.type = "sine";
    lfo.frequency.value = 0.14; // ~7s full orbit
    lfoGain.gain.value = settings.pan8d / 100;
    lfo.connect(lfoGain);
    lfoGain.connect(panner.pan);
    lfo.start(0);
  }

  const dryGain = offline.createGain();
  const wetGain = offline.createGain();
  const wetMix = settings.reverb / 100;
  dryGain.gain.value = 1 - wetMix * 0.38;
  wetGain.gain.value = wetMix * 0.85;

  const convolver = offline.createConvolver();
  convolver.buffer = createReverbImpulseBuffer(offline);

  const limiter = offline.createDynamicsCompressor();
  limiter.threshold.value = -2;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.15;

  src.connect(bassFilter);
  bassFilter.connect(trebleFilter);
  trebleFilter.connect(lowpassFilter);
  lowpassFilter.connect(panner);

  panner.connect(dryGain);
  dryGain.connect(limiter);

  if (wetMix > 0) {
    panner.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(limiter);
  }

  limiter.connect(offline.destination);
  src.start(0);

  const rendered = await offline.startRendering();
  const left = rendered.getChannelData(0);
  const right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left;
  const wavBytes = encodePcmToWavBytes([left, right], rendered.sampleRate);
  const copy = new Uint8Array(wavBytes.byteLength);
  copy.set(wavBytes);
  return new Blob([copy], { type: "audio/wav" });
}

/**
 * Renders an HTMLImageElement with full color filters, vignette, film grain, and VHS scanlines onto a canvas.
 */
export function drawImageWithFx(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  settings: ImageFxSettings,
  bypass = false,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (bypass) {
    ctx.filter = "none";
    ctx.drawImage(image, 0, 0, w, h);
    return;
  }

  ctx.save();
  ctx.filter = buildImageCssFilter(settings);
  ctx.drawImage(image, 0, 0, w, h);
  ctx.restore();

  // Optional VHS horizontal scanlines
  if (settings.scanlines) {
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
    const step = Math.max(3, Math.round(h / 180));
    for (let y = 0; y < h; y += step * 2) {
      ctx.fillRect(0, y, w, Math.max(1, Math.floor(step * 0.7)));
    }
    ctx.restore();
  }

  // Optional Film Grain overlay
  if (settings.grain > 0) {
    ctx.save();
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const strength = (settings.grain / 100) * 65;
    let seed = 0x13579bdf;
    for (let i = 0; i < data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const noise = ((seed >>> 24) / 255 - 0.5) * strength;
      data[i] = Math.max(0, Math.min(255, data[i] + noise));
      data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + noise));
      data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + noise));
    }
    ctx.putImageData(imgData, 0, 0);
    ctx.restore();
  }

  // Optional Radial Vignette
  if (settings.vignette > 0) {
    ctx.save();
    const cx = w / 2;
    const cy = h / 2;
    const radius = Math.hypot(cx, cy);
    const grad = ctx.createRadialGradient(cx, cy, radius * 0.35, cx, cy, radius);
    grad.addColorStop(0, "rgba(0, 0, 0, 0)");
    grad.addColorStop(1, `rgba(0, 0, 0, ${Math.min(0.88, (settings.vignette / 100) * 0.85)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}
