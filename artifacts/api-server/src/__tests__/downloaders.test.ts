import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import express from "express";
import {
  extractFacebookVideoFromHtml,
  isAllowedFacebookMediaUrl,
  isFacebookUrl,
} from "../lib/facebook";
import { raceFirstTruthy, streamUpstreamToResponse } from "../lib/stream-helpers";
import { resetMediaToolCaches, resolveFfmpegPath, resolveYtDlpCommand } from "../lib/media-tools";
import {
  buildGifFfmpegArgs,
  clampGifMaxSeconds,
  convertVideoFileToGif,
  isInstagramUrl,
  isPinterestUrl,
} from "../lib/pinterest";
import { isRedditUrl } from "../lib/reddit";
import {
  extractHlsSegmentUrls,
  rankSoundCloudCandidates,
  selectPreferredSoundCloudTranscoding,
} from "../lib/spotify";
import {
  extractRawItemsFromExternalPayload,
  extractTeraboxPageTokens,
  getAllowedTeraboxDownloadSuffixes,
  isTeraboxUrl,
  parseSizeStringToBytes,
} from "../lib/terabox";
import { isThreadsUrl } from "../lib/threads";
import { isTwitterUrl } from "../lib/twitter";
import { parseSafeHttpUrl } from "../lib/url-safety";
import {
  extractPlaylistNodesFromYouTubeJson,
  extractYtInitialDataJson,
  getYtDlpYouTubeExtraArgs,
  getYtDlpYouTubeProfileArgs,
  isAllowedYouTubeFormatStr,
  isYouTubeBotCheckError,
  parseYouTubePlaylistRssXml,
  resolveYouTubeVideoFormatSelector,
  YOUTUBE_YTDLP_CLIENT_PROFILES,
} from "../lib/youtube";
import {
  parseUnavailableDownloaders,
  sanitizeUnavailableDownloaders,
} from "../routes/admin";

describe("media-tools resolver", () => {
  it("finds bundled yt-dlp from nested package working directory", () => {
    resetMediaToolCaches();
    const resolved = resolveYtDlpCommand();
    assert.ok(resolved.command.length > 0);
    assert.ok(
      resolved.binaryPath === "yt-dlp" || existsSync(resolved.binaryPath),
      `Expected resolved binaryPath to exist or fallback to PATH, got ${resolved.binaryPath}`,
    );
  });

  it("checks ffmpeg availability without throwing", async () => {
    resetMediaToolCaches();
    const ffmpeg = await resolveFfmpegPath();
    assert.ok(ffmpeg === null || typeof ffmpeg === "string");
  });
});

describe("TeraBox helpers and security allowlists", () => {
  it("extracts jsToken, bdsToken, and dp-logid from TeraBox HTML variants", () => {
    const encodedHtml = `<script>eval(decodeURIComponent('fn%28%22AABBCCDDEEFF00112233445566778899%22%29'));"bdstoken":"tok_abc12345";var u="/share/list?dp-logid=8691234567890123456"</script>`;
    const t1 = extractTeraboxPageTokens(encodedHtml);
    assert.equal(t1.jsToken, "AABBCCDDEEFF00112233445566778899");
    assert.equal(t1.bdsToken, "tok_abc12345");
    assert.equal(t1.logId, "8691234567890123456");

    const plainHtml = `<script>window.jsToken = '1234567890abcdef1234567890abcdef';</script>`;
    const t2 = extractTeraboxPageTokens(plainHtml);
    assert.equal(t2.jsToken, "1234567890abcdef1234567890abcdef");
  });

  it("accepts TeraBox share domains including dm.terabox.app and rejects unrelated hosts", () => {
    assert.equal(isTeraboxUrl("https://terabox.app/s/1tKfmjvj3EfePz6PPEwVxgQ"), true);
    assert.equal(isTeraboxUrl("https://dm.terabox.app/sharing/link?surl=tKfmjvj3EfePz6PPEwVxgQ"), true);
    assert.equal(isTeraboxUrl("https://dm.1024tera.com/sharing/link?surl=abc123"), true);
    assert.equal(isTeraboxUrl("https://evil.example.com/s/1tKfmjvj3EfePz6PPEwVxgQ"), false);
  });

  it("parses byte sizes from numbers and human-readable strings", () => {
    assert.equal(parseSizeStringToBytes(4096), 4096);
    assert.equal(parseSizeStringToBytes("1048576"), 1048576);
    assert.equal(parseSizeStringToBytes("2.5 MB"), Math.floor(2.5 * 1024 * 1024));
    assert.equal(parseSizeStringToBytes("1.5 GB"), Math.floor(1.5 * 1024 ** 3));
    assert.equal(parseSizeStringToBytes("invalid"), 0);
  });

  it("normalizes both standard and emoji-keyed external resolver payloads", () => {
    const wdzonePayload = {
      "📄 Extracted Info": [
        {
          "📂 Title": "sample-video.mp4",
          "📏 Size": "14.2 MB",
          "🔽 Direct Download Link": "https://d-jp02-zen.terabox.com/file/abc123",
          "🖼️ Thumbnails": { "360x270": "https://data.1024tera.com/thumb.jpg" },
        },
      ],
    };
    const items = extractRawItemsFromExternalPayload(wdzonePayload);
    assert.equal(items.length, 1);
    assert.equal(items[0].server_filename, "sample-video.mp4");
    assert.equal(items[0].size, "14.2 MB");
    assert.equal(items[0].direct_link, "https://d-jp02-zen.terabox.com/file/abc123");
    assert.equal(items[0].thumbnails?.["360x270"], "https://data.1024tera.com/thumb.jpg");

    const standardPayload = {
      list: [{ fs_id: "9988", server_filename: "archive.zip", size: 2048, dlink: "https://d.1024terabox.com/x" }],
    };
    const stdItems = extractRawItemsFromExternalPayload(standardPayload);
    assert.equal(stdItems.length, 1);
    assert.equal(stdItems[0].fs_id, "9988");
    assert.equal(stdItems[0].dlink, "https://d.1024terabox.com/x");
  });

  it("allows legitimate TeraBox CDN hosts and blocks private or untrusted hosts", () => {
    const suffixes = getAllowedTeraboxDownloadSuffixes();
    assert.ok(parseSafeHttpUrl("https://d-jp02-zen.terabox.com/file/abc", undefined, suffixes));
    assert.ok(parseSafeHttpUrl("https://d.1024tera.co/file/abc", undefined, suffixes));
    assert.ok(parseSafeHttpUrl("https://wdzone-terabox-api.vercel.app/proxy?id=1", undefined, suffixes));
    assert.equal(parseSafeHttpUrl("http://127.0.0.1/secret", undefined, suffixes), null);
    assert.equal(parseSafeHttpUrl("http://169.254.169.254/latest/meta-data", undefined, suffixes), null);
    assert.equal(parseSafeHttpUrl("https://evil.example.com/file.bin", undefined, suffixes), null);
  });
});

describe("Spotify SoundCloud candidate ranking", () => {
  it("filters out 30-second previews and ranks duration-matched original tracks highest", () => {
    const ranked = rankSoundCloudCandidates(
      [
        {
          webpage_url: "https://soundcloud.com/a/preview",
          title: "Blinding Lights",
          uploader: "The Weeknd",
          duration: 30,
        },
        {
          webpage_url: "https://soundcloud.com/b/slowed",
          title: "Blinding Lights (Slowed + Reverb Remix)",
          uploader: "Editz",
          duration: 245,
        },
        {
          webpage_url: "https://soundcloud.com/c/full",
          title: "The Weeknd - Blinding Lights",
          uploader: "The Weeknd Official",
          duration: 200,
        },
      ],
      "Blinding Lights",
      "The Weeknd",
      200,
    );

    assert.equal(ranked.length, 2);
    assert.equal(ranked[0].webpage_url, "https://soundcloud.com/c/full");
  });

  it("keeps remix preference when user explicitly requests a remix track", () => {
    const ranked = rankSoundCloudCandidates(
      [
        {
          webpage_url: "https://soundcloud.com/a/orig",
          title: "Blinding Lights",
          uploader: "The Weeknd",
          duration: 200,
        },
        {
          webpage_url: "https://soundcloud.com/b/remix",
          title: "Blinding Lights Remix",
          uploader: "The Weeknd",
          duration: 205,
        },
      ],
      "Blinding Lights Remix",
      "The Weeknd",
      205,
    );

    assert.equal(ranked[0].webpage_url, "https://soundcloud.com/b/remix");
  });

  it("prefers full progressive MP3 or high-bitrate AAC HLS transcodings and skips snipped/abr_sq streams", () => {
    const pickedAac = selectPreferredSoundCloudTranscoding([
      {
        url: "https://api-v2.soundcloud.com/media/1/stream/hls",
        preset: "abr_sq",
        snipped: false,
        format: { protocol: "hls", mime_type: "audio/mpegurl" },
      },
      {
        url: "https://api-v2.soundcloud.com/media/2/stream/progressive",
        preset: "mp3_0_1",
        snipped: true,
        format: { protocol: "progressive", mime_type: "audio/mpeg" },
      },
      {
        url: "https://api-v2.soundcloud.com/media/3/stream/hls",
        preset: "aac_160k",
        snipped: false,
        format: { protocol: "hls", mime_type: 'audio/mp4; codecs="mp4a.40.2"' },
      },
    ]);
    assert.equal(pickedAac?.kind, "hls-m4a");
    assert.equal(pickedAac?.transcoding.preset, "aac_160k");

    const pickedProg = selectPreferredSoundCloudTranscoding([
      {
        url: "https://api-v2.soundcloud.com/media/3/stream/hls",
        preset: "aac_160k",
        snipped: false,
        format: { protocol: "hls", mime_type: 'audio/mp4; codecs="mp4a.40.2"' },
      },
      {
        url: "https://api-v2.soundcloud.com/media/4/stream/progressive",
        preset: "mp3_1_0",
        snipped: false,
        format: { protocol: "progressive", mime_type: "audio/mpeg" },
      },
    ]);
    assert.equal(pickedProg?.kind, "progressive-mp3");
  });

  it("extracts init map and segment URLs from SoundCloud HLS manifests while rejecting untrusted hosts", () => {
    const playlist = [
      "#EXTM3U",
      '#EXT-X-MAP:URI="https://playback.media-streaming.soundcloud.cloud/abc/init.mp4"',
      "#EXTINF:10.0,",
      "https://playback.media-streaming.soundcloud.cloud/abc/data000.m4s",
      "#EXTINF:10.0,",
      "https://evil.example.com/malicious.m4s",
      "#EXTINF:10.0,",
      "data001.m4s",
    ].join("\n");

    const urls = extractHlsSegmentUrls(
      playlist,
      "https://playback.media-streaming.soundcloud.cloud/abc/playlist.m3u8",
    );
    assert.deepEqual(urls, [
      "https://playback.media-streaming.soundcloud.cloud/abc/init.mp4",
      "https://playback.media-streaming.soundcloud.cloud/abc/data000.m4s",
      "https://playback.media-streaming.soundcloud.cloud/abc/data001.m4s",
    ]);
  });
});

describe("YouTube playlist extraction", () => {
  it("extracts ytInitialData JSON from var and window bracket assignments", () => {
    const html1 = `<script>var ytInitialData = {"metadata":{"playlistMetadataRenderer":{"title":"My {Quoted} \\"Mix\\""}}};</script>`;
    const parsed1 = extractYtInitialDataJson(html1);
    assert.equal(
      (parsed1?.metadata as { playlistMetadataRenderer?: { title?: string } })?.playlistMetadataRenderer?.title,
      'My {Quoted} "Mix"',
    );

    const html2 = `<script>window["ytInitialData"] = {"header":{"pageHeaderRenderer":{"pageTitle":"Favorites"}}};</script>`;
    const parsed2 = extractYtInitialDataJson(html2);
    assert.equal(
      (parsed2?.header as { pageHeaderRenderer?: { pageTitle?: string } })?.pageHeaderRenderer?.pageTitle,
      "Favorites",
    );
  });

  it("extracts standard, Mix panel, and YT Music playlist nodes while skipping private/deleted items", () => {
    const payload = {
      metadata: { playlistMetadataRenderer: { title: "Combined Test Playlist" } },
      header: { playlistHeaderRenderer: { ownerText: { simpleText: "Test Channel" } } },
      contents: [
        {
          playlistVideoRenderer: {
            videoId: "dQw4w9WgXcQ",
            title: { runs: [{ text: "Standard Track" }] },
            shortBylineText: { runs: [{ text: "Artist One" }] },
            lengthSeconds: "213",
          },
        },
        {
          playlistVideoRenderer: {
            videoId: "priv1234567",
            title: { simpleText: "[Private video]" },
          },
        },
        {
          playlistPanelVideoRenderer: {
            videoId: "fHI8X4OXluQ",
            title: { simpleText: "Mix Track" },
            shortBylineText: { simpleText: "Artist Two" },
            lengthText: { simpleText: "3:20" },
          },
        },
        {
          musicResponsiveListItemRenderer: {
            playlistItemData: { videoId: "9bZkp7q19f0" },
            flexColumns: [
              { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: "Music Track" }] } } },
              { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: "Artist Three • 10M plays" }] } } },
            ],
            fixedColumns: [
              { musicResponsiveListItemFixedColumnRenderer: { text: { simpleText: "4:12" } } },
            ],
          },
        },
        {
          lockupViewModel: {
            contentId: "Ddm7VUgw5Vw",
            contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
            contentImage: {
              thumbnailViewModel: {
                image: {
                  sources: [{ url: "https://i.ytimg.com/vi/Ddm7VUgw5Vw/hqdefault.jpg", width: 336 }],
                },
                overlays: [
                  {
                    thumbnailBottomOverlayViewModel: {
                      badges: [{ thumbnailBadgeViewModel: { text: "2:58" } }],
                    },
                  },
                ],
              },
            },
            metadata: {
              lockupMetadataViewModel: {
                title: { content: "Modern Lockup Track" },
                metadata: {
                  contentMetadataViewModel: {
                    metadataRows: [{ metadataParts: [{ text: { content: "Artist Four" } }] }],
                  },
                },
              },
            },
          },
        },
        {
          continuationItemRenderer: {
            continuationEndpoint: {
              continuationCommand: { token: "CONT_TOKEN_1234567890" },
            },
          },
        },
      ],
    };

    const result = extractPlaylistNodesFromYouTubeJson(payload);
    assert.equal(result.title, "Combined Test Playlist");
    assert.equal(result.channelName, "Test Channel");
    assert.equal(result.continuationToken, "CONT_TOKEN_1234567890");
    assert.equal(result.tracks.length, 4);
    assert.deepEqual(
      result.tracks.map((t) => ({ id: t.id, title: t.title, artist: t.artist, duration: t.duration })),
      [
        { id: "dQw4w9WgXcQ", title: "Standard Track", artist: "Artist One", duration: 213 },
        { id: "fHI8X4OXluQ", title: "Mix Track", artist: "Artist Two", duration: 200 },
        { id: "9bZkp7q19f0", title: "Music Track", artist: "Artist Three", duration: 252 },
        { id: "Ddm7VUgw5Vw", title: "Modern Lockup Track", artist: "Artist Four", duration: 178 },
      ],
    );
  });

  it("parses YouTube Atom RSS playlist XML", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
        <title>Top Hits &amp; More</title>
        <author><name>Music Channel</name></author>
        <entry>
          <yt:videoId>fHI8X4OXluQ</yt:videoId>
          <title>Blinding Lights</title>
          <author><name>The Weeknd</name></author>
          <media:thumbnail url="https://i.ytimg.com/vi/fHI8X4OXluQ/hqdefault.jpg"/>
        </entry>
      </feed>`;

    const info = parseYouTubePlaylistRssXml(
      xml,
      "PL1234567890",
      "https://www.youtube.com/playlist?list=PL1234567890",
    );
    assert.ok(info);
    assert.equal(info.title, "Top Hits & More");
    assert.equal(info.channelName, "Music Channel");
    assert.equal(info.tracks.length, 1);
    assert.equal(info.tracks[0].id, "fHI8X4OXluQ");
    assert.equal(info.tracks[0].artist, "The Weeknd");
  });

  it("validates YouTube format selectors strictly including hyphenated yt-dlp IDs", () => {
    assert.equal(isAllowedYouTubeFormatStr("18"), true);
    assert.equal(isAllowedYouTubeFormatStr("137+140"), true);
    assert.equal(isAllowedYouTubeFormatStr("137+140-drc"), true);
    assert.equal(isAllowedYouTubeFormatStr("251-drc"), true);
    assert.equal(isAllowedYouTubeFormatStr("720p"), true);
    assert.equal(isAllowedYouTubeFormatStr("best"), true);
    assert.equal(isAllowedYouTubeFormatStr("-18"), false);
    assert.equal(isAllowedYouTubeFormatStr("18; rm -rf /"), false);
    assert.equal(isAllowedYouTubeFormatStr("--exec evil"), false);
  });

  it("detects YouTube bot-check errors and supplies node JS runtime and multi-client 403 retry args", () => {
    assert.equal(
      isYouTubeBotCheckError(new Error("ERROR: [youtube] abc: Sign in to confirm you’re not a bot.")),
      true,
    );
    assert.equal(isYouTubeBotCheckError(new Error("Network timeout")), false);
    const args = getYtDlpYouTubeExtraArgs(true);
    assert.ok(args.includes("--js-runtimes"));
    assert.ok(args.includes("node"));
    assert.ok(args.includes("--no-cache-dir"));
    assert.ok(YOUTUBE_YTDLP_CLIENT_PROFILES.length >= 4);

    const profile0 = getYtDlpYouTubeProfileArgs(0);
    const profile1 = getYtDlpYouTubeProfileArgs(1);
    assert.ok(profile0.includes("youtube:skip=translated_subs"));
    assert.ok(profile1.includes("--force-ipv4"));
    assert.ok(profile1.some((a) => a.includes("tv,web_safari")));

    const selector1440 = resolveYouTubeVideoFormatSelector("1440p", true);
    assert.ok(selector1440.includes("height<=1440"));
    assert.ok(selector1440.includes("vcodec^=avc1"));
    assert.equal(resolveYouTubeVideoFormatSelector("137+140", true, false), "137+140");
    assert.ok(resolveYouTubeVideoFormatSelector("137+140", true, true).includes("bestvideo[ext=mp4]"));
  });
});

describe("Unavailable downloader status sanitization", () => {
  it("keeps valid download platforms, trims labels, and drops unknown or blank entries", () => {
    const clean = sanitizeUnavailableDownloaders({
      YouTube: "  Problem · Not working properly  ",
      terabox: "Broken\nnow",
      spotify: "   ",
      unknown_site: "Broken",
    });
    assert.deepEqual(clean, {
      youtube: "Problem · Not working properly",
      terabox: "Broken now",
    });

    assert.deepEqual(parseUnavailableDownloaders('{"youtube":"Broken"}'), {
      youtube: "Broken",
    });
    assert.deepEqual(parseUnavailableDownloaders("not-valid-json"), {});
  });
});

describe("Social platform URL and media host validation", () => {
  it("validates Facebook page URLs and restricts stream URLs to Facebook CDN hosts", () => {
    assert.equal(isFacebookUrl("https://www.facebook.com/watch/?v=10153231379946729"), true);
    assert.equal(isFacebookUrl("https://fb.watch/abc12345/"), true);
    assert.equal(isFacebookUrl("https://m.facebook.com/reel/123456"), true);
    assert.equal(isFacebookUrl("https://evil.example.com/watch/?v=123"), false);
    assert.equal(isFacebookUrl("http://127.0.0.1:3000/facebook"), false);

    assert.equal(isAllowedFacebookMediaUrl("https://video-tpe5-1.xx.fbcdn.net/v/t42/video.mp4"), true);
    assert.equal(isAllowedFacebookMediaUrl("https://scontent.xx.fbcdn.net/v/t39/media.mp4"), true);
    assert.equal(isAllowedFacebookMediaUrl("http://video-tpe5-1.xx.fbcdn.net/v/video.mp4"), false);
    assert.equal(isAllowedFacebookMediaUrl("https://169.254.169.254/latest/meta-data"), false);
    assert.equal(isAllowedFacebookMediaUrl("https://evil.example.com/video.mp4"), false);
  });

  it("validates Pinterest, Instagram, Twitter, Reddit, and Threads URLs strictly", () => {
    assert.equal(isPinterestUrl("https://www.pinterest.com/pin/99360735500167749/"), true);
    assert.equal(isPinterestUrl("https://pin.it/abc123"), true);
    assert.equal(isPinterestUrl("https://evil.example.com/pin/123"), false);

    assert.equal(isInstagramUrl("https://www.instagram.com/reel/C5v9t3vR3qB/"), true);
    assert.equal(isInstagramUrl("https://evil.example.com/reel/C5v9t3vR3qB/"), false);

    assert.equal(isTwitterUrl("https://x.com/SpaceX/status/1845442658397049011"), true);
    assert.equal(isTwitterUrl("https://evil.example.com/SpaceX/status/123"), false);

    assert.equal(isRedditUrl("https://www.reddit.com/r/aww/comments/k7v48w/cat/"), true);
    assert.equal(isRedditUrl("https://redd.it/k7v48w"), true);
    assert.equal(isRedditUrl("https://evil.example.com/r/aww/comments/k7v48w"), false);

    assert.equal(isThreadsUrl("https://www.threads.net/@zuck/post/CuU-bP_rR5_"), true);
    assert.equal(isThreadsUrl("https://evil.example.com/@zuck/post/CuU-bP_rR5_"), false);
  });
});

const execFileAsync = promisify(execFile);

describe("Pinterest MP4 to GIF conversion", () => {
  it("clamps maxSeconds between 1 and 30 with 15s default", () => {
    assert.equal(clampGifMaxSeconds(), 15);
    assert.equal(clampGifMaxSeconds(Number.NaN), 15);
    assert.equal(clampGifMaxSeconds(0), 1);
    assert.equal(clampGifMaxSeconds(-5), 1);
    assert.equal(clampGifMaxSeconds(12.6), 13);
    assert.equal(clampGifMaxSeconds(99), 30);
  });

  it("builds palettegen/paletteuse FFmpeg args with looping enabled", () => {
    const args = buildGifFfmpegArgs("/tmp/in.mp4", "/tmp/out.gif", 20);
    assert.ok(args.includes("-i"));
    assert.equal(args[args.indexOf("-i") + 1], "/tmp/in.mp4");
    assert.equal(args[args.indexOf("-t") + 1], "20");
    assert.equal(args[args.indexOf("-loop") + 1], "0");
    const vf = args[args.indexOf("-vf") + 1];
    assert.ok(vf.includes("palettegen"));
    assert.ok(vf.includes("paletteuse"));
    assert.equal(args[args.length - 1], "/tmp/out.gif");
  });

  it("converts a real MP4 file into a valid GIF89a animation using FFmpeg", async () => {
    const ffmpegPath = await resolveFfmpegPath();
    assert.ok(ffmpegPath, "Expected FFmpeg to be available for GIF conversion test");

    const sampleMp4 = join(tmpdir(), `pinterest_test_in_${Date.now()}.mp4`);
    let gifPath: string | null = null;
    try {
      await execFileAsync(
        ffmpegPath,
        [
          "-y",
          "-f", "lavfi",
          "-i", "color=c=red:s=160x120:d=1",
          "-c:v", "libx264",
          "-pix_fmt", "yuv420p",
          sampleMp4,
        ],
        { timeout: 30_000 },
      );

      gifPath = await convertVideoFileToGif(sampleMp4, 5, "pinterest_unit_test");
      assert.ok(existsSync(gifPath), "Expected output GIF file to exist");
      const bytes = readFileSync(gifPath);
      assert.ok(bytes.length > 64, "Expected non-empty GIF file");
      const header = bytes.subarray(0, 6).toString("ascii");
      assert.equal(header, "GIF89a");
    } finally {
      if (existsSync(sampleMp4)) unlinkSync(sampleMp4);
      if (gifPath && existsSync(gifPath)) unlinkSync(gifPath);
    }
  });
});

describe("Fast parallel fetch and direct streaming helpers", () => {
  it("raceFirstTruthy resolves on the fastest non-null probe and aborts slower siblings", async () => {
    let slowAborted = false;
    const started = Date.now();
    const winner = await raceFirstTruthy<string>(
      [
        (signal) =>
          new Promise<string | null>((resolve) => {
            const timer = setTimeout(() => resolve("slow"), 2_000);
            signal.addEventListener("abort", () => {
              slowAborted = true;
              clearTimeout(timer);
              resolve(null);
            });
          }),
        async () => {
          await new Promise((r) => setTimeout(r, 15));
          return "fast";
        },
        async () => null,
      ],
      3_000,
    );
    const elapsedMs = Date.now() - started;
    assert.equal(winner, "fast");
    assert.equal(slowAborted, true);
    assert.ok(elapsedMs < 500, `Expected fast resolution, took ${elapsedMs}ms`);

    const allMiss = await raceFirstTruthy<string>([
      async () => null,
      async () => {
        throw new Error("boom");
      },
    ]);
    assert.equal(allMiss, null);
  });

  it("streamUpstreamToResponse pipes bytes progressively with Content-Length and CORS headers", async () => {
    const app = express();
    const chunkA = Buffer.alloc(16 * 1024, 0x61);
    const chunkB = Buffer.alloc(16 * 1024, 0x62);
    const totalLength = chunkA.length + chunkB.length;

    app.get("/test-stream", async (_req, res) => {
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(new Uint8Array(chunkA));
          await new Promise((r) => setTimeout(r, 20));
          controller.enqueue(new Uint8Array(chunkB));
          controller.close();
        },
      });
      const upstream = new Response(body, {
        status: 200,
        headers: {
          "content-type": "video/mp4",
          "content-length": String(totalLength),
        },
      });
      await streamUpstreamToResponse(upstream, res, {
        contentType: "video/mp4",
        filename: "sample video.mp4",
        logTag: "unit-test",
      });
    });

    const server = await new Promise<import("node:http").Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    try {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      const res = await fetch(`http://127.0.0.1:${address.port}/test-stream`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("content-type"), "video/mp4");
      assert.equal(res.headers.get("content-length"), String(totalLength));
      assert.ok(res.headers.get("access-control-expose-headers")?.includes("Content-Length"));
      assert.ok(res.headers.get("content-disposition")?.includes("sample%20video.mp4"));
      const buf = Buffer.from(await res.arrayBuffer());
      assert.equal(buf.length, totalLength);
      assert.equal(buf[0], 0x61);
      assert.equal(buf[buf.length - 1], 0x62);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("extractFacebookVideoFromHtml extracts allowed fbcdn HD/SD streams and rejects untrusted hosts", () => {
    const html = `<!doctype html><html><head>
      <meta property="og:title" content="Sunset Timelapse | Facebook" />
      <meta property="og:image" content="https://scontent.xx.fbcdn.net/v/t1/thumb.jpg" />
    </head><body><script>
      {"browser_native_hd_url":"https:\\/\\/video-tpe5-1.xx.fbcdn.net\\/v\\/t42\\/hd.mp4?oe=1\\u0026oh=2",
       "browser_native_sd_url":"https:\\/\\/video-tpe5-1.xx.fbcdn.net\\/v\\/t42\\/sd.mp4?oe=1\\u0026oh=2"}
    </script></body></html>`;

    const info = extractFacebookVideoFromHtml(html);
    assert.ok(info);
    assert.equal(info.title, "Sunset Timelapse");
    assert.equal(info.thumbnail, "https://scontent.xx.fbcdn.net/v/t1/thumb.jpg");
    assert.equal(info.hdUrl, "https://video-tpe5-1.xx.fbcdn.net/v/t42/hd.mp4?oe=1&oh=2");
    assert.equal(info.sdUrl, "https://video-tpe5-1.xx.fbcdn.net/v/t42/sd.mp4?oe=1&oh=2");

    const untrustedHtml = `<html><body><script>
      {"browser_native_hd_url":"https:\\/\\/evil.example.com\\/fake.mp4","playable_url":"http:\\/\\/127.0.0.1\\/secret.mp4"}
    </script></body></html>`;
    assert.equal(extractFacebookVideoFromHtml(untrustedHtml), null);
  });
});



