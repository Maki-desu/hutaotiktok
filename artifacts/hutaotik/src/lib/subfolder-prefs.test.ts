import test from "node:test";
import assert from "node:assert/strict";
import {
  getSubfoldersForPlatform,
  normalizeSubfolderName,
  normalizeSubfolderPath,
  resolveSaveFolderWithSubfolder,
  type SubfolderRule,
} from "./subfolder-prefs";

test("normalizeSubfolderName strips unsafe path characters", () => {
  assert.equal(normalizeSubfolderName('memes/2026:*?"'), "memes 2026");
});

test("normalizeSubfolderPath collapses slashes and strips traversal segments", () => {
  assert.equal(normalizeSubfolderPath("clips/../memes\\\\x", "fallback"), "clips/memes/x");
  assert.equal(normalizeSubfolderPath("   ", "memes"), "memes");
});

test("getSubfoldersForPlatform returns matching platform and 'all' rules only", () => {
  const rules: SubfolderRule[] = [
    { id: "1", platform: "twitter", name: "memes", folderPath: "memes", createdAt: "2026-01-01" },
    { id: "2", platform: "youtube", name: "music", folderPath: "music", createdAt: "2026-01-01" },
    { id: "3", platform: "all", name: "favorites", folderPath: "favorites", createdAt: "2026-01-01" },
  ];
  const xSubs = getSubfoldersForPlatform("twitter", rules);
  assert.deepEqual(
    xSubs.map((r) => r.name),
    ["memes", "favorites"],
  );
});

test("resolveSaveFolderWithSubfolder keeps Default when null and appends subfolder name", () => {
  assert.equal(resolveSaveFolderWithSubfolder("Taotik Downloads", null), "Taotik Downloads");
  const rule: SubfolderRule = {
    id: "1",
    platform: "twitter",
    name: "memes",
    folderPath: "memes",
    createdAt: "2026-01-01",
  };
  assert.equal(
    resolveSaveFolderWithSubfolder("Taotik Downloads", rule),
    "Taotik Downloads/memes",
  );
  const nested: SubfolderRule = {
    ...rule,
    folderPath: "x/memes",
  };
  assert.equal(
    resolveSaveFolderWithSubfolder("Taotik Downloads", nested),
    "Taotik Downloads/x/memes",
  );
});
