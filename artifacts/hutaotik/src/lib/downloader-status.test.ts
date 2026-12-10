import { describe, expect, it } from "vitest";
import {
  countUnavailableDownloaders,
  DOWNLOAD_PLATFORMS,
  getUnavailableDownloaderNotice,
  normalizeUnavailableDownloaders,
} from "./downloader-status";

describe("downloader-status helpers", () => {
  it("normalizes known platforms and ignores unknown or empty values", () => {
    const map = normalizeUnavailableDownloaders({
      YouTube: "  Problem · Not working properly  ",
      terabox: "Broken",
      tiktok: "   ",
      fakeplatform: "Down",
    });

    expect(map).toEqual({
      youtube: "Problem · Not working properly",
      terabox: "Broken",
    });
    expect(countUnavailableDownloaders(map)).toBe(2);
    expect(getUnavailableDownloaderNotice(map, "youtube")).toBe("Problem · Not working properly");
    expect(getUnavailableDownloaderNotice(map, "terabox")).toBe("Broken");
    expect(getUnavailableDownloaderNotice(map, "spotify")).toBeNull();
  });

  it("includes all 10 supported download platforms", () => {
    expect(DOWNLOAD_PLATFORMS.map((p) => p.id)).toEqual([
      "tiktok",
      "facebook",
      "youtube",
      "spotify",
      "twitter",
      "pinterest",
      "instagram",
      "reddit",
      "threads",
      "terabox",
    ]);
  });
});
