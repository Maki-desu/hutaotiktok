"use strict";

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function inferMimeType(filename) {
  const ext = String(filename || "")
    .toLowerCase()
    .split(".")
    .pop();
  switch (ext) {
    case "mp4":
    case "m4v":
      return "video/mp4";
    case "webm":
      return "video/webm";
    case "mov":
      return "video/quicktime";
    case "mkv":
      return "video/x-matroska";
    case "mp3":
      return "audio/mpeg";
    case "m4a":
      return "audio/mp4";
    case "aac":
      return "audio/aac";
    case "wav":
      return "audio/wav";
    case "ogg":
    case "opus":
      return "audio/ogg";
    case "flac":
      return "audio/flac";
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "bmp":
      return "image/bmp";
    default:
      return "application/octet-stream";
  }
}

function parseTimestampSeconds(hh, mm, ss) {
  return Number(hh) * 3600 + Number(mm) * 60 + Number(ss);
}

function runFfmpeg(ffmpegPath, args, options = {}) {
  const {
    expectedDurationSec = 0,
    startPercent = 5,
    endPercent = 96,
    statusLabel = "Processing media…",
    onProgress,
  } = options;

  return new Promise((resolve, reject) => {
    if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
      reject(new Error("Bundled FFmpeg binary was not found."));
      return;
    }

    const child = spawn(ffmpegPath, ["-hide_banner", ...args], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let detectedDuration = expectedDurationSec > 0 ? expectedDurationSec : 0;
    let stderrTail = "";
    let lastEmitAt = 0;
    const span = Math.max(1, endPercent - startPercent);

    if (onProgress) {
      onProgress(startPercent, statusLabel);
    }

    const handleChunk = (chunk) => {
      const text = chunk.toString("utf8");
      stderrTail = (stderrTail + text).slice(-4096);

      if (detectedDuration <= 0) {
        const durMatch = text.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
        if (durMatch) {
          detectedDuration = parseTimestampSeconds(durMatch[1], durMatch[2], durMatch[3]);
        }
      }

      if (onProgress && detectedDuration > 0) {
        const timeMatches = [...text.matchAll(/time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/g)];
        if (timeMatches.length > 0) {
          const latest = timeMatches[timeMatches.length - 1];
          const currentSec = parseTimestampSeconds(latest[1], latest[2], latest[3]);
          const ratio = Math.max(0, Math.min(1, currentSec / detectedDuration));
          const pct = Math.min(endPercent, Math.round(startPercent + ratio * span));
          const now = Date.now();
          if (now - lastEmitAt >= 120) {
            lastEmitAt = now;
            onProgress(pct, statusLabel);
          }
        }
      }
    };

    child.stdout.on("data", handleChunk);
    child.stderr.on("data", handleChunk);

    child.on("error", (err) => {
      reject(new Error(`Failed to launch FFmpeg: ${err.message}`));
    });

    child.on("close", (code) => {
      if (code === 0) {
        if (onProgress) onProgress(endPercent, statusLabel);
        resolve();
      } else {
        const cleanTail = stderrTail
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(-4)
          .join(" | ");
        reject(new Error(cleanTail || `FFmpeg exited with code ${code}.`));
      }
    });
  });
}

function ensureNonEmptyFile(filePath, label) {
  if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).size <= 0) {
    throw new Error(`FFmpeg produced an empty ${label} file.`);
  }
}

async function convertVideoToGif(ffmpegPath, inputFile, outputGif, maxSeconds, onProgress) {
  const clampedMaxSec = Math.max(1, Math.min(30, Number(maxSeconds) > 0 ? Number(maxSeconds) : 15));
  await runFfmpeg(
    ffmpegPath,
    [
      "-y",
      "-i",
      inputFile,
      "-t",
      String(clampedMaxSec),
      "-vf",
      "fps=15,scale='min(480,iw)':-2:flags=lanczos,split[s0][s1];" +
        "[s0]palettegen=max_colors=256:stats_mode=diff[p];" +
        "[s1][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle",
      "-loop",
      "0",
      outputGif,
    ],
    {
      expectedDurationSec: clampedMaxSec,
      startPercent: 5,
      endPercent: 94,
      statusLabel: "Converting to animated GIF…",
      onProgress,
    },
  );
  ensureNonEmptyFile(outputGif, "GIF");
}

function buildH264Mp4Args(inputPath, outputPath, crf, scaleFilter, includeAudio) {
  const args = ["-y", "-i", inputPath, "-map", "0:v:0"];
  if (includeAudio) {
    args.push("-map", "0:a:0?");
  } else {
    args.push("-an");
  }
  args.push(
    "-c:v",
    "libx264",
    "-profile:v",
    "main",
    "-level",
    "4.0",
    "-preset",
    "veryfast",
    "-crf",
    String(crf),
    "-pix_fmt",
    "yuv420p",
    "-vf",
    scaleFilter,
  );
  if (includeAudio) {
    args.push("-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "44100");
  }
  args.push("-movflags", "+faststart", "-max_muxing_queue_size", "1024", outputPath);
  return args;
}

async function compressVideo(ffmpegPath, inputFile, outputFile, crf, maxHeight, onProgress) {
  const clampedCrf = Math.max(18, Math.min(35, Number(crf) > 0 ? Number(crf) : 24));
  const mh = Number(maxHeight) || 0;
  const scaleFilter =
    mh > 0
      ? `scale='if(gt(ih,${mh}),-2,trunc(iw/2)*2)':'if(gt(ih,${mh}),${mh},trunc(ih/2)*2)'`
      : "scale=trunc(iw/2)*2:trunc(ih/2)*2";

  try {
    await runFfmpeg(
      ffmpegPath,
      buildH264Mp4Args(inputFile, outputFile, clampedCrf, scaleFilter, true),
      {
        startPercent: 4,
        endPercent: 96,
        statusLabel: "Compressing to compatible H.264 MP4…",
        onProgress,
      },
    );
  } catch {
    try {
      fs.unlinkSync(outputFile);
    } catch {
      /* ignore */
    }
    await runFfmpeg(
      ffmpegPath,
      buildH264Mp4Args(inputFile, outputFile, clampedCrf, scaleFilter, false),
      {
        startPercent: 4,
        endPercent: 96,
        statusLabel: "Compressing video track to H.264 MP4…",
        onProgress,
      },
    );
  }
  ensureNonEmptyFile(outputFile, "MP4");
}

async function convertMedia(ffmpegPath, inputFile, outputDir, options, onProgress) {
  const safeKind = String(options.sourceKind || "image").trim().toLowerCase();
  const safeTarget = String(options.targetFormat || "mp4").trim().toLowerCase();
  const clampedQuality = Math.max(
    10,
    Math.min(100, Number(options.imageQuality) > 0 ? Number(options.imageQuality) : 90),
  );
  const rawBitrate = Number(options.mp3BitrateKbps);
  const clampedBitrate = rawBitrate === 128 || rawBitrate === 320 ? rawBitrate : 192;
  const webpLossless = Boolean(options.webpLossless);

  // 1. Static image targets (png, jpg, webp, bmp), including First-Frame extraction
  if (["png", "jpg", "webp", "bmp"].includes(safeTarget)) {
    const outFile = path.join(outputDir, `converted.${safeTarget}`);
    const args = ["-y", "-i", inputFile, "-frames:v", "1"];
    if (safeTarget === "jpg") {
      // Map 10-100 quality -> ffmpeg mjpeg q:v 2..28
      const qv = Math.max(2, Math.min(28, Math.round(31 - (clampedQuality / 100) * 29)));
      args.push(
        "-vf",
        "format=rgba, split[fg][bg]; [bg]drawbox=c=white@1:t=fill[white]; [white][fg]overlay=format=auto,format=yuvj420p",
        "-q:v",
        String(qv),
      );
    } else if (safeTarget === "webp") {
      args.push(
        "-c:v",
        "libwebp",
        "-lossless",
        webpLossless ? "1" : "0",
        "-quality",
        String(webpLossless ? 100 : clampedQuality),
      );
    }
    args.push(outFile);

    await runFfmpeg(ffmpegPath, args, {
      expectedDurationSec: 1,
      startPercent: 15,
      endPercent: 96,
      statusLabel: `Encoding ${safeTarget.toUpperCase()} image…`,
      onProgress,
    });
    ensureNonEmptyFile(outFile, safeTarget.toUpperCase());
    return {
      file: outFile,
      mimeType: inferMimeType(outFile),
      extension: safeTarget,
    };
  }

  // 2. Audio targets (mp3, m4a, wav, ogg, flac)
  if (["mp3", "m4a", "wav", "ogg", "flac"].includes(safeTarget)) {
    const outFile = path.join(outputDir, `converted.${safeTarget}`);
    const statusLabel =
      safeTarget === "mp3"
        ? `Encoding MP3 (${clampedBitrate} kbps)…`
        : `Converting to ${safeTarget.toUpperCase()} audio…`;

    const buildAudioArgs = (useSilentInput) => {
      const base = useSilentInput
        ? ["-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", "3"]
        : ["-y", "-i", inputFile, "-vn"];
      if (safeTarget === "mp3") {
        return [...base, "-c:a", "libmp3lame", "-b:a", `${clampedBitrate}k`, "-ar", "44100", outFile];
      }
      if (safeTarget === "m4a") {
        return [...base, "-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-movflags", "+faststart", outFile];
      }
      if (safeTarget === "wav") {
        return [...base, "-c:a", "pcm_s16le", "-ar", "44100", "-ac", "2", outFile];
      }
      if (safeTarget === "flac") {
        return [...base, "-c:a", "flac", outFile];
      }
      return [...base, "-c:a", "libvorbis", "-q:a", "5", outFile];
    };

    try {
      await runFfmpeg(ffmpegPath, buildAudioArgs(false), {
        startPercent: 8,
        endPercent: 96,
        statusLabel,
        onProgress,
      });
    } catch {
      try {
        fs.unlinkSync(outFile);
      } catch {
        /* ignore */
      }
      if (safeTarget === "ogg") {
        try {
          await runFfmpeg(
            ffmpegPath,
            ["-y", "-i", inputFile, "-vn", "-c:a", "libopus", "-b:a", "128k", outFile],
            { startPercent: 8, endPercent: 96, statusLabel, onProgress },
          );
        } catch {
          try {
            fs.unlinkSync(outFile);
          } catch {
            /* ignore */
          }
          await runFfmpeg(ffmpegPath, buildAudioArgs(true), {
            expectedDurationSec: 3,
            startPercent: 8,
            endPercent: 96,
            statusLabel,
            onProgress,
          });
        }
      } else {
        await runFfmpeg(ffmpegPath, buildAudioArgs(true), {
          expectedDurationSec: 3,
          startPercent: 8,
          endPercent: 96,
          statusLabel,
          onProgress,
        });
      }
    }

    ensureNonEmptyFile(outFile, safeTarget.toUpperCase());
    return {
      file: outFile,
      mimeType: inferMimeType(outFile),
      extension: safeTarget,
    };
  }

  // 3. Animated WebP target
  if (safeTarget === "animated-webp") {
    const outWebp = path.join(outputDir, "converted.webp");
    await runFfmpeg(
      ffmpegPath,
      [
        "-y",
        "-i",
        inputFile,
        "-t",
        "15",
        "-vf",
        "fps=15,scale='min(512,iw)':-2:flags=lanczos",
        "-vcodec",
        "libwebp",
        "-lossless",
        "0",
        "-compression_level",
        "4",
        "-q:v",
        String(clampedQuality),
        "-loop",
        "0",
        "-an",
        "-vsync",
        "0",
        outWebp,
      ],
      {
        expectedDurationSec: 15,
        startPercent: 8,
        endPercent: 96,
        statusLabel: "Encoding animated WebP…",
        onProgress,
      },
    );
    ensureNonEmptyFile(outWebp, "Animated WebP");
    return {
      file: outWebp,
      mimeType: "image/webp",
      extension: "webp",
    };
  }

  // 4. Animated GIF target
  if (safeTarget === "gif") {
    const outGif = path.join(outputDir, "converted.gif");
    await convertVideoToGif(ffmpegPath, inputFile, outGif, 20, onProgress);
    return {
      file: outGif,
      mimeType: "image/gif",
      extension: "gif",
    };
  }

  // 5. MP4 / MOV / MKV container targets
  if (["mp4", "mov", "mkv"].includes(safeTarget)) {
    const outVid = path.join(outputDir, `converted.${safeTarget}`);
    const allowAudio = safeKind !== "animated-gif" && safeKind !== "animated-webp";
    const runEncode = async (withAudio) => {
      const args = ["-y", "-i", inputFile, "-map", "0:v:0"];
      if (withAudio) args.push("-map", "0:a:0?");
      else args.push("-an");
      args.push(
        "-c:v",
        "libx264",
        "-profile:v",
        "main",
        "-level",
        "4.0",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
        "-vf",
        "scale=trunc(iw/2)*2:trunc(ih/2)*2",
      );
      if (withAudio) {
        args.push("-c:a", "aac", "-b:a", "160k", "-ac", "2", "-ar", "44100");
      }
      if (safeTarget === "mp4" || safeTarget === "mov") {
        args.push("-movflags", "+faststart");
      }
      args.push(outVid);
      await runFfmpeg(ffmpegPath, args, {
        startPercent: 8,
        endPercent: 96,
        statusLabel: `Encoding ${safeTarget.toUpperCase()} video…`,
        onProgress,
      });
    };

    if (allowAudio) {
      try {
        await runEncode(true);
      } catch {
        try {
          fs.unlinkSync(outVid);
        } catch {
          /* ignore */
        }
        await runEncode(false);
      }
    } else {
      await runEncode(false);
    }

    ensureNonEmptyFile(outVid, safeTarget.toUpperCase());
    return {
      file: outVid,
      mimeType: inferMimeType(outVid),
      extension: safeTarget,
    };
  }

  // 6. WebM target
  if (safeTarget === "webm") {
    const outWebm = path.join(outputDir, "converted.webm");
    const allowAudio = safeKind !== "animated-gif" && safeKind !== "animated-webp";
    const buildWebmArgs = (withAudio) => {
      const args = [
        "-y",
        "-i",
        inputFile,
        "-c:v",
        "libvpx-vp9",
        "-crf",
        "32",
        "-b:v",
        "0",
        "-deadline",
        "good",
        "-cpu-used",
        "4",
        "-pix_fmt",
        "yuv420p",
        "-vf",
        "scale=trunc(iw/2)*2:trunc(ih/2)*2",
      ];
      if (withAudio) {
        args.push("-c:a", "libopus", "-b:a", "128k");
      } else {
        args.push("-an");
      }
      args.push(outWebm);
      return args;
    };

    try {
      await runFfmpeg(ffmpegPath, buildWebmArgs(allowAudio), {
        startPercent: 8,
        endPercent: 96,
        statusLabel: "Encoding WebM video…",
        onProgress,
      });
    } catch {
      try {
        fs.unlinkSync(outWebm);
      } catch {
        /* ignore */
      }
      await runFfmpeg(ffmpegPath, buildWebmArgs(false), {
        startPercent: 8,
        endPercent: 96,
        statusLabel: "Encoding WebM video…",
        onProgress,
      });
    }
    ensureNonEmptyFile(outWebm, "WebM");
    return {
      file: outWebm,
      mimeType: "video/webm",
      extension: "webm",
    };
  }

  throw new Error(`Unsupported target format: ${safeTarget}`);
}

async function cropMedia(ffmpegPath, inputFile, outputDir, options, onProgress) {
  const safeKind = String(options.sourceKind || "video").trim().toLowerCase();
  const safeX = Math.max(0, Math.round(Number(options.cropX) || 0));
  const safeY = Math.max(0, Math.round(Number(options.cropY) || 0));
  const safeW = Math.max(2, Math.round(Number(options.cropW) || 2));
  const safeH = Math.max(2, Math.round(Number(options.cropH) || 2));
  const safeDur = Number(options.durationSeconds) > 0 ? Number(options.durationSeconds) : 0;

  const cropExpr = `crop=min(${safeW}\\,iw-${safeX}):min(${safeH}\\,ih-${safeY}):min(${safeX}\\,max(0\\,iw-2)):min(${safeY}\\,max(0\\,ih-2))`;

  if (["image", "static-webp", "static-gif"].includes(safeKind)) {
    const ext = safeKind === "static-webp" ? "webp" : "png";
    const outImg = path.join(outputDir, `cropped.${ext}`);
    const args = ["-y", "-i", inputFile, "-frames:v", "1", "-vf", cropExpr];
    if (ext === "webp") {
      args.push("-c:v", "libwebp", "-lossless", "1", "-quality", "95");
    }
    args.push(outImg);
    await runFfmpeg(ffmpegPath, args, {
      expectedDurationSec: 1,
      startPercent: 15,
      endPercent: 96,
      statusLabel: "Cropping image…",
      onProgress,
    });
    ensureNonEmptyFile(outImg, ext.toUpperCase());
    return { file: outImg, mimeType: inferMimeType(outImg), extension: ext };
  }

  if (safeKind === "animated-gif") {
    const outGif = path.join(outputDir, "cropped.gif");
    await runFfmpeg(
      ffmpegPath,
      [
        "-y",
        "-i",
        inputFile,
        "-vf",
        `${cropExpr},split[s0][s1];[s0]palettegen=max_colors=256:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,
        "-loop",
        "0",
        outGif,
      ],
      {
        expectedDurationSec: safeDur > 0 ? safeDur : 10,
        startPercent: 10,
        endPercent: 96,
        statusLabel: "Cropping animated GIF…",
        onProgress,
      },
    );
    ensureNonEmptyFile(outGif, "GIF");
    return { file: outGif, mimeType: "image/gif", extension: "gif" };
  }

  const outMp4 = path.join(outputDir, "cropped.mp4");
  const vfFilter = `${cropExpr},scale=trunc(iw/2)*2:trunc(ih/2)*2`;
  const allowAudio = safeKind !== "animated-webp";

  if (allowAudio) {
    try {
      await runFfmpeg(ffmpegPath, buildH264Mp4Args(inputFile, outMp4, 20, vfFilter, true), {
        expectedDurationSec: safeDur,
        startPercent: 8,
        endPercent: 96,
        statusLabel: "Cropping video…",
        onProgress,
      });
    } catch {
      try {
        fs.unlinkSync(outMp4);
      } catch {
        /* ignore */
      }
      await runFfmpeg(ffmpegPath, buildH264Mp4Args(inputFile, outMp4, 20, vfFilter, false), {
        expectedDurationSec: safeDur,
        startPercent: 8,
        endPercent: 96,
        statusLabel: "Cropping video…",
        onProgress,
      });
    }
  } else {
    await runFfmpeg(ffmpegPath, buildH264Mp4Args(inputFile, outMp4, 20, vfFilter, false), {
      expectedDurationSec: safeDur || 8,
      startPercent: 8,
      endPercent: 96,
      statusLabel: "Cropping motion frames to MP4…",
      onProgress,
    });
  }

  ensureNonEmptyFile(outMp4, "MP4");
  return { file: outMp4, mimeType: "video/mp4", extension: "mp4" };
}

function buildReversedH264Args(inputFile, outFile, audioMode, speed, boomerang, includeAudio) {
  const args = ["-y", "-i", inputFile];
  const hasSpeed = Math.abs(speed - 1.0) > 0.01;
  const speedVideoExpr = hasSpeed ? `,setpts=(PTS-STARTPTS)/${speed.toFixed(4)}` : "";
  const speedAudioExpr = hasSpeed ? `,atempo=${speed.toFixed(4)}` : "";

  if (boomerang) {
    let fc =
      `[0:v:0]split=2[fwd][rev_in];[rev_in]reverse[rev];` +
      `[fwd][rev]concat=n=2:v=1:a=0${speedVideoExpr},scale=trunc(iw/2)*2:trunc(ih/2)*2[vout]`;
    if (includeAudio) {
      if (audioMode === "reverse") {
        fc +=
          `;[0:a:0]asplit=2[afwd][arev_in];[arev_in]areverse[arev];` +
          `[afwd][arev]concat=n=2:v=0:a=1${speedAudioExpr}[aout]`;
      } else {
        fc +=
          `;[0:a:0]asplit=2[afwd][afwd2];` +
          `[afwd][afwd2]concat=n=2:v=0:a=1${speedAudioExpr}[aout]`;
      }
    }
    args.push("-filter_complex", fc, "-map", "[vout]");
    if (includeAudio) args.push("-map", "[aout]");
    else args.push("-an");
  } else {
    args.push("-map", "0:v:0");
    if (includeAudio) args.push("-map", "0:a:0");
    else args.push("-an");
    args.push("-vf", `reverse${speedVideoExpr},scale=trunc(iw/2)*2:trunc(ih/2)*2`);
    if (includeAudio) {
      if (audioMode === "reverse") {
        args.push("-af", `areverse${speedAudioExpr}`);
      } else if (hasSpeed) {
        args.push("-af", `atempo=${speed.toFixed(4)}`);
      }
    }
  }

  args.push(
    "-c:v",
    "libx264",
    "-profile:v",
    "main",
    "-level",
    "4.0",
    "-preset",
    "veryfast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
  );
  if (includeAudio) {
    args.push("-c:a", "aac", "-b:a", "160k", "-ac", "2", "-ar", "44100");
  }
  args.push("-movflags", "+faststart", "-max_muxing_queue_size", "1024", outFile);
  return args;
}

async function reverseVideo(ffmpegPath, inputFile, outputDir, options, onProgress) {
  let safeAudio = String(options.audioMode || "reverse").trim().toLowerCase();
  if (!["reverse", "mute", "keep"].includes(safeAudio)) safeAudio = "reverse";
  const rawSpeed = Number(options.speedMultiplier);
  const safeSpeed = Number.isFinite(rawSpeed) && rawSpeed >= 0.5 && rawSpeed <= 2.0 ? rawSpeed : 1.0;
  const boomerang = Boolean(options.boomerang);
  const safeDur = Number(options.durationSeconds) > 0 ? Number(options.durationSeconds) : 0;
  const expectedOutDur = safeDur > 0 ? (safeDur * (boomerang ? 2.0 : 1.0)) / safeSpeed : 0;

  const outMp4 = path.join(outputDir, boomerang ? "boomerang.mp4" : "reversed.mp4");
  const statusLabel = boomerang ? "Building boomerang video…" : "Reversing video…";
  const wantAudio = safeAudio !== "mute";

  if (wantAudio) {
    try {
      await runFfmpeg(
        ffmpegPath,
        buildReversedH264Args(inputFile, outMp4, safeAudio, safeSpeed, boomerang, true),
        {
          expectedDurationSec: expectedOutDur,
          startPercent: 10,
          endPercent: 96,
          statusLabel,
          onProgress,
        },
      );
    } catch {
      try {
        fs.unlinkSync(outMp4);
      } catch {
        /* ignore */
      }
      await runFfmpeg(
        ffmpegPath,
        buildReversedH264Args(inputFile, outMp4, "mute", safeSpeed, boomerang, false),
        {
          expectedDurationSec: expectedOutDur,
          startPercent: 10,
          endPercent: 96,
          statusLabel,
          onProgress,
        },
      );
    }
  } else {
    await runFfmpeg(
      ffmpegPath,
      buildReversedH264Args(inputFile, outMp4, "mute", safeSpeed, boomerang, false),
      {
        expectedDurationSec: expectedOutDur,
        startPercent: 10,
        endPercent: 96,
        statusLabel,
        onProgress,
      },
    );
  }

  ensureNonEmptyFile(outMp4, "MP4");
  return { file: outMp4, mimeType: "video/mp4", extension: "mp4" };
}

module.exports = {
  inferMimeType,
  runFfmpeg,
  convertVideoToGif,
  compressVideo,
  convertMedia,
  cropMedia,
  reverseVideo,
};
