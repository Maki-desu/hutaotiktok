import { execFileSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, "..");
const workspaceRoot = path.resolve(pkgRoot, "..", "..");
const buildDir = path.join(pkgRoot, "build");
const binDir = path.join(pkgRoot, "bin");

fs.mkdirSync(buildDir, { recursive: true });
fs.mkdirSync(binDir, { recursive: true });

function downloadFile(url, destPath, maxRedirects = 8) {
  return new Promise((resolve, reject) => {
    const request = (currentUrl, redirectsLeft) => {
      https
        .get(
          currentUrl,
          {
            headers: {
              "User-Agent": "HutaoTikPC-Builder/1.3.4",
              Accept: "*/*",
            },
          },
          (res) => {
            if (
              res.statusCode &&
              res.statusCode >= 300 &&
              res.statusCode < 400 &&
              res.headers.location
            ) {
              res.resume();
              if (redirectsLeft <= 0) {
                reject(new Error("Too many redirects while downloading " + url));
                return;
              }
              const nextUrl = new URL(res.headers.location, currentUrl).toString();
              request(nextUrl, redirectsLeft - 1);
              return;
            }
            if (res.statusCode !== 200) {
              res.resume();
              reject(
                new Error(`Download failed with HTTP ${res.statusCode} for ${currentUrl}`),
              );
              return;
            }
            const tmpPath = `${destPath}.tmp-${process.pid}`;
            const out = fs.createWriteStream(tmpPath);
            res.pipe(out);
            out.on("finish", () => {
              out.close(() => {
                try {
                  if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
                  fs.renameSync(tmpPath, destPath);
                  resolve();
                } catch (err) {
                  reject(err);
                }
              });
            });
            out.on("error", (err) => {
              try {
                fs.unlinkSync(tmpPath);
              } catch {
                /* ignore */
              }
              reject(err);
            });
          },
        )
        .on("error", reject);
    };
    request(url, maxRedirects);
  });
}

function buildMultiSizeIcoFromPngBuffers(entries) {
  const count = entries.length;
  const headerSize = 6 + count * 16;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(count, 4);

  let offset = headerSize;
  const buffers = [header];

  entries.forEach(({ size, png }, index) => {
    const entryOffset = 6 + index * 16;
    header.writeUInt8(size >= 256 ? 0 : size, entryOffset);
    header.writeUInt8(size >= 256 ? 0 : size, entryOffset + 1);
    header.writeUInt8(0, entryOffset + 2); // color count
    header.writeUInt8(0, entryOffset + 3); // reserved
    header.writeUInt16LE(1, entryOffset + 4); // color planes
    header.writeUInt16LE(32, entryOffset + 6); // bits per pixel
    header.writeUInt32LE(png.length, entryOffset + 8);
    header.writeUInt32LE(offset, entryOffset + 12);
    offset += png.length;
    buffers.push(png);
  });

  return Buffer.concat(buffers);
}

function ensureIcons() {
  const iconIcoPath = path.join(buildDir, "icon.ico");
  const iconPngPath = path.join(buildDir, "icon.png");
  if (
    fs.existsSync(iconIcoPath) &&
    fs.statSync(iconIcoPath).size > 1024 &&
    fs.existsSync(iconPngPath) &&
    fs.statSync(iconPngPath).size > 1024
  ) {
    console.log("[prepare-assets] Icons already generated.");
    return;
  }

  const candidates = [
    path.join(
      workspaceRoot,
      "artifacts",
      "hutaotik",
      "android",
      "app",
      "src",
      "main",
      "res",
      "mipmap-xxxhdpi",
      "ic_launcher.png",
    ),
    path.join(
      workspaceRoot,
      "attached_assets",
      "b52ef5e5af44af36517e4b1568bff58a_1780063742037.jpg",
    ),
    path.join(workspaceRoot, "favicon.ico"),
  ];
  const sourceImage = candidates.find((p) => fs.existsSync(p));
  if (!sourceImage) {
    throw new Error("Could not find source HutaoTik logo image for icon generation.");
  }

  console.log("[prepare-assets] Generating multi-size Windows icon from:", sourceImage);
  const sizes = [256, 128, 64, 48, 32, 16];
  const tempPngDir = path.join(buildDir, ".ico-frames");
  fs.mkdirSync(tempPngDir, { recursive: true });

  const psScript = `
Add-Type -AssemblyName System.Drawing
$srcPath = '${sourceImage.replace(/'/g, "''")}'
$outDir = '${tempPngDir.replace(/'/g, "''")}'
$sizes = @(${sizes.join(",")})
$srcImg = [System.Drawing.Image]::FromFile($srcPath)
try {
  foreach ($sz in $sizes) {
    $bmp = New-Object System.Drawing.Bitmap($sz, $sz, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $radius = [Math]::Max(2, [int][Math]::Round($sz * 0.20))
    $diam = $radius * 2
    $gp = New-Object System.Drawing.Drawing2D.GraphicsPath
    $gp.AddArc(0, 0, $diam, $diam, 180, 90)
    $gp.AddArc($sz - $diam, 0, $diam, $diam, 270, 90)
    $gp.AddArc($sz - $diam, $sz - $diam, $diam, $diam, 0, 90)
    $gp.AddArc(0, $sz - $diam, $diam, $diam, 90, 90)
    $gp.CloseFigure()
    $g.SetClip($gp)

    $iw = [double]$srcImg.Width
    $ih = [double]$srcImg.Height
    $scale = [Math]::Max($sz / $iw, $sz / $ih)
    $dw = [int][Math]::Round($iw * $scale)
    $dh = [int][Math]::Round($ih * $scale)
    $dx = [int][Math]::Round(($sz - $dw) / 2.0)
    $dy = [int][Math]::Round(($sz - $dh) / 2.0)

    $g.DrawImage($srcImg, $dx, $dy, $dw, $dh)
    $outFile = Join-Path $outDir ("icon_" + $sz + ".png")
    $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)

    $gp.Dispose()
    $g.Dispose()
    $bmp.Dispose()
  }
} finally {
  $srcImg.Dispose()
}
`;

  execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psScript],
    { stdio: "inherit" },
  );

  const entries = sizes.map((size) => ({
    size,
    png: fs.readFileSync(path.join(tempPngDir, `icon_${size}.png`)),
  }));

  fs.writeFileSync(iconPngPath, entries[0].png);
  fs.writeFileSync(iconIcoPath, buildMultiSizeIcoFromPngBuffers(entries));
  fs.rmSync(tempPngDir, { recursive: true, force: true });
  console.log("[prepare-assets] Wrote build/icon.png and build/icon.ico.");
}

function ensureElectronBinary() {
  const electronPkgJson = require.resolve("electron/package.json");
  const electronDir = path.dirname(electronPkgJson);
  const pathTxt = path.join(electronDir, "path.txt");
  const distExe = path.join(electronDir, "dist", "electron.exe");
  if (fs.existsSync(pathTxt) && fs.existsSync(distExe)) {
    return;
  }
  console.log("[prepare-assets] Running electron binary installer...");
  execFileSync(process.execPath, [path.join(electronDir, "install.js")], {
    cwd: electronDir,
    stdio: "inherit",
  });
}

function ensureFfmpegBinary() {
  const targetFfmpeg = path.join(binDir, "ffmpeg.exe");
  if (fs.existsSync(targetFfmpeg) && fs.statSync(targetFfmpeg).size > 5 * 1024 * 1024) {
    console.log("[prepare-assets] bin/ffmpeg.exe already present.");
    return;
  }

  const ffmpegPkgJson = require.resolve("ffmpeg-static/package.json");
  const ffmpegPkgDir = path.dirname(ffmpegPkgJson);
  let ffmpegSrc = require("ffmpeg-static");
  if (!ffmpegSrc || !fs.existsSync(ffmpegSrc)) {
    console.log("[prepare-assets] Downloading static ffmpeg binary via ffmpeg-static...");
    execFileSync(process.execPath, [path.join(ffmpegPkgDir, "install.js")], {
      cwd: ffmpegPkgDir,
      stdio: "inherit",
    });
    delete require.cache[require.resolve("ffmpeg-static")];
    ffmpegSrc = require("ffmpeg-static");
  }

  if (!ffmpegSrc || !fs.existsSync(ffmpegSrc)) {
    throw new Error("ffmpeg-static binary could not be located.");
  }

  fs.copyFileSync(ffmpegSrc, targetFfmpeg);
  console.log("[prepare-assets] Bundled ffmpeg.exe ->", targetFfmpeg);
}

async function ensureYtDlpBinary() {
  const targetYtDlp = path.join(binDir, "yt-dlp.exe");
  if (fs.existsSync(targetYtDlp) && fs.statSync(targetYtDlp).size > 5 * 1024 * 1024) {
    console.log("[prepare-assets] bin/yt-dlp.exe already present.");
    return;
  }

  const url = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe";
  console.log("[prepare-assets] Downloading standalone Windows yt-dlp.exe...");
  await downloadFile(url, targetYtDlp);
  const size = fs.statSync(targetYtDlp).size;
  if (size < 2 * 1024 * 1024) {
    fs.unlinkSync(targetYtDlp);
    throw new Error("Downloaded yt-dlp.exe appears incomplete (" + size + " bytes).");
  }
  console.log(`[prepare-assets] Bundled yt-dlp.exe (${(size / 1024 / 1024).toFixed(1)} MB) -> ${targetYtDlp}`);
}

ensureIcons();
ensureElectronBinary();
ensureFfmpegBinary();
await ensureYtDlpBinary();
console.log("[prepare-assets] All desktop assets and media binaries are ready.");
