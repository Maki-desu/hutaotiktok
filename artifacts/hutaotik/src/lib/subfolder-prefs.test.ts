import { describe, expect, it } from "vitest";
import {
  getSubfoldersForPlatform,
  normalizeSubfolderName,
  normalizeSubfolderPath,
  resolveSaveFolderWithSubfolder,
  type SubfolderRule,
} from "./subfolder-prefs";

describe("subfolder-prefs", () => {
  it("normalizeSubfolderName strips unsafe path characters", () => {
    expect(normalizeSubfolderName('memes/2026:*?"')).toBe("memes 2026");
  });

  it("normalizeSubfolderPath collapses slashes and strips traversal segments", () => {
    expect(normalizeSubfolderPath("clips/../memes\\\\x", "fallback")).toBe("clips/memes/x");
    expect(normalizeSubfolderPath("   ", "memes")).toBe("memes");
  });

  it("getSubfoldersForPlatform returns matching platform and 'all' rules only", () => {
    const rules: SubfolderRule[] = [
      { id: "1", platform: "twitter", name: "memes", folderPath: "memes", createdAt: "2026-01-01" },
      { id: "2", platform: "youtube", name: "music", folderPath: "music", createdAt: "2026-01-01" },
      { id: "3", platform: "all", name: "favorites", folderPath: "favorites", createdAt: "2026-01-01" },
    ];
    const xSubs = getSubfoldersForPlatform("twitter", rules);
    expect(xSubs.map((r) => r.name)).toEqual(["memes", "favorites"]);
  });

  it("resolveSaveFolderWithSubfolder keeps Default when null and appends subfolder name", () => {
    expect(resolveSaveFolderWithSubfolder("Taotik Downloads", null)).toBe("Taotik Downloads");
    const rule: SubfolderRule = {
      id: "1",
      platform: "twitter",
      name: "memes",
      folderPath: "memes",
      createdAt: "2026-01-01",
    };
    expect(resolveSaveFolderWithSubfolder("Taotik Downloads", rule)).toBe(
      "Taotik Downloads/memes",
    );
    const nested: SubfolderRule = {
      ...rule,
      folderPath: "x/memes",
    };
    expect(resolveSaveFolderWithSubfolder("Taotik Downloads", nested)).toBe(
      "Taotik Downloads/x/memes",
    );
  });
});
