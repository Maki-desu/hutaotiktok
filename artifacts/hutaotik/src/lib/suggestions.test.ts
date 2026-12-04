import { describe, expect, it } from "vitest";
import {
  formatArchiveCountdown,
  formatImageSize,
  formatRelativeTime,
  getSuggestionStatusLabel,
  isSafeSuggestionImagePath,
  MAX_REPORT_IMAGE_BYTES,
  stripBugTagPrefix,
  validateReportImages,
} from "./suggestions";

describe("suggestions helpers", () => {
  it("maps every suggestion status to a readable label", () => {
    expect(getSuggestionStatusLabel("reviewing")).toBe("Reviewing");
    expect(getSuggestionStatusLabel("approved")).toBe("Approved");
    expect(getSuggestionStatusLabel("rejected")).toBe("Rejected");
    expect(getSuggestionStatusLabel("archived")).toBe("Archived");
  });

  it("formats 3-day auto-archive countdown accurately", () => {
    const now = Date.UTC(2026, 10, 27, 12, 0, 0);
    const twoDaysSixHoursLater = new Date(now + (54 * 60 * 60 * 1000)).toISOString();
    const fiveHoursLater = new Date(now + (5 * 60 * 60 * 1000)).toISOString();
    const past = new Date(now - 60_000).toISOString();

    expect(formatArchiveCountdown(twoDaysSixHoursLater, now)).toBe("Archives in 2d 6h");
    expect(formatArchiveCountdown(fiveHoursLater, now)).toBe("Archives in 5h");
    expect(formatArchiveCountdown(past, now)).toBe("Archiving soon");
    expect(formatArchiveCountdown(null, now)).toBeNull();
  });

  it("formats relative timestamps cleanly", () => {
    const now = Date.UTC(2026, 10, 27, 12, 0, 0);
    expect(formatRelativeTime(new Date(now - 20_000).toISOString(), now)).toBe("Just now");
    expect(formatRelativeTime(new Date(now - 15 * 60_000).toISOString(), now)).toBe("15m ago");
    expect(formatRelativeTime(new Date(now - 3 * 3600_000).toISOString(), now)).toBe("3h ago");
    expect(formatRelativeTime(new Date(now - 2 * 86400_000).toISOString(), now)).toBe("2d ago");
  });

  it("validates report image type, size, and max 3-image cap", () => {
    const result = validateReportImages(1, [
      { name: "screen1.png", type: "image/png", size: 250_000 },
      { name: "vector.svg", type: "image/svg+xml", size: 12_000 },
      { name: "huge.jpg", type: "image/jpeg", size: MAX_REPORT_IMAGE_BYTES + 1 },
      { name: "screen2.webp", type: "image/webp", size: 420_000 },
      { name: "extra.gif", type: "image/gif", size: 100_000 },
    ]);

    expect(result.acceptedIndices).toEqual([0, 3]);
    expect(result.errors).toHaveLength(3);
  });

  it("accepts only safe suggestion upload image paths", () => {
    expect(isSafeSuggestionImagePath("/api/uploads/suggestions/0123456789abcdef0123456789abcdef.png")).toBe(true);
    expect(isSafeSuggestionImagePath("javascript:alert(1)")).toBe(false);
    expect(isSafeSuggestionImagePath("/api/uploads/suggestions/0123456789abcdef.svg")).toBe(false);
    expect(isSafeSuggestionImagePath("https://evil.example/img.png")).toBe(false);
  });

  it("strips leading [Bug] prefix cleanly and formats image sizes", () => {
    expect(stripBugTagPrefix("[Bug] Download freezes on 404")).toBe("Download freezes on 404");
    expect(stripBugTagPrefix("[bug]: Crash on launch")).toBe("Crash on launch");
    expect(stripBugTagPrefix("Add dark OLED preset")).toBe("Add dark OLED preset");
    expect(formatImageSize(420 * 1024)).toBe("420 KB");
    expect(formatImageSize(1.5 * 1024 * 1024)).toBe("1.5 MB");
  });
});
