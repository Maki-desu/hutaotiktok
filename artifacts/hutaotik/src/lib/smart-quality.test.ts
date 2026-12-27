import test from "node:test";
import assert from "node:assert/strict";
import {
  formatSmartFallbackNotice,
  parseQualitySpec,
  resolveSmartQualityFallback,
} from "./smart-quality";

test("parseQualitySpec handles 4K, 1080p60, audio, and standard labels", () => {
  const k4 = parseQualitySpec("4K");
  assert.equal(k4.height, 2160);
  assert.equal(k4.is4k, true);

  const hd60 = parseQualitySpec("1080p60");
  assert.equal(hd60.height, 1080);
  assert.equal(hd60.fps, 60);

  const audio = parseQualitySpec("MP3 Audio");
  assert.equal(audio.isAudio, true);
});

test("4K falls back to closest lower quality (1440p then 1080p) without failing", () => {
  const formats = [
    { id: "1440", qualityLabel: "1440p", height: 1440 },
    { id: "1080", qualityLabel: "1080p", height: 1080 },
    { id: "720", qualityLabel: "720p", height: 720 },
  ];
  const res = resolveSmartQualityFallback(formats, "4k");
  assert.equal(res.item?.id, "1440");
  assert.equal(res.fallbackUsed, true);
  assert.equal(res.requestedLabel, "4K");
  assert.equal(res.resolvedLabel, "1440p");
  assert.match(formatSmartFallbackNotice(res) ?? "", /4K unavailable/i);
});

test("1080p60 falls back to 1080p standard fps before dropping to 720p", () => {
  const formats = [
    { id: "1080-30", qualityLabel: "1080p", height: 1080, fps: 30 },
    { id: "720-60", qualityLabel: "720p60", height: 720, fps: 60 },
  ];
  const res = resolveSmartQualityFallback(formats, "1080p60");
  assert.equal(res.item?.id, "1080-30");
  assert.equal(res.fallbackUsed, true);
});

test("exact match does not mark fallbackUsed", () => {
  const formats = [
    { id: "2160", qualityLabel: "4K", height: 2160 },
    { id: "1080", qualityLabel: "1080p", height: 1080 },
  ];
  const res = resolveSmartQualityFallback(formats, "4k");
  assert.equal(res.item?.id, "2160");
  assert.equal(res.fallbackUsed, false);
  assert.equal(formatSmartFallbackNotice(res), null);
});

test("picks closest higher quality if nothing lower exists", () => {
  const formats = [{ id: "1080", qualityLabel: "1080p", height: 1080 }];
  const res = resolveSmartQualityFallback(formats, "480p");
  assert.equal(res.item?.id, "1080");
  assert.equal(res.fallbackUsed, true);
});

test("returns null cleanly for empty options", () => {
  const res = resolveSmartQualityFallback([], "1080p");
  assert.equal(res.item, null);
  assert.equal(res.fallbackUsed, false);
});
