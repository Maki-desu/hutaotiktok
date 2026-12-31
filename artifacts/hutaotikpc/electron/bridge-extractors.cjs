"use strict";

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");
const { inferMimeType, runFfmpeg } = require("./bridge-ffmpeg.cjs");

const DESKTOP_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

function fetchTextOrJson(url, options = {}) {
  const {
    method = "GET",
    headers = {},
    body = null,
    timeoutMs = 12000,
    maxRedirects = 6,
    asJson = false,
  } = options;

  return new Promise((resolve, reject) => {
    const step = (currentUrl, redirectsLeft, currentMethod, currentBody) => {
      let parsed;
      try {
        parsed = new URL(currentUrl);
      } catch (err) {
        reject(err);
        return;
      }

      const client = parsed.protocol === "https:" ? https : http;
      const reqHeaders = {
        "User-Agent": DESKTOP_USER_AGENT,
        Accept: asJson
          ? "application/json, text/plain, */*"
          : "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        ...headers,
      };
      if (currentBody && !reqHeaders["Content-Length"]) {
        reqHeaders["Content-Length"] = Buffer.byteLength(currentBody);
      }

      const req = client.request(
        parsed,
        {
          method: currentMethod,
          headers: reqHeaders,
          timeout: timeoutMs,
        },
        (res) => {
          const code = res.statusCode || 0;
          if (code >= 300 && code < 400 && res.headers.location) {
            res.resume();
            if (redirectsLeft <= 0) {
              reject(new Error("Too many redirects for " + url));
              return;
            }
            const nextUrl = new URL(res.headers.location, currentUrl).toString();
            const nextMethod = code === 307 || code === 308 ? currentMethod : "GET";
            const nextBody = nextMethod === currentMethod ? currentBody : null;
            step(nextUrl, redirectsLeft - 1, nextMethod, nextBody);
            return;
          }

          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            if (code < 200 || code >= 300) {
              reject(new Error(`HTTP ${code}`));
              return;
            }
            if (asJson) {
              try {
                resolve(JSON.parse(text));
              } catch (err) {
                reject(err);
              }
            } else {
              resolve(text);
            }
          });
        },
      );

      req.on("timeout", () => {
        req.destroy(new Error("Request timed out"));
      });
      req.on("error", reject);
      if (currentBody) req.write(currentBody);
      req.end();
    };

    step(url, maxRedirects, method, body);
  });
}

function downloadDirectUrlToFile(url, destFile, options = {}) {
  const { referer, onProgress, maxRedirects = 8 } = options;

  return new Promise((resolve, reject) => {
    const step = (currentUrl, redirectsLeft) => {
      let parsed;
      try {
        parsed = new URL(currentUrl);
      } catch (err) {
        reject(err);
        return;
      }

      const client = parsed.protocol === "https:" ? https : http;
      const reqHeaders = {
        "User-Agent": DESKTOP_USER_AGENT,
        Accept: "*/*",
      };
      if (referer) reqHeaders.Referer = referer;

      const req = client.get(parsed, { headers: reqHeaders, timeout: 45000 }, (res) => {
        const code = res.statusCode || 0;
        if (code >= 300 && code < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error("Too many redirects while downloading file."));
            return;
          }
          const nextUrl = new URL(res.headers.location, currentUrl).toString();
          step(nextUrl, redirectsLeft - 1);
          return;
        }

        if (code < 200 || code >= 300) {
          res.resume();
          reject(new Error(`Server returned HTTP ${code}`));
          return;
        }

        const totalBytes = Number(res.headers["content-length"]) || 0;
        let loadedBytes = 0;
        let lastEmitAt = 0;
        const startedAt = Date.now();
        fs.mkdirSync(path.dirname(destFile), { recursive: true });
        const out = fs.createWriteStream(destFile);

        res.on("data", (chunk) => {
          loadedBytes += chunk.length;
          const now = Date.now();
          if (onProgress && now - lastEmitAt >= 140) {
            lastEmitAt = now;
            let percent;
            let etaSeconds;
            if (totalBytes > 0) {
              percent = Math.min(94, 2 + Math.round((loadedBytes / totalBytes) * 92));
              const elapsedSec = (now - startedAt) / 1000;
              if (elapsedSec >= 0.4 && loadedBytes > 32768 && loadedBytes < totalBytes) {
                const bps = loadedBytes / elapsedSec;
                if (bps > 100) {
                  etaSeconds = Math.max(1, Math.round((totalBytes - loadedBytes) / bps));
                }
              }
            } else {
              const pseudo = 1 - Math.exp(-loadedBytes / (12 * 1024 * 1024));
              percent = Math.min(90, 2 + Math.round(pseudo * 88));
            }
            onProgress({
              percent,
              loadedBytes,
              totalBytes: totalBytes > 0 ? totalBytes : undefined,
              etaSeconds,
              status: "Downloading media…",
            });
          }
        });

        res.pipe(out);
        out.on("finish", () => {
          out.close(() => {
            if (!fs.existsSync(destFile) || fs.statSync(destFile).size <= 0) {
              reject(new Error("Downloaded media file was empty."));
              return;
            }
            resolve({ size: fs.statSync(destFile).size });
          });
        });
        out.on("error", (err) => {
          try {
            fs.unlinkSync(destFile);
          } catch {
            /* ignore */
          }
          reject(err);
        });
      });

      req.on("timeout", () => req.destroy(new Error("Connection timed out while downloading.")));
      req.on("error", reject);
    };

    step(url, maxRedirects);
  });
}

function parseSizeToBytes(numStr, unitStr) {
  const value = Number.parseFloat(numStr);
  if (!Number.isFinite(value)) return 0;
  const u = String(unitStr || "").toUpperCase();
  if (u.startsWith("G")) return Math.round(value * 1024 * 1024 * 1024);
  if (u.startsWith("M")) return Math.round(value * 1024 * 1024);
  if (u.startsWith("K")) return Math.round(value * 1024);
  return Math.round(value);
}

function runYtDlpJson(ytDlpPath, url, extraArgs = []) {
  return new Promise((resolve, reject) => {
    if (!ytDlpPath || !fs.existsSync(ytDlpPath)) {
      reject(new Error("Bundled yt-dlp binary is unavailable."));
      return;
    }

    const args = [
      "--dump-single-json",
      "--no-playlist",
      "--no-warnings",
      "--no-check-certificates",
      "--geo-bypass",
      ...extraArgs,
      url,
    ];

    const child = spawn(ytDlpPath, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const outChunks = [];
    let errText = "";

    child.stdout.on("data", (c) => outChunks.push(c));
    child.stderr.on("data", (c) => {
      errText = (errText + c.toString("utf8")).slice(-3000);
    });
    child.on("error", (err) => reject(new Error(`yt-dlp failed to start: ${err.message}`)));
    child.on("close", (code) => {
      const raw = Buffer.concat(outChunks).toString("utf8").trim();
      if (code === 0 && raw) {
        try {
          resolve(JSON.parse(raw));
          return;
        } catch (err) {
          reject(new Error(`Invalid JSON from yt-dlp: ${err.message}`));
          return;
        }
      }
      const cleanErr = errText
        .split(/\r?\n/)
        .map((l) => l.replace(/^ERROR:\s*/i, "").trim())
        .filter(Boolean)
        .slice(-2)
        .join(" ");
      reject(new Error(cleanErr || `Extractor exited with code ${code}.`));
    });
  });
}

function runYtDlpDownload(ytDlpPath, ffmpegPath, args, onProgress) {
  return new Promise((resolve, reject) => {
    if (!ytDlpPath || !fs.existsSync(ytDlpPath)) {
      reject(new Error("Bundled yt-dlp binary is unavailable."));
      return;
    }

    const fullArgs = [
      "--newline",
      "--no-playlist",
      "--no-warnings",
      "--no-check-certificates",
      "--geo-bypass",
    ];
    if (ffmpegPath && fs.existsSync(ffmpegPath)) {
      fullArgs.push("--ffmpeg-location", path.dirname(ffmpegPath));
    }
    fullArgs.push(...args);

    const child = spawn(ytDlpPath, fullArgs, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let errTail = "";
    let lastEmitAt = 0;

    const handleLine = (line) => {
      // Example: [download]  42.3% of   18.50MiB at    3.21MiB/s ETA 00:03
      const dlMatch = line.match(
        /\[download\]\s+(\d+(?:\.\d+)?)%(?:\s+of\s+~?\s*(\d+(?:\.\d+)?)([KMG]i?B))?(?:.*?ETA\s+(?:(\d+):)?(\d{2}):(\d{2}))?/i,
      );
      if (dlMatch && onProgress) {
        const now = Date.now();
        if (now - lastEmitAt >= 120) {
          lastEmitAt = now;
          const rawPct = Number.parseFloat(dlMatch[1]);
          const mappedPct = Math.max(3, Math.min(93, Math.round(3 + (rawPct / 100) * 90)));
          const totalBytes = dlMatch[2] ? parseSizeToBytes(dlMatch[2], dlMatch[3]) : undefined;
          const loadedBytes =
            totalBytes && Number.isFinite(rawPct)
              ? Math.round((rawPct / 100) * totalBytes)
              : undefined;
          let etaSeconds;
          if (dlMatch[5] !== undefined && dlMatch[6] !== undefined) {
            etaSeconds =
              (dlMatch[4] ? Number(dlMatch[4]) * 3600 : 0) +
              Number(dlMatch[5]) * 60 +
              Number(dlMatch[6]);
          }
          onProgress({
            percent: mappedPct,
            loadedBytes,
            totalBytes,
            etaSeconds: etaSeconds > 0 ? etaSeconds : undefined,
            status: "Downloading media stream…",
          });
        }
      } else if (/\[Merger\]|\[ExtractAudio\]/i.test(line) && onProgress) {
        onProgress({
          percent: 94,
          status: "Muxing media with FFmpeg…",
        });
      }
    };

    child.stdout.on("data", (chunk) => {
      const lines = chunk.toString("utf8").split(/\r?\n/);
      for (const line of lines) {
        if (line.trim()) handleLine(line);
      }
    });
    child.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      errTail = (errTail + text).slice(-3000);
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) handleLine(line);
      }
    });
    child.on("error", (err) => reject(new Error(`yt-dlp failed to launch: ${err.message}`)));
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        const cleanErr = errTail
          .split(/\r?\n/)
          .map((l) => l.replace(/^ERROR:\s*/i, "").trim())
          .filter(Boolean)
          .slice(-2)
          .join(" ");
        reject(new Error(cleanErr || `Download failed with exit code ${code}.`));
      }
    });
  });
}

// ---------------------------------------------------------------------------
// TikTok
// ---------------------------------------------------------------------------

function normalizeTikwmUrl(val) {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed || trimmed.toLowerCase() === "null") return null;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (trimmed.startsWith("/")) return `https://www.tikwm.com${trimmed}`;
  return trimmed;
}

async function fetchTikTokViaTikwm(targetUrl) {
  const endpoints = ["https://www.tikwm.com/api/", "https://tikwm.com/api/"];
  let lastErr = new Error("TikWM could not fetch this TikTok link.");

  for (const endpoint of endpoints) {
    try {
      const body = new URLSearchParams({ url: targetUrl, hd: "1" }).toString();
      const json = await fetchTextOrJson(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
        asJson: true,
        timeoutMs: 9000,
      });
      if (json && json.code === 0 && json.data) {
        const d = json.data;
        const photos = Array.isArray(d.images)
          ? d.images.map(normalizeTikwmUrl).filter(Boolean)
          : [];
        const authorUsername = d.author?.unique_id || "unknown";
        const play = normalizeTikwmUrl(d.play);
        const hdplay = normalizeTikwmUrl(d.hdplay);
        const wmplay = normalizeTikwmUrl(d.wmplay);
        const music = normalizeTikwmUrl(d.music);
        const musicInfoPlay = normalizeTikwmUrl(d.music_info?.play);
        const rawId = d.id ?? d.aweme_id;
        const fallbackMatch = targetUrl.match(/\/(?:video|photo)\/(\d+)/i);
        const resolvedId =
          rawId !== undefined && rawId !== null && String(rawId).trim()
            ? String(rawId).trim()
            : fallbackMatch?.[1] || `tt-${Date.now()}`;

        const info = {
          id: resolvedId,
          title: d.title || "TikTok video",
          author: d.author?.nickname || authorUsername,
          authorUsername,
          authorAvatar: normalizeTikwmUrl(d.author?.avatar),
          thumbnail: normalizeTikwmUrl(d.cover) ?? normalizeTikwmUrl(d.origin_cover),
          duration: typeof d.duration === "number" ? d.duration : null,
          downloadUrls: {
            hd: hdplay ?? play ?? null,
            normal: play ?? null,
            low: wmplay ?? play ?? null,
            audio: music ?? musicInfoPlay ?? null,
          },
          isPhoto: photos.length > 0,
          photos,
          music: {
            title: d.music_info?.title || "Unknown",
            author: d.music_info?.author || "Unknown",
            url: musicInfoPlay ?? music ?? null,
          },
        };
        if (
          info.photos.length > 0 ||
          info.downloadUrls.hd ||
          info.downloadUrls.normal ||
          info.downloadUrls.low ||
          info.downloadUrls.audio
        ) {
          return info;
        }
      }
      if (json?.msg) lastErr = new Error(json.msg);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function fetchTikTokViaApi(apiBaseUrl, targetUrl) {
  if (!apiBaseUrl) throw new Error("No API base URL configured.");
  const endpoint = `${apiBaseUrl.replace(/\/+$/, "")}/api/tiktok/info`;
  const json = await fetchTextOrJson(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: targetUrl }),
    asJson: true,
    timeoutMs: 12000,
  });
  if (
    json &&
    ((Array.isArray(json.photos) && json.photos.length > 0) ||
      json.downloadUrls?.hd ||
      json.downloadUrls?.normal ||
      json.downloadUrls?.audio)
  ) {
    return json;
  }
  throw new Error(json?.error || "API did not return TikTok media.");
}

async function fetchTikTokInfo(targetUrl, apiBaseUrl, ytDlpPath, onProgress) {
  if (!targetUrl || !targetUrl.trim()) {
    throw new Error("Enter a valid TikTok link.");
  }
  onProgress?.({ percent: 25, status: "Fetching TikTok HD streams…" });

  try {
    return await Promise.any([
      fetchTikTokViaTikwm(targetUrl),
      fetchTikTokViaApi(apiBaseUrl, targetUrl),
    ]);
  } catch {
    // Fallback to on-device yt-dlp
  }

  onProgress?.({ percent: 65, status: "Trying on-device TikTok extractor…" });
  const raw = await runYtDlpJson(ytDlpPath, targetUrl);
  const formats = Array.isArray(raw.formats) ? raw.formats : [];
  const videoFormats = formats
    .filter((f) => f.url && f.vcodec && f.vcodec !== "none")
    .sort((a, b) => (b.height || 0) - (a.height || 0) || (b.tbr || 0) - (a.tbr || 0));
  const audioFormat = formats.find((f) => f.url && f.acodec && f.acodec !== "none" && (!f.vcodec || f.vcodec === "none"));
  const bestUrl = videoFormats[0]?.url || raw.url || null;
  const normalUrl = videoFormats[Math.min(1, Math.max(0, videoFormats.length - 1))]?.url || bestUrl;

  if (!bestUrl) {
    throw new Error("Could not extract downloadable TikTok streams.");
  }

  return {
    id: String(raw.id || `tt-${Date.now()}`),
    title: raw.title || raw.description || "TikTok video",
    author: raw.uploader || raw.creator || "TikTok Creator",
    authorUsername: raw.uploader_id || raw.uploader || "tiktok",
    authorAvatar: null,
    thumbnail: raw.thumbnail || null,
    duration: typeof raw.duration === "number" ? Math.round(raw.duration) : null,
    downloadUrls: {
      hd: bestUrl,
      normal: normalUrl,
      low: videoFormats[videoFormats.length - 1]?.url || normalUrl,
      audio: audioFormat?.url || null,
    },
    isPhoto: false,
    photos: [],
    music: {
      title: raw.track || "Original Sound",
      author: raw.artist || raw.uploader || "Unknown",
      url: audioFormat?.url || null,
    },
  };
}

// ---------------------------------------------------------------------------
// X / Twitter
// ---------------------------------------------------------------------------

async function fetchTwitterViaFx(targetUrl) {
  const idMatch = targetUrl.match(/\/status(?:es)?\/(\d+)/i);
  if (!idMatch) throw new Error("The X post URL does not contain a valid post ID.");
  const statusId = idMatch[1];
  const result = await fetchTextOrJson(`https://api.fxtwitter.com/i/status/${statusId}`, {
    asJson: true,
    timeoutMs: 9000,
  });
  if (result?.code !== 200 || !result?.tweet) {
    throw new Error("X provider could not find this post.");
  }
  const videos =
    result.tweet.media?.videos?.length > 0
      ? result.tweet.media.videos
      : (result.tweet.media?.all || []).filter((m) => m.type === "video" || m.type === "gif");

  for (const video of videos) {
    const mp4s = (video.formats || []).filter(
      (f) =>
        typeof f.url === "string" &&
        (f.container === "mp4" || f.url.toLowerCase().includes(".mp4")),
    );
    const h264 = mp4s.filter((f) => f.codec === "h264");
    const chosen = (h264.length > 0 ? h264 : mp4s)
      .map((f) => {
        const dim = f.url.match(/\/(\d{2,4})x(\d{2,4})\//);
        const height = dim ? Number(dim[2]) : video.height || 480;
        return { height, bitrate: f.bitrate || 0, downloadUrl: f.url };
      })
      .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate);

    if (chosen.length === 0 && typeof video.url === "string") {
      chosen.push({
        height: video.height || 480,
        bitrate: 0,
        downloadUrl: video.url,
      });
    }
    if (chosen.length === 0) continue;

    const byHeight = new Map();
    for (const item of chosen) {
      if (!byHeight.has(item.height)) {
        byHeight.set(item.height, {
          height: item.height,
          qualityLabel: `${item.height}p`,
          downloadUrl: item.downloadUrl,
        });
      }
    }
    const isGif =
      String(video.type || "").toLowerCase() === "gif" ||
      String(video.url || "").includes("/tweet_video/") ||
      chosen.some((c) => c.downloadUrl.includes("/tweet_video/"));

    return {
      id: result.tweet.id || statusId,
      title: result.tweet.text?.trim() || (isGif ? "X GIF" : "X Video"),
      thumbnail: video.thumbnail_url || null,
      channelName: result.tweet.author?.name || result.tweet.author?.screen_name || "X Creator",
      duration: video.duration || 0,
      isGif,
      formats: [...byHeight.values()].sort((a, b) => (b.height || 0) - (a.height || 0)),
    };
  }
  throw new Error("No downloadable video or GIF was found in this X post.");
}

async function fetchTwitterInfo(targetUrl, apiBaseUrl, ytDlpPath, onProgress) {
  if (!targetUrl || !targetUrl.trim()) {
    throw new Error("Enter a valid X / Twitter URL.");
  }
  onProgress?.({ percent: 30, status: "Fetching X video metadata…" });

  try {
    return await fetchTwitterViaFx(targetUrl);
  } catch {
    // Fallback to cloud API or yt-dlp
  }

  if (apiBaseUrl) {
    try {
      const json = await fetchTextOrJson(`${apiBaseUrl.replace(/\/+$/, "")}/api/twitter/info`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: targetUrl }),
        asJson: true,
        timeoutMs: 10000,
      });
      if (json && Array.isArray(json.formats) && json.formats.length > 0) {
        return json;
      }
    } catch {
      /* continue to yt-dlp */
    }
  }

  onProgress?.({ percent: 65, status: "Trying on-device X extractor…" });
  const raw = await runYtDlpJson(ytDlpPath, targetUrl);
  const rawFormats = (Array.isArray(raw.formats) ? raw.formats : [])
    .filter((f) => f.url && f.ext === "mp4" && f.vcodec !== "none")
    .sort((a, b) => (b.height || 0) - (a.height || 0) || (b.tbr || 0) - (a.tbr || 0));

  const byHeight = new Map();
  for (const f of rawFormats) {
    const h = f.height || 480;
    if (!byHeight.has(h)) {
      byHeight.set(h, { height: h, qualityLabel: `${h}p`, downloadUrl: f.url });
    }
  }
  if (byHeight.size === 0 && raw.url) {
    const h = raw.height || 480;
    byHeight.set(h, { height: h, qualityLabel: `${h}p`, downloadUrl: raw.url });
  }
  if (byHeight.size === 0) {
    throw new Error("No downloadable video or GIF was found in this X post.");
  }

  return {
    id: String(raw.id || Date.now()),
    title: raw.title || raw.description || "X Video",
    thumbnail: raw.thumbnail || null,
    channelName: raw.uploader || "X Creator",
    duration: typeof raw.duration === "number" ? raw.duration : 0,
    isGif: Boolean(raw.url && String(raw.url).includes("/tweet_video/")),
    formats: [...byHeight.values()],
  };
}

// ---------------------------------------------------------------------------
// YouTube
// ---------------------------------------------------------------------------

async function fetchYouTubeInfo(url, ytDlpPath, onProgress) {
  onProgress?.({ percent: 15, status: "Connecting to YouTube…" });
  onProgress?.({ percent: 45, status: "Reading YouTube video formats…" });
  const info = await runYtDlpJson(ytDlpPath, url);
  onProgress?.({ percent: 90, status: "Preparing download qualities…" });

  const rawFormats = Array.isArray(info.formats) ? info.formats : [];
  const hasAudioStream = rawFormats.some((f) => f.acodec && f.acodec !== "none");
  const availableHeights = new Map();

  for (const f of rawFormats) {
    const vcodec = f.vcodec;
    const acodec = f.acodec;
    const ext = f.ext;
    const height = Number(f.height) || 0;
    if (!vcodec || vcodec === "none" || height < 144 || height > 4320) continue;
    if (ext && !["mp4", "webm", "m3u8"].includes(ext)) continue;
    const needsMux = !acodec || acodec === "none";
    if (needsMux && !hasAudioStream) continue;
    const existing = availableHeights.get(height);
    if (existing === undefined || (existing && !needsMux)) {
      availableHeights.set(height, needsMux);
    }
  }

  const sortedHeights = [...availableHeights.keys()].sort((a, b) => b - a);
  const formats = sortedHeights.map((h) => ({
    formatStr: `${h}p`,
    qualityLabel: `${h}p`,
    needsMux: Boolean(availableHeights.get(h)),
  }));

  if (formats.length === 0) {
    for (const q of ["1080p", "720p", "480p", "360p"]) {
      formats.push({ formatStr: q, qualityLabel: q, needsMux: q !== "360p" });
    }
  }

  return {
    id: String(info.id || `yt-${Date.now()}`),
    title: (info.title && String(info.title).trim()) || "YouTube Video",
    thumbnail: info.thumbnail || null,
    channelName: info.uploader || info.channel || "Unknown",
    duration: typeof info.duration === "number" ? Math.round(info.duration) : 0,
    formats,
  };
}

async function downloadYouTubeMedia(url, formatStr, tempDir, ytDlpPath, ffmpegPath, onProgress) {
  const isAudio = formatStr === "audio";
  const outputTemplate = path.join(tempDir, "yt_out.%(ext)s");
  const args = ["-o", outputTemplate];

  if (isAudio) {
    args.push("-f", "bestaudio[ext=m4a]/bestaudio/best", "-x", "--audio-format", "m4a");
  } else {
    const heightMatch = String(formatStr || "").match(/(\d{3,4})/);
    const maxHeight = heightMatch ? Number(heightMatch[1]) : 1080;
    args.push(
      "-f",
      `bestvideo[height<=${maxHeight}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=${maxHeight}]+bestaudio/best[height<=${maxHeight}]/best`,
      "--merge-output-format",
      "mp4",
    );
  }
  args.push(url);

  await runYtDlpDownload(ytDlpPath, ffmpegPath, args, onProgress);

  const files = fs
    .readdirSync(tempDir)
    .filter((n) => !n.endsWith(".part") && !n.endsWith(".ytdl"))
    .map((n) => path.join(tempDir, n))
    .filter((p) => fs.statSync(p).isFile() && fs.statSync(p).size > 0);

  if (files.length === 0) {
    throw new Error("YouTube downloader did not produce an output file.");
  }
  files.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
  const output = files[0];
  const ext = path.extname(output).replace(/^\./, "").toLowerCase() || (isAudio ? "m4a" : "mp4");
  return { file: output, extension: ext, mimeType: inferMimeType(output) };
}

// ---------------------------------------------------------------------------
// Facebook
// ---------------------------------------------------------------------------

async function fetchFacebookInfo(url, ytDlpPath, onProgress) {
  onProgress?.({ percent: 20, status: "Connecting to Facebook…" });
  const info = await runYtDlpJson(ytDlpPath, url);
  onProgress?.({ percent: 92, status: "Preparing download options…" });
  return {
    title: (info.title && String(info.title).trim()) || "Facebook Video",
    thumbnail: info.thumbnail || null,
    hdUrl: null,
    sdUrl: null,
    nativeDownload: true,
  };
}

async function downloadFacebookMedia(url, quality, tempDir, ytDlpPath, ffmpegPath, onProgress) {
  const q = String(quality || "hd").toLowerCase();
  const isAudio = q === "audio" || q === "mp3";
  const outputTemplate = path.join(tempDir, "fb_out.%(ext)s");
  const args = ["-o", outputTemplate];

  if (isAudio) {
    args.push("-f", "bestaudio/best", "-x", "--audio-format", "mp3");
  } else if (q === "sd") {
    args.push("-f", "sd/best[height<=480]/worst", "--merge-output-format", "mp4");
  } else {
    args.push("-f", "bestvideo+bestaudio/hd/best", "--merge-output-format", "mp4");
  }
  args.push(url);

  await runYtDlpDownload(ytDlpPath, ffmpegPath, args, onProgress);

  const files = fs
    .readdirSync(tempDir)
    .filter((n) => !n.endsWith(".part") && !n.endsWith(".ytdl"))
    .map((n) => path.join(tempDir, n))
    .filter((p) => fs.statSync(p).isFile() && fs.statSync(p).size > 0);

  if (files.length === 0) {
    throw new Error("Facebook downloader did not produce an output file.");
  }
  files.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
  return {
    file: files[0],
    extension: path.extname(files[0]).replace(/^\./, "").toLowerCase() || (isAudio ? "mp3" : "mp4"),
    mimeType: inferMimeType(files[0]),
  };
}

// ---------------------------------------------------------------------------
// Pinterest & Instagram (Social)
// ---------------------------------------------------------------------------

function unescapeJsonUrl(raw) {
  return String(raw || "")
    .replace(/\\u0026/gi, "&")
    .replace(/\\u003a/gi, ":")
    .replace(/\\u002f/gi, "/")
    .replace(/\\\//g, "/")
    .replace(/&amp;/gi, "&");
}

async function tryDirectPinterestExtract(url) {
  const html = await fetchTextOrJson(url, {
    headers: { Referer: "https://www.pinterest.com/" },
    timeoutMs: 10000,
  });
  if (!html) return null;

  const pinIdMatch = url.match(/\/pin\/(?:[^/?#]*--)?(\d+)/i);
  const titleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["']/i);
  const thumbMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']*)["']/i);

  const videoMatches = [
    ...html.matchAll(
      /https?(?:\\u003a|:)(?:\\\/|\/){2}v[0-9a-z-]*\.pinimg\.com(?:\\\/|\/)videos(?:\\\/|\/)[^\s"'<>\\]+\.(?:mp4|m3u8)(?:\?[^\s"'<>\\]*)?/gi,
    ),
  ].map((m) => unescapeJsonUrl(m[0]));

  const mp4 = videoMatches.find((u) => u.toLowerCase().includes(".mp4"));
  const hls = videoMatches.find((u) => u.toLowerCase().includes(".m3u8"));

  if (mp4 || hls) {
    return {
      id: pinIdMatch?.[1] || `pin-${Date.now()}`,
      title: titleMatch?.[1]?.trim() || "Pinterest Video",
      thumbnail: thumbMatch?.[1] ? unescapeJsonUrl(thumbMatch[1]) : null,
      channelName: "Pinterest",
      duration: 0,
      height: 720,
      mediaType: "video",
      directUrl: mp4 || hls,
      canonicalUrl: url,
      nativeDownload: true,
    };
  }

  const imgMatch = html.match(
    /https?(?:\\u003a|:)(?:\\\/|\/){2}i\.pinimg\.com(?:\\\/|\/)originals(?:\\\/|\/)[^\s"'<>\\]+\.(?:jpg|jpeg|png|webp|gif)/i,
  );
  const bestImg = imgMatch ? unescapeJsonUrl(imgMatch[0]) : thumbMatch?.[1] ? unescapeJsonUrl(thumbMatch[1]) : null;
  if (bestImg) {
    return {
      id: pinIdMatch?.[1] || `pin-${Date.now()}`,
      title: titleMatch?.[1]?.trim() || "Pinterest Image",
      thumbnail: bestImg,
      channelName: "Pinterest",
      duration: 0,
      height: null,
      mediaType: "image",
      directUrl: bestImg,
      canonicalUrl: url,
      nativeDownload: true,
    };
  }
  return null;
}

async function tryDirectInstagramExtract(url) {
  const scMatch = url.match(/\/(reel|reels|p|tv)\/([A-Za-z0-9_-]{5,})/i);
  if (!scMatch) return null;
  const shortcode = scMatch[2];
  const embedUrl = `https://www.instagram.com/p/${shortcode}/embed/captioned/`;
  const html = await fetchTextOrJson(embedUrl, {
    headers: {
      Referer: "https://www.instagram.com/",
      "Sec-Fetch-Dest": "iframe",
      "Sec-Fetch-Mode": "navigate",
    },
    timeoutMs: 10000,
  });
  if (!html) return null;

  const videoMatch = html.match(/"video_url"\s*:\s*"((?:\\.|[^"\\])+)"/i);
  const displayMatch = html.match(/"display_url"\s*:\s*"((?:\\.|[^"\\])+)"/i);
  const userMatch = html.match(/"username"\s*:\s*"([A-Za-z0-9._]{1,64})"/);

  if (videoMatch) {
    return {
      id: shortcode,
      title: "Instagram Reel",
      thumbnail: displayMatch ? unescapeJsonUrl(displayMatch[1]) : null,
      channelName: userMatch?.[1] || "Instagram",
      duration: 0,
      height: 1080,
      mediaType: "video",
      directUrl: unescapeJsonUrl(videoMatch[1]),
      canonicalUrl: `https://www.instagram.com/reel/${shortcode}/`,
      nativeDownload: true,
    };
  }
  const indicatesVideo =
    /\/reel\/|\/reels\/|\/tv\//i.test(url) ||
    html.includes('"is_video":true') ||
    html.includes("WatchOnInstagram");
  if (displayMatch && !indicatesVideo) {
    const imgUrl = unescapeJsonUrl(displayMatch[1]);
    return {
      id: shortcode,
      title: "Instagram Photo",
      thumbnail: imgUrl,
      channelName: userMatch?.[1] || "Instagram",
      duration: 0,
      height: null,
      mediaType: "image",
      directUrl: imgUrl,
      canonicalUrl: `https://www.instagram.com/p/${shortcode}/`,
      nativeDownload: true,
    };
  }
  return null;
}

async function fetchSocialInfo(platform, url, ytDlpPath, onProgress) {
  const rawPlatform = String(platform || "").toLowerCase();
  const normPlatform =
    rawPlatform === "instagram" || rawPlatform === "pinterest" || rawPlatform === "reddit" || rawPlatform === "threads"
      ? rawPlatform
      : "pinterest";
  const label =
    normPlatform === "instagram"
      ? "Instagram"
      : normPlatform === "reddit"
        ? "Reddit"
        : normPlatform === "threads"
          ? "Threads"
          : "Pinterest";
  onProgress?.({ percent: 20, status: `Resolving ${label} link…` });

  if (normPlatform === "instagram" || normPlatform === "pinterest") {
    try {
      const direct =
        normPlatform === "instagram"
          ? await tryDirectInstagramExtract(url)
          : await tryDirectPinterestExtract(url);
      if (direct && direct.directUrl) {
        return direct;
      }
    } catch {
      /* fallback to yt-dlp */
    }
  }

  onProgress?.({ percent: 60, status: `Extracting ${label} media streams…` });
  const info = await runYtDlpJson(ytDlpPath, url);
  const formats = Array.isArray(info.formats) ? info.formats : [];
  const bestVideo = formats
    .filter((f) => f.url && f.vcodec && f.vcodec !== "none")
    .sort((a, b) => (b.height || 0) - (a.height || 0) || (b.tbr || 0) - (a.tbr || 0))[0];

  const ext = String(bestVideo?.ext || info.ext || "").toLowerCase();
  const isImage = ["jpg", "jpeg", "png", "webp"].includes(ext) && !bestVideo;

  return {
    id: String(info.id || Date.now()),
    title: (info.title && String(info.title).trim()) || `${label} Media`,
    thumbnail: info.thumbnail || null,
    channelName: info.uploader || label,
    duration: typeof info.duration === "number" ? Math.round(info.duration) : 0,
    height: bestVideo?.height || info.height || null,
    mediaType: isImage ? "image" : "video",
    directUrl: bestVideo?.url || info.url || null,
    canonicalUrl: info.webpage_url || url,
    nativeDownload: true,
  };
}

async function downloadSocialMedia(
  platform,
  url,
  directUrl,
  mediaType,
  tempDir,
  ytDlpPath,
  ffmpegPath,
  onProgress,
) {
  const rawPlatform = String(platform || "").toLowerCase();
  const referer =
    rawPlatform === "instagram"
      ? "https://www.instagram.com/"
      : rawPlatform === "reddit"
        ? "https://www.reddit.com/"
        : rawPlatform === "threads"
          ? "https://www.threads.net/"
          : "https://www.pinterest.com/";
  const isImage = mediaType === "image";

  if (directUrl && /^https?:\/\//i.test(directUrl)) {
    const lowerUrl = directUrl.toLowerCase();
    if (!isImage && lowerUrl.includes(".m3u8")) {
      const outMp4 = path.join(tempDir, "social_hls.mp4");
      await runFfmpeg(
        ffmpegPath,
        [
          "-y",
          "-headers",
          `Referer: ${referer}\r\nUser-Agent: ${DESKTOP_USER_AGENT}\r\n`,
          "-i",
          directUrl,
          "-c",
          "copy",
          "-bsf:a",
          "aac_adtstoasc",
          "-movflags",
          "+faststart",
          outMp4,
        ],
        { startPercent: 5, endPercent: 94, statusLabel: "Downloading HLS video…", onProgress: (pct, status) => onProgress?.({ percent: pct, status }) },
      );
      return { file: outMp4, extension: "mp4", mimeType: "video/mp4", mediaType: "video" };
    }

    let ext = isImage ? "jpg" : "mp4";
    if (lowerUrl.includes(".png")) ext = "png";
    else if (lowerUrl.includes(".webp")) ext = "webp";
    else if (lowerUrl.includes(".gif")) ext = "gif";

    const destFile = path.join(tempDir, `social_direct.${ext}`);
    try {
      await downloadDirectUrlToFile(directUrl, destFile, { referer, onProgress });
      return {
        file: destFile,
        extension: ext,
        mimeType: inferMimeType(destFile),
        mediaType: isImage ? "image" : "video",
      };
    } catch {
      /* fallback to yt-dlp if CDN link expired */
    }
  }

  const outputTemplate = path.join(tempDir, "social_out.%(ext)s");
  await runYtDlpDownload(
    ytDlpPath,
    ffmpegPath,
    ["-o", outputTemplate, "--merge-output-format", "mp4", url],
    onProgress,
  );

  const files = fs
    .readdirSync(tempDir)
    .filter((n) => !n.endsWith(".part") && !n.endsWith(".ytdl"))
    .map((n) => path.join(tempDir, n))
    .filter((p) => fs.statSync(p).isFile() && fs.statSync(p).size > 0);
  if (files.length === 0) {
    throw new Error("Could not download media file.");
  }
  files.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
  const out = files[0];
  const ext = path.extname(out).replace(/^\./, "").toLowerCase() || (isImage ? "jpg" : "mp4");
  return {
    file: out,
    extension: ext,
    mimeType: inferMimeType(out),
    mediaType: ["jpg", "jpeg", "png", "webp", "gif"].includes(ext) ? "image" : "video",
  };
}

module.exports = {
  DESKTOP_USER_AGENT,
  downloadDirectUrlToFile,
  fetchTikTokInfo,
  fetchTwitterInfo,
  fetchYouTubeInfo,
  downloadYouTubeMedia,
  fetchFacebookInfo,
  downloadFacebookMedia,
  fetchSocialInfo,
  downloadSocialMedia,
};
