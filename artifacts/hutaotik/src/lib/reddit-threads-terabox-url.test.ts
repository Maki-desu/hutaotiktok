import { describe, expect, it } from "vitest";
import { isRedditUrl } from "./reddit-url";
import { isThreadsUrl } from "./threads-url";
import { isTeraboxUrl } from "./terabox-url";

describe("Reddit, Threads, and TeraBox URL validators", () => {
  it("accepts valid Reddit post, short share, and media URLs", () => {
    expect(isRedditUrl("https://www.reddit.com/r/videos/comments/abc123/cool_clip/")).toBe(true);
    expect(isRedditUrl("https://old.reddit.com/r/aww/comments/xyz789/cat/")).toBe(true);
    expect(isRedditUrl("https://www.reddit.com/r/gaming/s/AbCdEf1234")).toBe(true);
    expect(isRedditUrl("https://redd.it/abc123")).toBe(true);
    expect(isRedditUrl("https://v.redd.it/1234567890ab")).toBe(true);
    expect(isRedditUrl("https://i.redd.it/sampleimage.jpg")).toBe(true);
    expect(isRedditUrl("Look at this https://www.reddit.com/r/test/comments/1a2b3c/demo/!")).toBe(true);
  });

  it("rejects spoofed or invalid Reddit URLs", () => {
    expect(isRedditUrl("https://reddit.com/")).toBe(false);
    expect(isRedditUrl("https://notreddit.com/r/test/comments/123/a")).toBe(false);
    expect(isRedditUrl("https://reddit.com.evil.example/r/test/comments/123")).toBe(false);
    expect(isRedditUrl("javascript:alert(1)")).toBe(false);
  });

  it("accepts valid Threads post URLs on threads.net and threads.com", () => {
    expect(isThreadsUrl("https://www.threads.net/@zuck/post/C8AbCdEfGhI")).toBe(true);
    expect(isThreadsUrl("https://threads.com/@creator.name/post/D123456789_a")).toBe(true);
    expect(isThreadsUrl("https://www.threads.net/t/C9XyZ12345")).toBe(true);
  });

  it("rejects spoofed or non-post Threads URLs", () => {
    expect(isThreadsUrl("https://www.threads.net/@zuck")).toBe(false);
    expect(isThreadsUrl("https://threads.net.evil.example/@u/post/123")).toBe(false);
    expect(isThreadsUrl("ftp://threads.net/@u/post/123")).toBe(false);
  });

  it("accepts valid TeraBox share links across major mirrors and query formats", () => {
    expect(isTeraboxUrl("https://terabox.com/s/1AbCdEfGhIjKlMnOpQrSt")).toBe(true);
    expect(isTeraboxUrl("https://www.1024terabox.com/sharing/link?surl=AbCdEf12345")).toBe(true);
    expect(isTeraboxUrl("https://teraboxapp.com/s/1XyZ987654321")).toBe(true);
    expect(isTeraboxUrl("https://teraboxlink.com/s/1MyAppApkShare")).toBe(true);
    expect(isTeraboxUrl("https://1024tera.com/s/1SampleShareLink")).toBe(true);
    expect(isTeraboxUrl("https://nephobox.com/s/1AnotherShareCode")).toBe(true);
  });

  it("rejects spoofed, bare, or unsafe TeraBox URLs", () => {
    expect(isTeraboxUrl("https://terabox.com/")).toBe(false);
    expect(isTeraboxUrl("https://terabox.com.evil.example/s/1AbCdEf")).toBe(false);
    expect(isTeraboxUrl("http://127.0.0.1/s/1AbCdEf")).toBe(false);
    expect(isTeraboxUrl("https://example.com/s/1AbCdEf")).toBe(false);
  });
});
