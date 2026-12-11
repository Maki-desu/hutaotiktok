import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { UpdateAdminSettingsBody } from "@workspace/api-zod";
import {
  DOWNLOADER_NOTE_MAX_LENGTH,
  parseDownloaderNotes,
  sanitizeDownloaderNotes,
} from "../routes/admin";

describe("downloader notes sanitization & validation", () => {
  it("normalizes valid platforms, preserves enabled/disabled state, and ignores unknown or blank entries", () => {
    const clean = sanitizeDownloaderNotes({
      YouTube: { enabled: true, text: "  Step 1: Paste URL\r\nStep 2: Pick MP4 or MP3  " },
      pinterest: { enabled: false, text: "You can save video pins as MP4 or GIF." },
      tiktok: { enabled: true, text: "   \n\t  " },
      unknownplatform: { enabled: true, text: "Should be dropped" },
      reddit: "invalid-not-an-object",
    });

    assert.deepEqual(clean, {
      youtube: {
        enabled: true,
        text: "Step 1: Paste URL\nStep 2: Pick MP4 or MP3",
      },
      pinterest: {
        enabled: false,
        text: "You can save video pins as MP4 or GIF.",
      },
    });
  });

  it("strips control characters, collapses excessive blank lines, and enforces max length", () => {
    const longText = `Line 1\u0000\u0007\n\n\n\n${"a".repeat(500)}`;
    const clean = sanitizeDownloaderNotes({
      spotify: { enabled: true, text: longText },
    });

    assert.equal(clean.spotify?.enabled, true);
    assert.ok(clean.spotify);
    assert.equal(clean.spotify.text.length, DOWNLOADER_NOTE_MAX_LENGTH);
    assert.equal(clean.spotify.text.includes("\u0000"), false);
    assert.equal(clean.spotify.text.includes("\n\n\n"), false);
    assert.ok(clean.spotify.text.startsWith("Line 1\n\naaa"));
  });

  it("parses JSON strings safely and falls back to empty object on corrupt JSON", () => {
    const validJson = JSON.stringify({
      terabox: { enabled: true, text: "Wait a moment for large files." },
    });
    assert.deepEqual(parseDownloaderNotes(validJson), {
      terabox: { enabled: true, text: "Wait a moment for large files." },
    });
    assert.deepEqual(parseDownloaderNotes("{corrupt-json"), {});
    assert.deepEqual(parseDownloaderNotes(null), {});
  });

  it("validates downloaderNotes in UpdateAdminSettingsBody Zod schema", () => {
    const ok = UpdateAdminSettingsBody.safeParse({
      downloaderNotes: {
        tiktok: { enabled: true, text: "Paste a public TikTok link." },
        youtube: { enabled: false, text: "Saved while hidden." },
      },
    });
    assert.equal(ok.success, true);

    const bad = UpdateAdminSettingsBody.safeParse({
      downloaderNotes: {
        tiktok: { enabled: "yes", text: 123 },
      },
    });
    assert.equal(bad.success, false);
  });
});
