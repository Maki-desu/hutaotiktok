import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildReversedFilename,
  buildReverseFilterSummary,
  clampReverseSpeed,
  estimateReversedDuration,
} from "@/lib/tao-reverser";
import { TaoReverserSection } from "@/components/tao-reverser";
import TaotoolsPage from "@/pages/taotools";

describe("TaoReverser helpers & UI", () => {
  it("builds safe reversed and boomerang filenames", () => {
    expect(buildReversedFilename("clip.mp4", "mp4", "reverse")).toBe("clip_reversed.mp4");
    expect(buildReversedFilename("my:clip?.mov", ".mp4", "boomerang")).toBe(
      "my clip_boomerang.mp4",
    );
    expect(buildReversedFilename("   ", "webm", "reverse")).toBe("video_reversed.webm");
  });

  it("clamps playback speeds to supported presets and estimates duration accurately", () => {
    expect(clampReverseSpeed(0.4)).toBe(0.5);
    expect(clampReverseSpeed(1.1)).toBe(1);
    expect(clampReverseSpeed(1.6)).toBe(1.5);
    expect(clampReverseSpeed(3)).toBe(2);
    expect(clampReverseSpeed(Number.NaN)).toBe(1);

    expect(estimateReversedDuration(10, 1, "reverse")).toBe(10);
    expect(estimateReversedDuration(10, 2, "reverse")).toBe(5);
    expect(estimateReversedDuration(10, 1, "boomerang")).toBe(20);
    expect(estimateReversedDuration(10, 0.5, "boomerang")).toBe(40);
    expect(estimateReversedDuration(0, 1, "reverse")).toBe(0);
  });

  it("builds human-readable filter summary labels", () => {
    expect(buildReverseFilterSummary("reverse", "reverse", 1)).toBe("Reversed · Reversed audio");
    expect(buildReverseFilterSummary("boomerang", "mute", 1.5)).toBe(
      "Boomerang · 1.5x speed · Muted",
    );
    expect(buildReverseFilterSummary("reverse", "keep", 0.5)).toBe(
      "Reversed · 0.5x speed · Original audio",
    );
  });

  it("renders TaoReverser inside TaotoolsPage alongside all other tools", () => {
    const html = renderToStaticMarkup(<TaotoolsPage initialTab="reverser" />);
    expect(html).not.toContain('data-testid="taotools-tool-dropdown"');
    expect(html).toContain('data-testid="taotools-quick-reverser"');
    expect(html).toContain('data-testid="taotools-panel-reverser"');
    expect(html).toContain('data-testid="tao-reverser-section"');
    expect(html).toContain("TaoReverser");

    const sectionHtml = renderToStaticMarkup(<TaoReverserSection />);
    expect(sectionHtml).toContain('data-testid="tao-reverser-pick-btn"');
  });
});
