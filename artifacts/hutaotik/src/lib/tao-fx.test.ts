import { describe, expect, it } from "vitest";
import {
  AUDIO_FX_PRESETS,
  buildFxFilename,
  buildImageCssFilter,
  clampAudioFxSettings,
  DEFAULT_AUDIO_FX,
  DEFAULT_IMAGE_FX,
  encodePcmToWavBytes,
  generateStereoImpulseSamples,
  getAudioPresetSettings,
  getImagePresetSettings,
  IMAGE_FX_PRESETS,
} from "./tao-fx";
import { parseMetadataFromBytes } from "./tao-metadata";

describe("tao-fx", () => {
  it("provides valid bounded presets for audio and image effects", () => {
    expect(AUDIO_FX_PRESETS.length).toBeGreaterThanOrEqual(8);
    expect(IMAGE_FX_PRESETS.length).toBeGreaterThanOrEqual(8);

    const slowed = getAudioPresetSettings("slowed-reverb");
    expect(slowed.speed).toBeLessThan(1);
    expect(slowed.reverb).toBeGreaterThan(20);

    const clamped = clampAudioFxSettings({
      ...DEFAULT_AUDIO_FX,
      speed: 9.5,
      reverb: -20,
      bassDb: 99,
      trebleDb: -40,
      lowpassHz: 10,
      pan8d: 300,
    });
    expect(clamped.speed).toBe(1.6);
    expect(clamped.reverb).toBe(0);
    expect(clamped.bassDb).toBe(15);
    expect(clamped.trebleDb).toBe(-6);
    expect(clamped.lowpassHz).toBe(400);
    expect(clamped.pan8d).toBe(100);
  });

  it("builds clean CSS filter strings for image presets and original bypass", () => {
    expect(buildImageCssFilter(DEFAULT_IMAGE_FX)).toBe("none");

    const vhs = getImagePresetSettings("vhs-retro");
    const css = buildImageCssFilter(vhs);
    expect(css).toContain("contrast(118%)");
    expect(css).toContain("sepia(22%)");
    expect(css).toContain("blur(0.4px)");

    const noir = getImagePresetSettings("noir-bw");
    expect(buildImageCssFilter(noir)).toContain("saturate(0%)");
  });

  it("generates finite decaying stereo reverb impulse samples", () => {
    const { left, right } = generateStereoImpulseSamples(44100, 1.0, 2.5);
    expect(left.length).toBe(44100);
    expect(right.length).toBe(44100);

    let earlyEnergy = 0;
    let tailEnergy = 0;
    for (let i = 0; i < 4000; i += 1) {
      expect(Number.isFinite(left[i])).toBe(true);
      expect(Number.isFinite(right[i])).toBe(true);
      earlyEnergy += Math.abs(left[i]);
    }
    for (let i = 40000; i < 44100; i += 1) {
      tailEnergy += Math.abs(left[i]);
    }
    expect(earlyEnergy).toBeGreaterThan(tailEnergy * 10);
  });

  it("encodes valid 16-bit stereo PCM WAV bytes that round-trip cleanly through TaoMetadata", () => {
    const sampleRate = 44100;
    const frames = 22050; // 0.5 seconds
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    for (let i = 0; i < frames; i += 1) {
      // Include intentional out-of-range values to test safe clamping
      left[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 1.4;
      right[i] = Math.cos((2 * Math.PI * 440 * i) / sampleRate);
    }

    const wavBytes = encodePcmToWavBytes([left, right], sampleRate);
    expect(wavBytes.length).toBe(44 + frames * 4);

    const parsed = parseMetadataFromBytes(wavBytes, { name: "export.wav", type: "audio/wav" });
    expect(parsed.formatLabel).toBe("WAV Audio");
    expect(parsed.sampleRateHz).toBe(44100);
    expect(parsed.channels).toBe(2);
    expect(parsed.bitDepth).toBe(16);
    expect(parsed.durationSec).toBeCloseTo(0.5, 2);
  });

  it("builds clean output filenames with effect preset suffixes", () => {
    expect(buildFxFilename("my_song.mp3", "slowed-reverb", "wav")).toBe(
      "my_song_slowed-reverb.wav",
    );
    expect(buildFxFilename("photo.jpg", "vhs-retro", "png")).toBe("photo_vhs-retro.png");
    expect(buildFxFilename("clip.wav", "original", "wav")).toBe("clip_fx.wav");
  });
});
