import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CustomAudioPreview,
  CustomImagePreview,
  CustomVideoPreview,
  formatMediaTime,
} from "./custom-media-preview";

describe("CustomMediaPreview components", () => {
  it("formats media timestamps with tabular minute/hour padding", () => {
    expect(formatMediaTime(0)).toBe("0:00");
    expect(formatMediaTime(5)).toBe("0:05");
    expect(formatMediaTime(75)).toBe("1:15");
    expect(formatMediaTime(3661)).toBe("1:01:01");
    expect(formatMediaTime(Number.NaN)).toBe("0:00");
    expect(formatMediaTime(-4)).toBe("0:00");
  });

  it("renders CustomVideoPreview without native browser controls attribute", () => {
    const html = renderToStaticMarkup(
      <CustomVideoPreview
        src="https://example.com/sample.mp4"
        poster="https://example.com/poster.jpg"
        title="Sample Clip"
        subtitle="@creator"
      />,
    );

    expect(html).toContain('data-testid="custom-video-preview"');
    expect(html).toContain('aria-label="Play video"');
    expect(html).toContain('aria-label="Seek video timeline"');
    expect(html).toContain('aria-label="Playback speed 1x"');
    expect(html).toContain('aria-label="Expand preview"');
    expect(html).toContain("Sample Clip");
    expect(html).not.toMatch(/<video[^>]*\bcontrols\b/);
  });

  it("renders CustomAudioPreview with waveform scrubber and no native audio controls", () => {
    const html = renderToStaticMarkup(
      <CustomAudioPreview
        src="https://example.com/track.mp3"
        title="Audio Track"
        subtitle="MP3"
      />,
    );

    expect(html).toContain('data-testid="custom-audio-preview"');
    expect(html).toContain('aria-label="Play audio"');
    expect(html).toContain('aria-label="Seek audio timeline"');
    expect(html).toContain('aria-label="Audio playback speed 1x"');
    expect(html).toContain("Audio Track");
    expect(html).not.toMatch(/<audio[^>]*\bcontrols\b/);
  });

  it("renders CustomImagePreview with accessible expand trigger and no-referrer policy", () => {
    const html = renderToStaticMarkup(
      <CustomImagePreview
        src="https://example.com/photo.jpg"
        alt="Sample photo"
        title="Sample photo"
      />,
    );

    expect(html).toContain('aria-label="Open full preview for Sample photo"');
    expect(html).toContain('referrerPolicy="no-referrer"');
  });

  it("ensures no preview surface in pages or tools falls back to native browser video/audio controls", () => {
    const files = [
      "../pages/analyze.tsx",
      "../pages/showcase.tsx",
      "./tao-compressor.tsx",
      "./tao-converter.tsx",
      "./tao-cropper.tsx",
      "./tao-metadata.tsx",
      "./tao-reverser.tsx",
    ];
    for (const rel of files) {
      const src = readFileSync(resolve(import.meta.dirname, rel), "utf8");
      expect(src, `${rel} should not use native <video controls>`).not.toMatch(
        /<video[\s\S]{0,200}\bcontrols\b/,
      );
      expect(src, `${rel} should not use native <audio controls>`).not.toMatch(
        /<audio[\s\S]{0,200}\bcontrols\b/,
      );
    }
  });

  it("renders large studio player with docked custom control deck", () => {
    const html = renderToStaticMarkup(
      <CustomVideoPreview
        src="https://example.com/studio.mp4"
        title="Studio Clip"
        size="large"
      />,
    );

    expect(html).toContain('data-player-size="large"');
    expect(html).toContain('data-testid="custom-video-controls"');
    expect(html).toContain('aria-label="Seek back 5 seconds"');
    expect(html).toContain('aria-label="Seek forward 5 seconds"');
  });
});
