import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  detectImageFormatFromBytes,
  isSafeSuggestionImageUrl,
  parseStoredImageUrls,
  resolveConfinedSuggestionFile,
  serializeImageUrls,
} from "../lib/suggestion-images";

test("detectImageFormatFromBytes recognizes PNG, JPEG, GIF, and WebP", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const gif = Buffer.from("GIF89a000000", "ascii");
  const webp = Buffer.from("RIFF1234WEBP", "ascii");

  assert.deepEqual(detectImageFormatFromBytes(png), { ext: ".png", mime: "image/png" });
  assert.deepEqual(detectImageFormatFromBytes(jpg), { ext: ".jpg", mime: "image/jpeg" });
  assert.deepEqual(detectImageFormatFromBytes(gif), { ext: ".gif", mime: "image/gif" });
  assert.deepEqual(detectImageFormatFromBytes(webp), { ext: ".webp", mime: "image/webp" });
});

test("detectImageFormatFromBytes rejects SVG and plain text payloads", () => {
  const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");
  const html = Buffer.from("<!DOCTYPE html><script>alert(1)</script>");
  assert.equal(detectImageFormatFromBytes(svg), null);
  assert.equal(detectImageFormatFromBytes(html), null);
  assert.equal(detectImageFormatFromBytes(Buffer.from([0x89, 0x50])), null);
});

test("isSafeSuggestionImageUrl blocks traversal, javascript:, data:, and external URLs", () => {
  const valid = "/api/uploads/suggestions/0123456789abcdef0123456789abcdef.png";
  assert.equal(isSafeSuggestionImageUrl(valid), true);
  assert.equal(isSafeSuggestionImageUrl("/api/uploads/suggestions/../secret.png"), false);
  assert.equal(isSafeSuggestionImageUrl("/api/uploads/suggestions/0123456789abcdef.svg"), false);
  assert.equal(isSafeSuggestionImageUrl("javascript:alert(1)"), false);
  assert.equal(isSafeSuggestionImageUrl("data:image/png;base64,AAAA"), false);
  assert.equal(isSafeSuggestionImageUrl("https://evil.example/a.png"), false);
});

test("serializeImageUrls and parseStoredImageUrls filter unsafe values and cap at 3", () => {
  const a = "/api/uploads/suggestions/aaaaaaaaaaaaaaaa.png";
  const b = "/api/uploads/suggestions/bbbbbbbbbbbbbbbb.jpg";
  const c = "/api/uploads/suggestions/cccccccccccccccc.webp";
  const d = "/api/uploads/suggestions/dddddddddddddddd.gif";

  const serialized = serializeImageUrls([a, "javascript:alert(1)", b, c, d]);
  assert.ok(serialized);
  assert.deepEqual(parseStoredImageUrls(serialized), [a, b, c]);
  assert.equal(serializeImageUrls(["https://bad.test/x.png"]), null);
  assert.deepEqual(parseStoredImageUrls("not-json"), []);
});

test("resolveConfinedSuggestionFile enforces base directory confinement", () => {
  const baseDir = path.resolve("/tmp/hutaotik-test-uploads/suggestions");
  const valid = "/api/uploads/suggestions/0123456789abcdef0123456789abcdef.jpg";
  assert.equal(
    resolveConfinedSuggestionFile(baseDir, valid),
    path.resolve(baseDir, "0123456789abcdef0123456789abcdef.jpg"),
  );
  assert.equal(resolveConfinedSuggestionFile(baseDir, "/api/uploads/suggestions/../../etc/passwd"), null);
});
