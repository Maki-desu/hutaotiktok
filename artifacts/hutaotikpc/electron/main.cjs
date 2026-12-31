"use strict";

const {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  screen,
  shell,
  session,
} = require("electron");
const { execFile, spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { fileURLToPath, pathToFileURL } = require("node:url");

const {
  inferMimeType,
  convertVideoToGif,
  compressVideo,
  convertMedia,
  cropMedia,
  reverseVideo,
} = require("./bridge-ffmpeg.cjs");

const {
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
} = require("./bridge-extractors.cjs");

const APP_VERSION_CODE = 66;
const APP_VERSION_NAME = "1.3.7";
const DEFAULT_API_BASE_URL = "https://hutaotiktok-api-2abr.onrender.com";

if (process.platform === "win32") {
  app.setAppUserModelId("com.hutaotik.pc");
}

// ---------------------------------------------------------------------------
// Single Instance Lock & Deep Link / CLI URL capture
// ---------------------------------------------------------------------------

let mainWindow = null;
let taoMotionWindow = null;
let floatingWindow = null;
let floatingSheetWindow = null;
let lastFloatingSource = "none";
let pendingSharedText = "";
let pendingNotificationRoute = "";
let pendingBackgroundFetchRaw = "";
let pendingBackgroundFetchId = null;

function captureUrlFromArgv(argv) {
  if (!Array.isArray(argv)) return;
  for (const arg of argv.slice(1)) {
    if (typeof arg === "string" && /^https?:\/\/\S+/i.test(arg.trim())) {
      pendingSharedText = arg.trim();
      return;
    }
  }
}

captureUrlFromArgv(process.argv);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, commandLine) => {
    captureUrlFromArgv(commandLine);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

// ---------------------------------------------------------------------------
// Paths, Preferences & Temporary Storage
// ---------------------------------------------------------------------------

function getPkgRoot() {
  return path.resolve(__dirname, "..");
}

function getAppDistDir() {
  return path.join(getPkgRoot(), "app-dist");
}

function getBuildIconPath() {
  const icoPath = path.join(getPkgRoot(), "build", "icon.ico");
  if (fs.existsSync(icoPath)) return icoPath;
  const pngPath = path.join(getPkgRoot(), "build", "icon.png");
  return fs.existsSync(pngPath) ? pngPath : null;
}

function getBundledBinPath(exeName) {
  if (app.isPackaged) {
    const packed = path.join(process.resourcesPath, "bin", exeName);
    if (fs.existsSync(packed)) return packed;
  }
  const devBin = path.join(getPkgRoot(), "bin", exeName);
  if (fs.existsSync(devBin)) return devBin;
  return exeName;
}

let prefsCache = null;

function getPrefsFilePath() {
  return path.join(app.getPath("userData"), "hutaotikpc-prefs.json");
}

function loadPrefs() {
  if (prefsCache) return prefsCache;
  const defaults = {
    windowBounds: { width: 1320, height: 860 },
    customFolders: {},
    customSubfolders: {},
    activeCustomFolderName: "",
    activeCustomFolderPath: "",
    launcherCharacter: "default",
    floatingWindow: {
      enabled: false,
      autoDetectOnTap: true,
      autoHideToEdge: true,
      onlyInSupportedApps: true,
    },
    floatingWindowTheme: null,
    floatingWindowPos: null,
    notifications: {
      downloads: true,
      updates: true,
      announcements: true,
      apiBaseUrl: DEFAULT_API_BASE_URL,
    },
  };
  try {
    const file = getPrefsFilePath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      prefsCache = {
        ...defaults,
        ...parsed,
        customFolders: { ...(parsed.customFolders || {}) },
        customSubfolders: { ...(parsed.customSubfolders || {}) },
        floatingWindow: { ...defaults.floatingWindow, ...(parsed.floatingWindow || {}) },
        notifications: { ...defaults.notifications, ...(parsed.notifications || {}) },
      };
      return prefsCache;
    }
  } catch {
    /* use defaults */
  }
  prefsCache = defaults;
  return prefsCache;
}

function savePrefs() {
  if (!prefsCache) return;
  try {
    const file = getPrefsFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(prefsCache, null, 2), "utf8");
  } catch {
    /* ignore write errors */
  }
}

function getCacheRootDir() {
  const dir = path.join(app.getPath("userData"), "temp-cache");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getCacheSubDir(sub) {
  const dir = path.join(getCacheRootDir(), sub);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// ---------------------------------------------------------------------------
// In-Memory State Maps (mirroring MainActivity.java)
// ---------------------------------------------------------------------------

const pendingBlobFiles = new Map();
const compressedVideoFiles = new Map();
const convertedMediaFiles = new Map();
const nativeInfoCache = new Map();
const thumbnailCache = new Map();
const liveDownloadTasks = new Map();

const NATIVE_INFO_CACHE_TTL_MS = 5 * 60 * 1000;

function getCachedNativeInfo(key) {
  const entry = nativeInfoCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    nativeInfoCache.delete(key);
    return null;
  }
  return entry.data;
}

function putCachedNativeInfo(key, data) {
  if (!key || !data) return;
  if (nativeInfoCache.size >= 60) nativeInfoCache.clear();
  nativeInfoCache.set(key, {
    expiresAt: Date.now() + NATIVE_INFO_CACHE_TTL_MS,
    data,
  });
}

function recordPendingBackgroundFetch(requestId, platform, url, data) {
  if (!platform || !url || !data) return;
  pendingBackgroundFetchId = requestId || "";
  pendingBackgroundFetchRaw = JSON.stringify({
    requestId: pendingBackgroundFetchId,
    platform,
    url: String(url).trim(),
    data,
    completedAt: Date.now(),
  });
}

// ---------------------------------------------------------------------------
// Renderer Callback & Progress Helpers
// ---------------------------------------------------------------------------

function evalMainWorldCallback(fnName, args = []) {
  const serializedArgs = args.map((a) => JSON.stringify(a)).join(", ");
  const script = `try { if (typeof window[${JSON.stringify(fnName)}] === "function") { window[${JSON.stringify(fnName)}](${serializedArgs}); } } catch (e) { console.error(e); }`;
  for (const win of [mainWindow, taoMotionWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.executeJavaScript(script, true).catch(() => {});
    }
  }
}

function updateTaskbarProgress(percent) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (percent === null || percent < 0 || percent >= 100) {
    mainWindow.setProgressBar(-1);
  } else {
    mainWindow.setProgressBar(Math.max(0.02, Math.min(0.99, percent / 100)));
  }
}

function emitDownloadProgress(requestId, progressObj) {
  if (!requestId) return;
  const pct = Math.max(0, Math.min(100, Math.round(Number(progressObj.percent) || 0)));
  updateTaskbarProgress(pct >= 100 ? -1 : pct);
  const payload = {
    percent: pct,
    ...(progressObj.loadedBytes > 0 ? { loadedBytes: progressObj.loadedBytes } : {}),
    ...(progressObj.totalBytes > 0 ? { totalBytes: progressObj.totalBytes } : {}),
    ...(progressObj.etaSeconds > 0 ? { etaSeconds: progressObj.etaSeconds } : {}),
    ...(progressObj.status ? { status: progressObj.status } : {}),
  };
  evalMainWorldCallback("onNativeDownloadProgress", [requestId, JSON.stringify(payload)]);
}

function showDesktopNotification(title, body, onClickRoute = null) {
  try {
    if (!Notification.isSupported()) return false;
    const iconPath = getBuildIconPath();
    const notif = new Notification({
      title: String(title || "Taotik"),
      body: String(body || ""),
      ...(iconPath ? { icon: iconPath } : {}),
    });
    notif.on("click", () => {
      if (onClickRoute) {
        pendingNotificationRoute = onClickRoute;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        if (onClickRoute) {
          const clean = onClickRoute.startsWith("/") ? onClickRoute : `/${onClickRoute}`;
          mainWindow.webContents
            .executeJavaScript(`window.location.hash = ${JSON.stringify("#" + clean)};`, true)
            .catch(() => {});
        }
      }
    });
    notif.show();
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// File & Folder Saving
// ---------------------------------------------------------------------------

function sanitizeSegment(raw, fallback) {
  const cleaned = String(raw || "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\.\.+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .trim();
  return cleaned || fallback;
}

function sanitizeFilename(raw, fallback = "download.bin") {
  const cleaned = String(raw || "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .trim();
  return cleaned || fallback;
}

function ensureFilenameExtension(rawName, ext) {
  const cleanExt = String(ext || "bin")
    .replace(/^\./, "")
    .toLowerCase();
  const base = sanitizeFilename(rawName, `hutaotik_${Date.now()}.${cleanExt}`);
  if (base.toLowerCase().endsWith(`.${cleanExt}`)) return base;
  const dot = base.lastIndexOf(".");
  return `${dot > 0 ? base.slice(0, dot) : base}.${cleanExt}`;
}

function resolveTargetFolder(folderName) {
  const prefs = loadPrefs();
  const rawParts = String(folderName || "Taotik Downloads")
    .split(/[\\/]+/)
    .map((s) => sanitizeSegment(s, ""))
    .filter(Boolean);

  if (rawParts.length === 0) {
    rawParts.push("Taotik Downloads");
  }

  const firstSeg = rawParts[0];
  const lastSeg = rawParts[rawParts.length - 1];
  let baseDir = null;

  // Existing subfolder picked via openExistingSubfolderPicker (even on another drive)
  if (
    rawParts.length >= 2 &&
    prefs.customSubfolders &&
    prefs.customSubfolders[lastSeg] &&
    fs.existsSync(prefs.customSubfolders[lastSeg])
  ) {
    baseDir = prefs.customSubfolders[lastSeg];
  } else if (prefs.customFolders[firstSeg] && fs.existsSync(prefs.customFolders[firstSeg])) {
    baseDir = path.join(prefs.customFolders[firstSeg], ...rawParts.slice(1));
  } else if (
    prefs.activeCustomFolderName === firstSeg &&
    prefs.activeCustomFolderPath &&
    fs.existsSync(prefs.activeCustomFolderPath)
  ) {
    baseDir = path.join(prefs.activeCustomFolderPath, ...rawParts.slice(1));
  } else {
    baseDir = path.join(app.getPath("downloads"), ...rawParts);
  }

  fs.mkdirSync(baseDir, { recursive: true });
  return baseDir;
}

function saveFileToUserFolder(sourceFilePath, requestedFilename, folderName) {
  const targetDir = resolveTargetFolder(folderName);
  const safeName = sanitizeFilename(requestedFilename, path.basename(sourceFilePath));
  const ext = path.extname(safeName);
  const stem = ext ? safeName.slice(0, -ext.length) : safeName;

  let finalName = safeName;
  let destPath = path.join(targetDir, finalName);
  let counter = 2;
  while (fs.existsSync(destPath)) {
    finalName = `${stem} (${counter})${ext}`;
    destPath = path.join(targetDir, finalName);
    counter += 1;
  }

  fs.copyFileSync(sourceFilePath, destPath);
  return { finalFilename: finalName, destPath, targetDir };
}

// ---------------------------------------------------------------------------
// PC Media Gallery Scanner (HutaoMediaPicker native support)
// ---------------------------------------------------------------------------

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"]);
const VIDEO_EXTS = new Set(["mp4", "mov", "webm", "mkv", "avi", "m4v", "3gp"]);
const AUDIO_EXTS = new Set(["mp3", "m4a", "wav", "ogg", "opus", "flac", "aac"]);

function classifyMediaExt(filename) {
  const ext = path.extname(filename).replace(/^\./, "").toLowerCase();
  if (IMAGE_EXTS.has(ext)) return "image";
  if (VIDEO_EXTS.has(ext)) return "video";
  if (AUDIO_EXTS.has(ext)) return "audio";
  return null;
}

function collectMediaFromDirectory(dirPath, albumLabel, maxPerDir, collected, seenPaths) {
  if (!dirPath || !fs.existsSync(dirPath)) return;
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return;
  }

  let count = 0;
  for (const entry of entries) {
    if (count >= maxPerDir) break;
    const full = path.join(dirPath, entry.name);
    if (entry.isFile()) {
      const kind = classifyMediaExt(entry.name);
      if (!kind) continue;
      const normKey = full.toLowerCase();
      if (seenPaths.has(normKey)) continue;
      try {
        const st = fs.statSync(full);
        if (st.size <= 0) continue;
        seenPaths.add(normKey);
        collected.push({
          uri: pathToFileURL(full).href,
          filePath: full,
          name: entry.name,
          mimeType: inferMimeType(entry.name),
          kind,
          size: st.size,
          modifiedAt: Math.round(st.mtimeMs),
          album: albumLabel,
        });
        count += 1;
      } catch {
        /* skip unreadable file */
      }
    }
  }
}

function scanPcMediaLibrary(kindFilter, albumFilter, limit, offset) {
  const prefs = loadPrefs();
  const downloadsRoot = app.getPath("downloads");
  const roots = [
    { dir: path.join(downloadsRoot, "Taotik Downloads"), album: "Taotik Downloads" },
    { dir: path.join(downloadsRoot, "HutaoTik Downloads"), album: "HutaoTik Downloads" },
  ];

  if (prefs.activeCustomFolderPath && fs.existsSync(prefs.activeCustomFolderPath)) {
    roots.push({
      dir: prefs.activeCustomFolderPath,
      album: prefs.activeCustomFolderName || path.basename(prefs.activeCustomFolderPath),
    });
  }

  const standardDirs = [
    { key: "downloads", label: "Downloads" },
    { key: "videos", label: "Videos" },
    { key: "pictures", label: "Pictures" },
    { key: "music", label: "Music" },
  ];
  for (const s of standardDirs) {
    try {
      const p = app.getPath(s.key);
      if (p && fs.existsSync(p)) roots.push({ dir: p, album: s.label });
    } catch {
      /* ignore missing special folder */
    }
  }

  const allItems = [];
  const seenPaths = new Set();

  for (const root of roots) {
    collectMediaFromDirectory(root.dir, root.album, 120, allItems, seenPaths);
    // Also scan 1 level of subfolders inside Taotik Downloads (and legacy HutaoTik Downloads)
    if (
      (root.album === "Taotik Downloads" || root.album === "HutaoTik Downloads") &&
      fs.existsSync(root.dir)
    ) {
      try {
        for (const sub of fs.readdirSync(root.dir, { withFileTypes: true })) {
          if (sub.isDirectory()) {
            collectMediaFromDirectory(
              path.join(root.dir, sub.name),
              sub.name,
              60,
              allItems,
              seenPaths,
            );
          }
        }
      } catch {
        /* ignore */
      }
    }
  }

  allItems.sort((a, b) => b.modifiedAt - a.modifiedAt);

  const albumSet = new Set();
  for (const item of allItems) {
    if (kindFilter === "all" || !kindFilter || item.kind === kindFilter) {
      albumSet.add(item.album);
    }
  }

  const filtered = allItems.filter((item) => {
    if (kindFilter && kindFilter !== "all" && item.kind !== kindFilter) return false;
    if (albumFilter && albumFilter.trim() && item.album !== albumFilter.trim()) return false;
    return true;
  });

  const safeOffset = Math.max(0, Number(offset) || 0);
  const safeLimit = Math.max(1, Math.min(250, Number(limit) || 90));
  const page = filtered.slice(safeOffset, safeOffset + safeLimit).map(({ filePath: _fp, ...rest }) => rest);

  return {
    permissionGranted: true,
    albums: [...albumSet],
    items: page,
  };
}

function uriToLocalPath(uriString) {
  if (!uriString) return null;
  try {
    if (uriString.startsWith("file://")) {
      return fileURLToPath(uriString);
    }
    if (fs.existsSync(uriString)) {
      return uriString;
    }
  } catch {
    return null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Cache Inspection & Cleanup
// ---------------------------------------------------------------------------

function sumDirBytes(dirPath) {
  let bytes = 0;
  let files = 0;
  if (!dirPath || !fs.existsSync(dirPath)) return { bytes: 0, files: 0 };
  const walk = (d) => {
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(d, e.name);
      try {
        if (e.isDirectory()) walk(full);
        else if (e.isFile()) {
          bytes += fs.statSync(full).size;
          files += 1;
        }
      } catch {
        /* ignore */
      }
    }
  };
  walk(dirPath);
  return { bytes, files };
}

// ---------------------------------------------------------------------------
// IPC Handlers backing AndroidStorageBridge
// ---------------------------------------------------------------------------

function registerIpcHandlers() {
  ipcMain.on("hutaotik:getDeviceInfo", (event) => {
    event.returnValue = JSON.stringify({
      model: `Windows PC (${os.hostname()})`,
      androidVersion: `Windows ${os.release()}`,
    });
  });

  ipcMain.on("hutaotik:getInstalledAppInfo", (event) => {
    let lastUpdateTime = Date.now();
    try {
      lastUpdateTime = Math.round(fs.statSync(process.execPath).mtimeMs);
    } catch {
      /* ignore */
    }
    event.returnValue = JSON.stringify({
      versionCode: APP_VERSION_CODE,
      versionName: APP_VERSION_NAME,
      lastUpdateTime,
      apkSha256: "",
    });
  });

  ipcMain.on("hutaotik:cancelUpdateNotifications", () => {});

  ipcMain.on("hutaotik:openExternalUrl", (event, rawUrl) => {
    const trimmed = String(rawUrl || "").trim();
    if (!/^https?:\/\//i.test(trimmed)) {
      event.returnValue = false;
      return;
    }
    shell.openExternal(trimmed).catch(() => {});
    event.returnValue = true;
  });

  ipcMain.on("hutaotik:openDownloadsFolder", () => {
    const prefs = loadPrefs();
    const target = resolveTargetFolder(prefs.activeCustomFolderName || "Taotik Downloads");
    shell.openPath(target).catch(() => {});
  });

  ipcMain.on("hutaotik:openTaoMotionWindow", () => {
    openTaoMotionWindow();
  });

  ipcMain.on("hutaotik:installAppUpdate", (event, rawUrl, expectedSha256) => {
    const trimmed = String(rawUrl || "").trim();
    if (!/^https:\/\//i.test(trimmed)) {
      evalMainWorldCallback("onAppUpdateProgress", [
        JSON.stringify({ status: "failed", percent: 0, message: "Invalid update download URL." }),
      ]);
      event.returnValue = "failed";
      return;
    }

    // If the release URL is an Android .apk or cloud share link, open cleanly in default browser on Windows PC
    let pathname = "";
    try {
      pathname = new URL(trimmed).pathname.toLowerCase();
    } catch {
      /* ignore */
    }
    if (!pathname.endsWith(".exe") && !pathname.endsWith(".msi") && !pathname.endsWith(".zip")) {
      shell.openExternal(trimmed).catch(() => {});
      evalMainWorldCallback("onAppUpdateProgress", [
        JSON.stringify({
          status: "completed",
          percent: 100,
          message: "Opened release download in your browser.",
        }),
      ]);
      event.returnValue = "opened_browser";
      return;
    }

    const updateDir = path.join(getCacheSubDir("updates"));
    const ext = path.extname(pathname) || ".exe";
    const destFile = path.join(updateDir, `HutaoTikPC-Update-${Date.now()}${ext}`);

    (async () => {
      try {
        evalMainWorldCallback("onAppUpdateProgress", [
          JSON.stringify({ status: "downloading", percent: 2, message: "Connecting to update server…" }),
        ]);
        await downloadDirectUrlToFile(trimmed, destFile, {
          onProgress: (p) => {
            evalMainWorldCallback("onAppUpdateProgress", [
              JSON.stringify({
                status: "downloading",
                percent: p.percent,
                loadedBytes: p.loadedBytes,
                totalBytes: p.totalBytes,
                message: "Downloading Taotik PC update…",
              }),
            ]);
          },
        });

        if (expectedSha256 && /^[0-9a-f]{64}$/i.test(expectedSha256)) {
          evalMainWorldCallback("onAppUpdateProgress", [
            JSON.stringify({ status: "verifying", percent: 96, message: "Verifying checksum…" }),
          ]);
          const hash = crypto.createHash("sha256").update(fs.readFileSync(destFile)).digest("hex");
          if (hash.toLowerCase() !== expectedSha256.toLowerCase()) {
            fs.unlinkSync(destFile);
            throw new Error("Downloaded update failed SHA-256 verification.");
          }
        }

        evalMainWorldCallback("onAppUpdateProgress", [
          JSON.stringify({ status: "completed", percent: 100, message: "Update downloaded — launching…" }),
        ]);
        shell.showItemInFolder(destFile);
      } catch (err) {
        evalMainWorldCallback("onAppUpdateProgress", [
          JSON.stringify({
            status: "failed",
            percent: 0,
            message: err instanceof Error ? err.message : "Update download failed.",
          }),
        ]);
      }
    })();

    event.returnValue = "started";
  });

  ipcMain.on("hutaotik:getPendingBackgroundFetch", (event) => {
    const raw = pendingBackgroundFetchRaw;
    pendingBackgroundFetchRaw = "";
    pendingBackgroundFetchId = null;
    if (!raw) {
      event.returnValue = "";
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      if (parsed.completedAt && Date.now() - parsed.completedAt > 15 * 60 * 1000) {
        event.returnValue = "";
        return;
      }
      event.returnValue = raw;
    } catch {
      event.returnValue = "";
    }
  });

  ipcMain.on("hutaotik:clearPendingBackgroundFetch", (_event, requestId) => {
    if (requestId && requestId === pendingBackgroundFetchId) {
      pendingBackgroundFetchRaw = "";
      pendingBackgroundFetchId = null;
    }
  });

  // --- TikTok ---
  ipcMain.on("hutaotik:getTikTokInfo", async (_event, url, requestId) => {
    const safeUrl = String(url || "").trim();
    const cacheKey = `tt:${safeUrl}`;
    const cached = getCachedNativeInfo(cacheKey);
    if (cached) {
      evalMainWorldCallback("onNativeTikTokResult", [requestId, JSON.stringify(cached)]);
      return;
    }
    try {
      emitDownloadProgress(requestId, { percent: 15, status: "Connecting to TikTok…" });
      const apiBase = loadPrefs().notifications.apiBaseUrl || DEFAULT_API_BASE_URL;
      const ytDlpPath = getBundledBinPath("yt-dlp.exe");
      const info = await fetchTikTokInfo(safeUrl, apiBase, ytDlpPath, (p) =>
        emitDownloadProgress(requestId, p),
      );
      putCachedNativeInfo(cacheKey, info);
      recordPendingBackgroundFetch(requestId, "tiktok", safeUrl, info);
      emitDownloadProgress(requestId, { percent: 100, status: "Ready to download" });
      evalMainWorldCallback("onNativeTikTokResult", [requestId, JSON.stringify(info)]);
    } catch (err) {
      updateTaskbarProgress(-1);
      evalMainWorldCallback("onNativeTikTokResult", [
        requestId,
        JSON.stringify({ error: err instanceof Error ? err.message : "Could not fetch TikTok video." }),
      ]);
    }
  });

  // --- X / Twitter ---
  ipcMain.on("hutaotik:getTwitterInfo", async (_event, url, requestId) => {
    const safeUrl = String(url || "").trim();
    const cacheKey = `tw:${safeUrl}`;
    const cached = getCachedNativeInfo(cacheKey);
    if (cached) {
      evalMainWorldCallback("onNativeTwitterResult", [requestId, JSON.stringify(cached)]);
      return;
    }
    try {
      emitDownloadProgress(requestId, { percent: 15, status: "Connecting to X…" });
      const apiBase = loadPrefs().notifications.apiBaseUrl || DEFAULT_API_BASE_URL;
      const ytDlpPath = getBundledBinPath("yt-dlp.exe");
      const info = await fetchTwitterInfo(safeUrl, apiBase, ytDlpPath, (p) =>
        emitDownloadProgress(requestId, p),
      );
      putCachedNativeInfo(cacheKey, info);
      recordPendingBackgroundFetch(requestId, "twitter", safeUrl, info);
      emitDownloadProgress(requestId, { percent: 100, status: "Ready to download" });
      evalMainWorldCallback("onNativeTwitterResult", [requestId, JSON.stringify(info)]);
    } catch (err) {
      updateTaskbarProgress(-1);
      evalMainWorldCallback("onNativeTwitterResult", [
        requestId,
        JSON.stringify({ error: err instanceof Error ? err.message : "Could not fetch X post." }),
      ]);
    }
  });

  // --- Facebook ---
  ipcMain.on("hutaotik:getFacebookInfo", async (_event, url, requestId) => {
    const safeUrl = String(url || "").trim();
    const cacheKey = `fb:${safeUrl}`;
    const cached = getCachedNativeInfo(cacheKey);
    if (cached) {
      evalMainWorldCallback("onNativeFacebookResult", [requestId, JSON.stringify(cached)]);
      return;
    }
    try {
      const ytDlpPath = getBundledBinPath("yt-dlp.exe");
      const info = await fetchFacebookInfo(safeUrl, ytDlpPath, (p) =>
        emitDownloadProgress(requestId, p),
      );
      putCachedNativeInfo(cacheKey, info);
      recordPendingBackgroundFetch(requestId, "facebook", safeUrl, info);
      emitDownloadProgress(requestId, { percent: 100, status: "Ready to download" });
      evalMainWorldCallback("onNativeFacebookResult", [requestId, JSON.stringify(info)]);
    } catch (err) {
      updateTaskbarProgress(-1);
      evalMainWorldCallback("onNativeFacebookResult", [
        requestId,
        JSON.stringify({ error: err instanceof Error ? err.message : "Could not fetch Facebook video." }),
      ]);
    }
  });

  ipcMain.on("hutaotik:downloadFacebook", async (_event, url, quality, filename, folderName, requestId) => {
    const tempDir = path.join(getCacheSubDir("temp-downloads"), `fb-${crypto.randomUUID()}`);
    fs.mkdirSync(tempDir, { recursive: true });
    try {
      emitDownloadProgress(requestId, { percent: 2, status: "Starting Facebook download…" });
      const ytDlpPath = getBundledBinPath("yt-dlp.exe");
      const ffmpegPath = getBundledBinPath("ffmpeg.exe");
      const res = await downloadFacebookMedia(url, quality, tempDir, ytDlpPath, ffmpegPath, (p) =>
        emitDownloadProgress(requestId, p),
      );
      emitDownloadProgress(requestId, { percent: 95, status: "Saving to PC folder…" });
      const safeName = ensureFilenameExtension(filename || "facebook_video", res.extension);
      const saved = saveFileToUserFolder(res.file, safeName, folderName);
      const size = fs.statSync(saved.destPath).size;
      emitDownloadProgress(requestId, {
        percent: 100,
        loadedBytes: size,
        totalBytes: size,
        status: "Saved to PC folder",
      });
      evalMainWorldCallback("onNativeFacebookResult", [requestId, JSON.stringify({ filename: saved.finalFilename })]);
    } catch (err) {
      updateTaskbarProgress(-1);
      evalMainWorldCallback("onNativeFacebookResult", [
        requestId,
        JSON.stringify({ error: err instanceof Error ? err.message : "Facebook download failed." }),
      ]);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  // --- YouTube ---
  ipcMain.on("hutaotik:getYouTubeInfo", async (_event, url, requestId) => {
    const safeUrl = String(url || "").trim();
    const cacheKey = `yt:${safeUrl}`;
    const cached = getCachedNativeInfo(cacheKey);
    if (cached) {
      evalMainWorldCallback("onNativeYouTubeResult", [requestId, JSON.stringify(cached)]);
      return;
    }
    try {
      const ytDlpPath = getBundledBinPath("yt-dlp.exe");
      const info = await fetchYouTubeInfo(safeUrl, ytDlpPath, (p) =>
        emitDownloadProgress(requestId, p),
      );
      putCachedNativeInfo(cacheKey, info);
      recordPendingBackgroundFetch(requestId, "youtube", safeUrl, info);
      emitDownloadProgress(requestId, { percent: 100, status: "Ready to download" });
      evalMainWorldCallback("onNativeYouTubeResult", [requestId, JSON.stringify(info)]);
    } catch (err) {
      updateTaskbarProgress(-1);
      evalMainWorldCallback("onNativeYouTubeResult", [
        requestId,
        JSON.stringify({ error: err instanceof Error ? err.message : "Could not fetch YouTube video." }),
      ]);
    }
  });

  ipcMain.on("hutaotik:downloadYouTube", async (_event, url, formatStr, filename, folderName, requestId) => {
    const tempDir = path.join(getCacheSubDir("temp-downloads"), `yt-${crypto.randomUUID()}`);
    fs.mkdirSync(tempDir, { recursive: true });
    try {
      emitDownloadProgress(requestId, { percent: 2, status: "Starting YouTube download…" });
      const ytDlpPath = getBundledBinPath("yt-dlp.exe");
      const ffmpegPath = getBundledBinPath("ffmpeg.exe");
      const res = await downloadYouTubeMedia(url, formatStr, tempDir, ytDlpPath, ffmpegPath, (p) =>
        emitDownloadProgress(requestId, p),
      );
      emitDownloadProgress(requestId, { percent: 95, status: "Saving to PC folder…" });
      const defaultStem = formatStr === "audio" ? "youtube_audio" : "youtube_video";
      const safeName = ensureFilenameExtension(filename || defaultStem, res.extension);
      const saved = saveFileToUserFolder(res.file, safeName, folderName);
      const size = fs.statSync(saved.destPath).size;
      emitDownloadProgress(requestId, {
        percent: 100,
        loadedBytes: size,
        totalBytes: size,
        status: "Saved to PC folder",
      });
      evalMainWorldCallback("onNativeYouTubeResult", [requestId, JSON.stringify({ filename: saved.finalFilename })]);
    } catch (err) {
      updateTaskbarProgress(-1);
      evalMainWorldCallback("onNativeYouTubeResult", [
        requestId,
        JSON.stringify({ error: err instanceof Error ? err.message : "YouTube download failed." }),
      ]);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  // --- Social (Instagram & Pinterest) ---
  ipcMain.on("hutaotik:getSocialVideoInfo", async (_event, platform, url, requestId) => {
    const normPlatform = String(platform || "").toLowerCase() === "instagram" ? "instagram" : "pinterest";
    const safeUrl = String(url || "").trim();
    const cacheKey = `${normPlatform}:${safeUrl}`;
    const cached = getCachedNativeInfo(cacheKey);
    if (cached) {
      evalMainWorldCallback("onNativeSocialVideoResult", [requestId, JSON.stringify(cached)]);
      return;
    }
    try {
      const ytDlpPath = getBundledBinPath("yt-dlp.exe");
      const info = await fetchSocialInfo(normPlatform, safeUrl, ytDlpPath, (p) =>
        emitDownloadProgress(requestId, p),
      );
      putCachedNativeInfo(cacheKey, info);
      recordPendingBackgroundFetch(requestId, normPlatform, safeUrl, info);
      emitDownloadProgress(requestId, { percent: 100, status: "Ready to download" });
      evalMainWorldCallback("onNativeSocialVideoResult", [requestId, JSON.stringify(info)]);
    } catch (err) {
      updateTaskbarProgress(-1);
      evalMainWorldCallback("onNativeSocialVideoResult", [
        requestId,
        JSON.stringify({ error: err instanceof Error ? err.message : `Could not fetch ${normPlatform} media.` }),
      ]);
    }
  });

  ipcMain.on(
    "hutaotik:downloadSocialVideo",
    async (_event, platform, url, directUrl, mediaType, filename, folderName, requestId) => {
      const tempDir = path.join(getCacheSubDir("temp-downloads"), `soc-${crypto.randomUUID()}`);
      fs.mkdirSync(tempDir, { recursive: true });
      try {
        const normPlatform = String(platform || "").toLowerCase() === "instagram" ? "instagram" : "pinterest";
        emitDownloadProgress(requestId, {
          percent: 2,
          status: `Starting ${normPlatform === "instagram" ? "Instagram" : "Pinterest"} download…`,
        });
        const ytDlpPath = getBundledBinPath("yt-dlp.exe");
        const ffmpegPath = getBundledBinPath("ffmpeg.exe");
        const res = await downloadSocialMedia(
          normPlatform,
          url,
          directUrl,
          mediaType,
          tempDir,
          ytDlpPath,
          ffmpegPath,
          (p) => emitDownloadProgress(requestId, p),
        );
        emitDownloadProgress(requestId, { percent: 95, status: "Saving to PC folder…" });
        const safeName = ensureFilenameExtension(filename || `${normPlatform}_media`, res.extension);
        const saved = saveFileToUserFolder(res.file, safeName, folderName);
        const size = fs.statSync(saved.destPath).size;
        emitDownloadProgress(requestId, {
          percent: 100,
          loadedBytes: size,
          totalBytes: size,
          status: "Saved to PC folder",
        });
        evalMainWorldCallback("onNativeSocialVideoResult", [
          requestId,
          JSON.stringify({ filename: saved.finalFilename, mediaType: res.mediaType }),
        ]);
      } catch (err) {
        updateTaskbarProgress(-1);
        evalMainWorldCallback("onNativeSocialVideoResult", [
          requestId,
          JSON.stringify({ error: err instanceof Error ? err.message : "Social media download failed." }),
        ]);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    },
  );

  // --- Chunked Temp Blob Streaming ---
  ipcMain.on("hutaotik:beginTempSave", (event, extension) => {
    try {
      const safeExt = String(extension || "bin").replace(/[^a-zA-Z0-9]/g, "") || "bin";
      const saveId = crypto.randomUUID();
      const tempFile = path.join(getCacheSubDir("blob-saves"), `${saveId}.${safeExt}`);
      fs.writeFileSync(tempFile, Buffer.alloc(0));
      pendingBlobFiles.set(saveId, tempFile);
      event.returnValue = saveId;
    } catch {
      event.returnValue = "";
    }
  });

  ipcMain.on("hutaotik:appendTempSaveChunk", (event, saveId, base64Chunk) => {
    const tempFile = pendingBlobFiles.get(saveId);
    if (!tempFile || typeof base64Chunk !== "string") {
      event.returnValue = false;
      return;
    }
    try {
      const buf = Buffer.from(base64Chunk, "base64");
      fs.appendFileSync(tempFile, buf);
      event.returnValue = true;
    } catch {
      pendingBlobFiles.delete(saveId);
      try {
        fs.unlinkSync(tempFile);
      } catch {
        /* ignore */
      }
      event.returnValue = false;
    }
  });

  ipcMain.on("hutaotik:abortTempSave", (_event, saveId) => {
    const tempFile = pendingBlobFiles.get(saveId);
    pendingBlobFiles.delete(saveId);
    if (tempFile) {
      try {
        fs.unlinkSync(tempFile);
      } catch {
        /* ignore */
      }
    }
  });

  ipcMain.on("hutaotik:finishTempSave", (_event, saveId, filename, folderName, _mimeType, requestId) => {
    const tempFile = pendingBlobFiles.get(saveId);
    pendingBlobFiles.delete(saveId);
    setImmediate(() => {
      try {
        if (!tempFile || !fs.existsSync(tempFile) || fs.statSync(tempFile).size <= 0) {
          throw new Error("Temporary download file was empty or missing.");
        }
        const saved = saveFileToUserFolder(tempFile, filename || "download.bin", folderName);
        evalMainWorldCallback("onNativeStorageSaveResult", [
          requestId,
          JSON.stringify({ filename: saved.finalFilename }),
        ]);
      } catch (err) {
        evalMainWorldCallback("onNativeStorageSaveResult", [
          requestId,
          JSON.stringify({ error: err instanceof Error ? err.message : "Failed to save file." }),
        ]);
      } finally {
        if (tempFile) {
          try {
            fs.unlinkSync(tempFile);
          } catch {
            /* ignore */
          }
        }
      }
    });
  });

  // --- Background Direct URL Download ---
  ipcMain.on(
    "hutaotik:downloadUrlInBackground",
    async (_event, url, filename, folderName, title, _mimeType, requestId) => {
      const tempFile = path.join(
        getCacheSubDir("temp-downloads"),
        `direct-${crypto.randomUUID()}.part`,
      );
      try {
        emitDownloadProgress(requestId, { percent: 2, status: "Connecting…" });
        await downloadDirectUrlToFile(url, tempFile, {
          onProgress: (p) => emitDownloadProgress(requestId, p),
        });
        emitDownloadProgress(requestId, { percent: 96, status: "Saving to PC folder…" });
        const saved = saveFileToUserFolder(tempFile, filename || "download.mp4", folderName);
        const size = fs.statSync(saved.destPath).size;
        emitDownloadProgress(requestId, {
          percent: 100,
          loadedBytes: size,
          totalBytes: size,
          status: "Saved to PC folder",
        });
        if (
          loadPrefs().notifications.downloads &&
          mainWindow &&
          !mainWindow.isFocused()
        ) {
          showDesktopNotification(
            "Download Complete",
            `${title || saved.finalFilename} saved to ${folderName || "Taotik Downloads"}`,
          );
        }
        evalMainWorldCallback("onNativeDirectDownloadResult", [
          requestId,
          JSON.stringify({ filename: saved.finalFilename }),
        ]);
      } catch (err) {
        updateTaskbarProgress(-1);
        evalMainWorldCallback("onNativeDirectDownloadResult", [
          requestId,
          JSON.stringify({ error: err instanceof Error ? err.message : "Direct download failed." }),
        ]);
      } finally {
        try {
          if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
        } catch {
          /* ignore */
        }
      }
    },
  );

  // --- FFmpeg TaoTools: GIF, Compress, Convert, Crop, Reverse ---
  ipcMain.on(
    "hutaotik:convertTempVideoToGif",
    async (_event, saveId, filename, folderName, maxSeconds, requestId) => {
      const inputFile = pendingBlobFiles.get(saveId);
      pendingBlobFiles.delete(saveId);
      const workDir = path.join(getCacheSubDir("gif-exports"), crypto.randomUUID());
      fs.mkdirSync(workDir, { recursive: true });
      try {
        if (!inputFile || !fs.existsSync(inputFile) || fs.statSync(inputFile).size <= 0) {
          throw new Error("Source video for GIF conversion was missing.");
        }
        const ffmpegPath = getBundledBinPath("ffmpeg.exe");
        const outGif = path.join(workDir, "output.gif");
        await convertVideoToGif(ffmpegPath, inputFile, outGif, maxSeconds, (pct, status) =>
          emitDownloadProgress(requestId, { percent: pct, status }),
        );
        const finalName = ensureFilenameExtension(filename || "animated", "gif");
        const saved = saveFileToUserFolder(outGif, finalName, folderName);
        emitDownloadProgress(requestId, { percent: 100, status: "GIF saved to PC folder" });
        evalMainWorldCallback("onNativeMediaResult", [
          requestId,
          JSON.stringify({ filename: saved.finalFilename }),
        ]);
      } catch (err) {
        updateTaskbarProgress(-1);
        evalMainWorldCallback("onNativeMediaResult", [
          requestId,
          JSON.stringify({ error: err instanceof Error ? err.message : "GIF conversion failed." }),
        ]);
      } finally {
        if (inputFile) {
          try {
            fs.unlinkSync(inputFile);
          } catch {
            /* ignore */
          }
        }
        fs.rmSync(workDir, { recursive: true, force: true });
      }
    },
  );

  ipcMain.on("hutaotik:compressTempVideo", async (_event, saveId, crf, maxHeight, requestId) => {
    const inputFile = pendingBlobFiles.get(saveId);
    pendingBlobFiles.delete(saveId);
    let outputFile = null;
    try {
      if (!inputFile || !fs.existsSync(inputFile) || fs.statSync(inputFile).size <= 0) {
        throw new Error("Source video file was missing.");
      }
      const ffmpegPath = getBundledBinPath("ffmpeg.exe");
      const compressedId = crypto.randomUUID();
      outputFile = path.join(getCacheSubDir("compressed-videos"), `Taocompress_${compressedId}.mp4`);

      await compressVideo(ffmpegPath, inputFile, outputFile, crf, maxHeight, (pct, status) =>
        emitDownloadProgress(requestId, { percent: pct, status }),
      );

      const size = fs.statSync(outputFile).size;
      compressedVideoFiles.set(compressedId, outputFile);
      emitDownloadProgress(requestId, { percent: 100, status: "Compression complete" });
      evalMainWorldCallback("onNativeMediaResult", [
        requestId,
        JSON.stringify({
          compressedId,
          size,
          filePath: pathToFileURL(outputFile).href,
          mimeType: "video/mp4",
        }),
      ]);
    } catch (err) {
      updateTaskbarProgress(-1);
      if (outputFile) {
        try {
          fs.unlinkSync(outputFile);
        } catch {
          /* ignore */
        }
      }
      evalMainWorldCallback("onNativeMediaResult", [
        requestId,
        JSON.stringify({ error: err instanceof Error ? err.message : "Video compression failed." }),
      ]);
    } finally {
      if (inputFile) {
        try {
          fs.unlinkSync(inputFile);
        } catch {
          /* ignore */
        }
      }
    }
  });

  ipcMain.on("hutaotik:saveCompressedVideo", (_event, compressedId, filename, folderName, requestId) => {
    setImmediate(() => {
      try {
        const file = compressedVideoFiles.get(compressedId);
        if (!file || !fs.existsSync(file) || fs.statSync(file).size <= 0) {
          throw new Error("Compressed video is no longer available. Please compress again.");
        }
        const finalName = ensureFilenameExtension(filename || "compressed_video", "mp4");
        const saved = saveFileToUserFolder(file, finalName, folderName);
        evalMainWorldCallback("onNativeMediaResult", [
          requestId,
          JSON.stringify({ filename: saved.finalFilename }),
        ]);
      } catch (err) {
        evalMainWorldCallback("onNativeMediaResult", [
          requestId,
          JSON.stringify({ error: err instanceof Error ? err.message : "Could not save compressed video." }),
        ]);
      }
    });
  });

  ipcMain.on("hutaotik:shareCompressedVideo", (event, compressedId) => {
    const file = compressedVideoFiles.get(compressedId);
    if (!file || !fs.existsSync(file)) {
      event.returnValue = false;
      return;
    }
    shell.showItemInFolder(file);
    event.returnValue = true;
  });

  ipcMain.on("hutaotik:discardCompressedVideo", (_event, compressedId) => {
    const file = compressedVideoFiles.get(compressedId);
    compressedVideoFiles.delete(compressedId);
    if (file) {
      try {
        fs.unlinkSync(file);
      } catch {
        /* ignore */
      }
    }
  });

  ipcMain.on(
    "hutaotik:convertTempMedia",
    async (
      _event,
      saveId,
      sourceKind,
      targetFormat,
      mp3BitrateKbps,
      imageQuality,
      webpLossless,
      requestId,
    ) => {
      const inputFile = pendingBlobFiles.get(saveId);
      pendingBlobFiles.delete(saveId);
      const convertedId = crypto.randomUUID();
      const workOutDir = path.join(getCacheSubDir("converted-media"), `out_${convertedId}`);
      fs.mkdirSync(workOutDir, { recursive: true });
      try {
        if (!inputFile || !fs.existsSync(inputFile) || fs.statSync(inputFile).size <= 0) {
          throw new Error("Source media file was missing.");
        }
        const ffmpegPath = getBundledBinPath("ffmpeg.exe");
        const converted = await convertMedia(
          ffmpegPath,
          inputFile,
          workOutDir,
          { sourceKind, targetFormat, mp3BitrateKbps, imageQuality, webpLossless },
          (pct, status) => emitDownloadProgress(requestId, { percent: pct, status }),
        );

        const stableFile = path.join(
          getCacheSubDir("converted-media"),
          `Taoconvert_${convertedId}.${converted.extension}`,
        );
        fs.renameSync(converted.file, stableFile);
        const size = fs.statSync(stableFile).size;
        convertedMediaFiles.set(convertedId, {
          file: stableFile,
          mimeType: converted.mimeType,
          extension: converted.extension,
        });

        emitDownloadProgress(requestId, { percent: 100, status: "Conversion complete" });
        evalMainWorldCallback("onNativeMediaResult", [
          requestId,
          JSON.stringify({
            convertedId,
            size,
            filePath: pathToFileURL(stableFile).href,
            mimeType: converted.mimeType,
            extension: converted.extension,
          }),
        ]);
      } catch (err) {
        updateTaskbarProgress(-1);
        evalMainWorldCallback("onNativeMediaResult", [
          requestId,
          JSON.stringify({ error: err instanceof Error ? err.message : "Media conversion failed." }),
        ]);
      } finally {
        if (inputFile) {
          try {
            fs.unlinkSync(inputFile);
          } catch {
            /* ignore */
          }
        }
        fs.rmSync(workOutDir, { recursive: true, force: true });
      }
    },
  );

  ipcMain.on(
    "hutaotik:cropTempMedia",
    async (_event, saveId, sourceKind, cropX, cropY, cropW, cropH, durationSeconds, requestId) => {
      const inputFile = pendingBlobFiles.get(saveId);
      pendingBlobFiles.delete(saveId);
      const convertedId = crypto.randomUUID();
      const workOutDir = path.join(getCacheSubDir("converted-media"), `crop_${convertedId}`);
      fs.mkdirSync(workOutDir, { recursive: true });
      try {
        if (!inputFile || !fs.existsSync(inputFile) || fs.statSync(inputFile).size <= 0) {
          throw new Error("Source media file for cropping was missing.");
        }
        const ffmpegPath = getBundledBinPath("ffmpeg.exe");
        const cropped = await cropMedia(
          ffmpegPath,
          inputFile,
          workOutDir,
          { sourceKind, cropX, cropY, cropW, cropH, durationSeconds },
          (pct, status) => emitDownloadProgress(requestId, { percent: pct, status }),
        );

        const stableFile = path.join(
          getCacheSubDir("converted-media"),
          `Taocrop_${convertedId}.${cropped.extension}`,
        );
        fs.renameSync(cropped.file, stableFile);
        const size = fs.statSync(stableFile).size;
        convertedMediaFiles.set(convertedId, {
          file: stableFile,
          mimeType: cropped.mimeType,
          extension: cropped.extension,
        });

        emitDownloadProgress(requestId, { percent: 100, status: "Crop complete" });
        evalMainWorldCallback("onNativeMediaResult", [
          requestId,
          JSON.stringify({
            convertedId,
            size,
            filePath: pathToFileURL(stableFile).href,
            mimeType: cropped.mimeType,
            extension: cropped.extension,
          }),
        ]);
      } catch (err) {
        updateTaskbarProgress(-1);
        evalMainWorldCallback("onNativeMediaResult", [
          requestId,
          JSON.stringify({ error: err instanceof Error ? err.message : "Media crop failed." }),
        ]);
      } finally {
        if (inputFile) {
          try {
            fs.unlinkSync(inputFile);
          } catch {
            /* ignore */
          }
        }
        fs.rmSync(workOutDir, { recursive: true, force: true });
      }
    },
  );

  ipcMain.on(
    "hutaotik:reverseTempVideo",
    async (_event, saveId, audioMode, speedMultiplier, boomerang, durationSeconds, requestId) => {
      const inputFile = pendingBlobFiles.get(saveId);
      pendingBlobFiles.delete(saveId);
      const convertedId = crypto.randomUUID();
      const workOutDir = path.join(getCacheSubDir("converted-media"), `rev_${convertedId}`);
      fs.mkdirSync(workOutDir, { recursive: true });
      try {
        if (!inputFile || !fs.existsSync(inputFile) || fs.statSync(inputFile).size <= 0) {
          throw new Error("Source video file for reversing was missing.");
        }
        const ffmpegPath = getBundledBinPath("ffmpeg.exe");
        const reversed = await reverseVideo(
          ffmpegPath,
          inputFile,
          workOutDir,
          { audioMode, speedMultiplier, boomerang, durationSeconds },
          (pct, status) => emitDownloadProgress(requestId, { percent: pct, status }),
        );

        const stableFile = path.join(
          getCacheSubDir("converted-media"),
          `Taoreverse_${convertedId}.${reversed.extension}`,
        );
        fs.renameSync(reversed.file, stableFile);
        const size = fs.statSync(stableFile).size;
        convertedMediaFiles.set(convertedId, {
          file: stableFile,
          mimeType: reversed.mimeType,
          extension: reversed.extension,
        });

        emitDownloadProgress(requestId, { percent: 100, status: "Reverse complete" });
        evalMainWorldCallback("onNativeMediaResult", [
          requestId,
          JSON.stringify({
            convertedId,
            size,
            filePath: pathToFileURL(stableFile).href,
            mimeType: reversed.mimeType,
            extension: reversed.extension,
          }),
        ]);
      } catch (err) {
        updateTaskbarProgress(-1);
        evalMainWorldCallback("onNativeMediaResult", [
          requestId,
          JSON.stringify({ error: err instanceof Error ? err.message : "Video reverse failed." }),
        ]);
      } finally {
        if (inputFile) {
          try {
            fs.unlinkSync(inputFile);
          } catch {
            /* ignore */
          }
        }
        fs.rmSync(workOutDir, { recursive: true, force: true });
      }
    },
  );

  ipcMain.on("hutaotik:saveConvertedMedia", (_event, convertedId, filename, folderName, requestId) => {
    setImmediate(() => {
      try {
        const entry = convertedMediaFiles.get(convertedId);
        if (!entry || !entry.file || !fs.existsSync(entry.file) || fs.statSync(entry.file).size <= 0) {
          throw new Error("Converted media is no longer available. Please convert again.");
        }
        const finalName = ensureFilenameExtension(filename || "converted_media", entry.extension);
        const saved = saveFileToUserFolder(entry.file, finalName, folderName);
        evalMainWorldCallback("onNativeMediaResult", [
          requestId,
          JSON.stringify({ filename: saved.finalFilename }),
        ]);
      } catch (err) {
        evalMainWorldCallback("onNativeMediaResult", [
          requestId,
          JSON.stringify({ error: err instanceof Error ? err.message : "Could not save converted file." }),
        ]);
      }
    });
  });

  ipcMain.on("hutaotik:shareConvertedMedia", (event, convertedId) => {
    const entry = convertedMediaFiles.get(convertedId);
    if (!entry || !entry.file || !fs.existsSync(entry.file)) {
      event.returnValue = false;
      return;
    }
    shell.showItemInFolder(entry.file);
    event.returnValue = true;
  });

  ipcMain.on("hutaotik:discardConvertedMedia", (_event, convertedId) => {
    const entry = convertedMediaFiles.get(convertedId);
    convertedMediaFiles.delete(convertedId);
    if (entry?.file) {
      try {
        fs.unlinkSync(entry.file);
      } catch {
        /* ignore */
      }
    }
  });

  // --- Native Folder Picker ---
  ipcMain.on("hutaotik:openDeviceFolderPicker", async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const prefs = loadPrefs();
    const defaultPath =
      (prefs.activeCustomFolderPath && fs.existsSync(prefs.activeCustomFolderPath)
        ? prefs.activeCustomFolderPath
        : null) || app.getPath("downloads");

    try {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: "Choose Taotik Download Folder",
        defaultPath,
        properties: ["openDirectory", "createDirectory"],
      });
      if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
        evalMainWorldCallback("onAndroidFolderPicked", [""]);
        return;
      }
      const chosenPath = result.filePaths[0];
      const displayName = sanitizeSegment(path.basename(chosenPath), "Taotik Downloads");
      prefs.customFolders[displayName] = chosenPath;
      prefs.activeCustomFolderName = displayName;
      prefs.activeCustomFolderPath = chosenPath;
      savePrefs();
      evalMainWorldCallback("onAndroidFolderPicked", [displayName]);
    } catch {
      evalMainWorldCallback("onAndroidFolderPicked", [""]);
    }
  });

  ipcMain.on("hutaotik:openExistingSubfolderPicker", async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const prefs = loadPrefs();
    const defaultPath =
      (prefs.activeCustomFolderPath && fs.existsSync(prefs.activeCustomFolderPath)
        ? prefs.activeCustomFolderPath
        : null) || app.getPath("downloads");

    try {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: "Choose Existing Subfolder",
        defaultPath,
        properties: ["openDirectory"],
      });
      if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
        evalMainWorldCallback("onAndroidSubfolderPicked", [JSON.stringify({ name: "", uri: "" })]);
        return;
      }
      const chosenPath = result.filePaths[0];
      const displayName = sanitizeSegment(path.basename(chosenPath), "Subfolder");
      prefs.customSubfolders = { ...(prefs.customSubfolders || {}), [displayName]: chosenPath };
      savePrefs();
      evalMainWorldCallback("onAndroidSubfolderPicked", [
        JSON.stringify({ name: displayName, uri: chosenPath }),
      ]);
    } catch {
      evalMainWorldCallback("onAndroidSubfolderPicked", [JSON.stringify({ name: "", uri: "" })]);
    }
  });

  // --- Clipboard & Pending Shared URL ---
  ipcMain.on("hutaotik:getPendingSharedText", (event) => {
    const text = pendingSharedText;
    pendingSharedText = "";
    event.returnValue = text || "";
  });

  ipcMain.on("hutaotik:readClipboardText", (event) => {
    try {
      event.returnValue = clipboard.readText() || "";
    } catch {
      event.returnValue = "";
    }
  });

  // --- Cache Storage Manager ---
  ipcMain.on("hutaotik:getCacheStorageInfo", (event) => {
    const comp = sumDirBytes(path.join(getCacheRootDir(), "compressed-videos"));
    const conv = sumDirBytes(path.join(getCacheRootDir(), "converted-media"));
    const temp = sumDirBytes(path.join(getCacheRootDir(), "temp-downloads"));
    const blobs = sumDirBytes(path.join(getCacheRootDir(), "blob-saves"));
    const upd = sumDirBytes(path.join(getCacheRootDir(), "updates"));

    const compressedVideos = comp.bytes + conv.bytes;
    const tempDownloads = temp.bytes + blobs.bytes;
    const updateApks = upd.bytes;
    const totalBytes = compressedVideos + tempDownloads + updateApks;
    const fileCount = comp.files + conv.files + temp.files + blobs.files + upd.files;

    event.returnValue = JSON.stringify({
      totalBytes,
      fileCount,
      breakdown: {
        compressedVideos,
        tempDownloads,
        updateApks,
      },
    });
  });

  ipcMain.on("hutaotik:clearAppCache", (event) => {
    const root = getCacheRootDir();
    const before = sumDirBytes(root);
    compressedVideoFiles.clear();
    convertedMediaFiles.clear();
    pendingBlobFiles.clear();
    nativeInfoCache.clear();
    thumbnailCache.clear();

    try {
      fs.rmSync(root, { recursive: true, force: true });
      fs.mkdirSync(root, { recursive: true });
    } catch {
      /* ignore */
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.session.clearCache().catch(() => {});
    }
    event.returnValue = JSON.stringify({ freedBytes: before.bytes });
  });

  // --- Notifications ---
  ipcMain.on("hutaotik:getNotificationStatus", (event) => {
    const prefs = loadPrefs();
    event.returnValue = JSON.stringify({
      granted: true,
      downloads: prefs.notifications.downloads !== false,
      updates: prefs.notifications.updates !== false,
      announcements: prefs.notifications.announcements !== false,
      sdkInt: 34,
    });
  });

  ipcMain.on(
    "hutaotik:configureNotifications",
    (_event, downloads, updates, announcements, apiBaseUrl) => {
      const prefs = loadPrefs();
      prefs.notifications = {
        downloads: Boolean(downloads),
        updates: Boolean(updates),
        announcements: Boolean(announcements),
        apiBaseUrl: String(apiBaseUrl || DEFAULT_API_BASE_URL).trim() || DEFAULT_API_BASE_URL,
      };
      savePrefs();
    },
  );

  ipcMain.on("hutaotik:openNotificationSettings", () => {
    if (process.platform === "win32") {
      shell.openExternal("ms-settings:notifications").catch(() => {});
    }
  });

  ipcMain.on("hutaotik:sendTestNotification", (event) => {
    event.returnValue = showDesktopNotification(
      "Taotik PC Notifications Ready!",
      "You'll receive download alerts, update notices, and announcements right on your desktop.",
    );
  });

  ipcMain.on("hutaotik:checkNotificationsNow", () => {});

  ipcMain.on("hutaotik:notifyUpdateAvailable", (_event, _code, versionName, title, changelog) => {
    if (!loadPrefs().notifications.updates) return;
    showDesktopNotification(
      title ? `Taotik ${versionName} — ${title}` : `Taotik ${versionName} Available`,
      String(changelog || "A new Taotik release is available.").slice(0, 200),
      "/updates",
    );
  });

  ipcMain.on("hutaotik:notifyAnnouncement", (_event, _id, _colorType, content) => {
    if (!loadPrefs().notifications.announcements) return;
    showDesktopNotification("Taotik Announcement", String(content || "").slice(0, 220), "/");
  });

  ipcMain.on("hutaotik:notifyCustomPush", (_event, _pushId, title, body, _accentType, targetRoute) => {
    showDesktopNotification(
      title || "Taotik Alert",
      String(body || "").slice(0, 220),
      targetRoute || "/",
    );
  });

  ipcMain.on("hutaotik:getPendingNotificationRoute", (event) => {
    const r = pendingNotificationRoute;
    pendingNotificationRoute = "";
    event.returnValue = r || "";
  });

  ipcMain.on("hutaotik:startLiveDownloadNotification", (_event, taskId, title, folderName) => {
    liveDownloadTasks.set(taskId, { title, folderName });
    updateTaskbarProgress(2);
  });

  ipcMain.on(
    "hutaotik:updateLiveDownloadNotification",
    (_event, _taskId, percent) => {
      updateTaskbarProgress(Number(percent) || 0);
    },
  );

  ipcMain.on(
    "hutaotik:finishLiveDownloadNotification",
    (_event, taskId, success, filename, folderName) => {
      liveDownloadTasks.delete(taskId);
      updateTaskbarProgress(-1);
      if (
        success &&
        loadPrefs().notifications.downloads &&
        mainWindow &&
        !mainWindow.isFocused()
      ) {
        showDesktopNotification(
          "Download Saved",
          `${filename} saved to ${folderName || "Taotik Downloads"}`,
        );
      }
    },
  );

  // --- Dynamic Companion Window / Taskbar Identity ---
  ipcMain.on("hutaotik:getActiveLauncherCharacter", (event) => {
    event.returnValue = loadPrefs().launcherCharacter || "default";
  });

  ipcMain.on("hutaotik:setAppLauncherIdentity", (event, characterId) => {
    const norm = String(characterId || "default").trim().toLowerCase() || "default";
    const prefs = loadPrefs();
    prefs.launcherCharacter = norm;
    savePrefs();

    if (mainWindow && !mainWindow.isDestroyed()) {
      let applied = false;
      if (norm !== "default" && norm !== "off") {
        const brandingDir = path.join(getAppDistDir(), "companion-branding", norm);
        if (fs.existsSync(brandingDir)) {
          try {
            const iconFile = fs
              .readdirSync(brandingDir)
              .find((f) => /^icon[-_]?1\.(png|jpg|jpeg|webp)$/i.test(f));
            if (iconFile) {
              const img = nativeImage.createFromPath(path.join(brandingDir, iconFile));
              if (!img.isEmpty()) {
                mainWindow.setIcon(img);
                applied = true;
              }
            }
          } catch {
            /* fallback to default icon */
          }
        }
      }
      if (!applied) {
        const defaultIcon = getBuildIconPath();
        if (defaultIcon) {
          const img = nativeImage.createFromPath(defaultIcon);
          if (!img.isEmpty()) mainWindow.setIcon(img);
        }
      }
    }

    pushFloatingThemeUpdate();
    event.returnValue = true;
  });

  // --- Floating Window (Windows PC) ---
  ipcMain.on("hutaotik:supportsFloatingWindow", (event) => {
    event.returnValue = true;
  });

  ipcMain.on("hutaotik:getFloatingWindowPrefs", (event) => {
    const prefs = loadPrefs();
    event.returnValue = JSON.stringify({
      enabled: Boolean(prefs.floatingWindow?.enabled),
      autoDetectOnTap: prefs.floatingWindow?.autoDetectOnTap !== false,
      autoHideToEdge: prefs.floatingWindow?.autoHideToEdge !== false,
      onlyInSupportedApps: prefs.floatingWindow?.onlyInSupportedApps !== false,
    });
  });

  ipcMain.on("hutaotik:setFloatingWindowPrefs", (_event, rawJson) => {
    try {
      const parsed = JSON.parse(String(rawJson || "{}"));
      const prefs = loadPrefs();
      prefs.floatingWindow = {
        enabled:
          typeof parsed.enabled === "boolean"
            ? parsed.enabled
            : Boolean(prefs.floatingWindow?.enabled),
        autoDetectOnTap:
          typeof parsed.autoDetectOnTap === "boolean"
            ? parsed.autoDetectOnTap
            : prefs.floatingWindow?.autoDetectOnTap !== false,
        autoHideToEdge:
          typeof parsed.autoHideToEdge === "boolean"
            ? parsed.autoHideToEdge
            : prefs.floatingWindow?.autoHideToEdge !== false,
        onlyInSupportedApps:
          typeof parsed.onlyInSupportedApps === "boolean"
            ? parsed.onlyInSupportedApps
            : prefs.floatingWindow?.onlyInSupportedApps !== false,
      };
      savePrefs();
      if (prefs.floatingWindow.enabled) {
        createOrShowFloatingWindow();
        if (prefs.floatingWindow.onlyInSupportedApps && process.platform === "win32") {
          startFloatingAppWatcher();
        } else {
          stopFloatingAppWatcher();
          floatingAppAllowed = true;
          applyFloatingWindowVisibility();
        }
        if (prefs.floatingWindow.autoHideToEdge) {
          scheduleFloatingAutoHide();
        } else {
          clearFloatingAutoHideTimer();
          setFloatingWindowTucked(false);
        }
      } else {
        destroyFloatingWindow();
      }
    } catch {
      /* ignore malformed prefs */
    }
  });

  ipcMain.on("hutaotik:setFloatingWindowTheme", (_event, rawJson) => {
    saveFloatingThemeJson(rawJson);
  });

  ipcMain.on("hutaotik:setShareFastLaneTheme", (_event, rawJson) => {
    saveFloatingThemeJson(rawJson);
  });

  ipcMain.on("hutaotik:getFloatingWindowPermissions", (event) => {
    const prefs = loadPrefs();
    event.returnValue = JSON.stringify({
      overlayGranted: true,
      accessibilityGranted: true,
      accessibilityConnected: true,
      backgroundPopupGranted: true,
      isXiaomi: false,
      running: Boolean(floatingWindow && !floatingWindow.isDestroyed() && prefs.floatingWindow?.enabled),
    });
  });

  ipcMain.on("hutaotik:launchFloatingBubbleTest", (event, fallbackUrl) => {
    openFloatingSheetWithDetection(String(fallbackUrl || "").trim());
    event.returnValue = true;
  });

  ipcMain.on("floating:activate", () => {
    if (floatingWindowTucked) {
      setFloatingWindowTucked(false);
      scheduleFloatingAutoHide();
      return;
    }
    openFloatingSheetWithDetection("");
    scheduleFloatingAutoHide();
  });

  ipcMain.on("floating:set-hover", (_event, hovered) => {
    floatingWindowHovered = Boolean(hovered);
    if (floatingWindowHovered) {
      clearFloatingAutoHideTimer();
      if (floatingWindowTucked) {
        setFloatingWindowTucked(false);
      }
    } else {
      scheduleFloatingAutoHide();
    }
  });

  ipcMain.on("floating:move-by", (_event, dx, dy) => {
    if (!floatingWindow || floatingWindow.isDestroyed()) return;
    clearFloatingAutoHideTimer();
    if (floatingWindowTucked) {
      floatingWindowTucked = false;
      floatingWindow.webContents.send("floating:tuck-state", { tucked: false, side: floatingWindowSide });
    }
    const [x, y] = floatingWindow.getPosition();
    floatingWindow.setPosition(Math.round(x + (Number(dx) || 0)), Math.round(y + (Number(dy) || 0)));
  });

  ipcMain.on("floating:drag-end", () => {
    if (!floatingWindow || floatingWindow.isDestroyed()) return;
    const bounds = floatingWindow.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const area = display.workArea;
    const midX = bounds.x + bounds.width / 2;
    const side = midX < area.x + area.width / 2 ? "left" : "right";
    floatingWindowSide = side;
    const pushedPastEdge =
      (side === "left" && bounds.x < area.x + 2) ||
      (side === "right" && bounds.x + bounds.width > area.x + area.width - 2);
    const clampedY = Math.max(area.y + 10, Math.min(area.y + area.height - bounds.height - 10, bounds.y));
    floatingWindow.setPosition(bounds.x, clampedY);
    const prefs = loadPrefs();
    const expandedX = side === "left" ? area.x + 10 : area.x + area.width - bounds.width - 10;
    prefs.floatingWindowPos = { x: expandedX, y: clampedY, side };
    savePrefs();
    if (pushedPastEdge) {
      setFloatingWindowTucked(true);
    } else {
      setFloatingWindowTucked(false);
      scheduleFloatingAutoHide();
    }
  });

  ipcMain.on("floating:context-menu", () => {
    if (!floatingWindow || floatingWindow.isDestroyed()) return;
    const prefs = loadPrefs();
    const autoHideEnabled = prefs.floatingWindow?.autoHideToEdge !== false;
    const menu = Menu.buildFromTemplate([
      {
        label: "Detect & Download Video",
        click: () => openFloatingSheetWithDetection(""),
      },
      {
        label: floatingWindowTucked ? "Show Floating Icon" : "Tuck to Side",
        click: () => {
          if (floatingWindowTucked) {
            setFloatingWindowTucked(false);
            scheduleFloatingAutoHide();
          } else {
            clearFloatingAutoHideTimer();
            setFloatingWindowTucked(true);
          }
        },
      },
      {
        label: "Auto-Hide to Side",
        type: "checkbox",
        checked: autoHideEnabled,
        click: (menuItem) => {
          const next = Boolean(menuItem.checked);
          const p = loadPrefs();
          p.floatingWindow = { ...(p.floatingWindow || {}), autoHideToEdge: next };
          savePrefs();
          if (next) {
            scheduleFloatingAutoHide();
          } else {
            clearFloatingAutoHideTimer();
            setFloatingWindowTucked(false);
          }
        },
      },
      {
        label: "Only in Supported Apps",
        type: "checkbox",
        checked: prefs.floatingWindow?.onlyInSupportedApps !== false,
        click: (menuItem) => {
          const next = Boolean(menuItem.checked);
          const p = loadPrefs();
          p.floatingWindow = { ...(p.floatingWindow || {}), onlyInSupportedApps: next };
          savePrefs();
          if (next && process.platform === "win32") {
            startFloatingAppWatcher();
          } else {
            stopFloatingAppWatcher();
            floatingAppAllowed = true;
            applyFloatingWindowVisibility();
          }
        },
      },
      {
        label: "Open Taotik",
        click: () => focusMainApp(""),
      },
      { type: "separator" },
      {
        label: "Disable Floating Icon",
        click: () => {
          const p = loadPrefs();
          p.floatingWindow = { ...(p.floatingWindow || {}), enabled: false };
          savePrefs();
          destroyFloatingWindow();
        },
      },
    ]);
    menu.popup({ window: floatingWindow });
  });

  ipcMain.on("floating:close-sheet", () => {
    if (floatingSheetWindow && !floatingSheetWindow.isDestroyed()) {
      floatingSheetWindow.hide();
    }
  });

  ipcMain.on("floating:open-main", (_event, rawUrl) => {
    focusMainApp(String(rawUrl || "").trim());
    if (floatingSheetWindow && !floatingSheetWindow.isDestroyed()) {
      floatingSheetWindow.hide();
    }
  });

  ipcMain.handle("floating:detect-url", async () => {
    return detectActiveVideoUrlOnWindows();
  });

  ipcMain.handle("floating:fetch-info", async (_event, rawUrl) => {
    return fetchFloatingMediaInfo(String(rawUrl || "").trim());
  });

  ipcMain.handle("floating:start-download", async (_event, payload) => {
    return downloadFloatingSelection(payload);
  });

  // --- PC Media Gallery ---
  ipcMain.on("hutaotik:listDeviceMedia", (event, kind, album, limit, offset) => {
    try {
      const data = scanPcMediaLibrary(kind, album, limit, offset);
      event.returnValue = JSON.stringify(data);
    } catch {
      event.returnValue = JSON.stringify({ permissionGranted: true, albums: [], items: [] });
    }
  });

  ipcMain.on("hutaotik:getDeviceMediaThumbnail", (event, uriString, sizePx) => {
    const dim = Math.max(96, Math.min(360, Number(sizePx) || 220));
    const cacheKey = `${uriString}::${dim}`;
    if (thumbnailCache.has(cacheKey)) {
      event.returnValue = thumbnailCache.get(cacheKey);
      return;
    }
    const localPath = uriToLocalPath(uriString);
    if (!localPath || !fs.existsSync(localPath) || classifyMediaExt(localPath) !== "image") {
      event.returnValue = "";
      return;
    }
    try {
      const img = nativeImage.createFromPath(localPath);
      if (img.isEmpty()) {
        event.returnValue = "";
        return;
      }
      const size = img.getSize();
      const resized =
        size.width >= size.height
          ? img.resize({ width: Math.min(dim, size.width) })
          : img.resize({ height: Math.min(dim, size.height) });
      const dataUrl = `data:image/jpeg;base64,${resized.toJPEG(76).toString("base64")}`;
      if (thumbnailCache.size >= 160) thumbnailCache.clear();
      thumbnailCache.set(cacheKey, dataUrl);
      event.returnValue = dataUrl;
    } catch {
      event.returnValue = "";
    }
  });

  ipcMain.on("hutaotik:readDeviceMediaFile", (event, uriString) => {
    const localPath = uriToLocalPath(uriString);
    if (!localPath || !fs.existsSync(localPath)) {
      event.returnValue = JSON.stringify({ ok: false, error: "File not found." });
      return;
    }
    try {
      const st = fs.statSync(localPath);
      if (!st.isFile() || st.size <= 0) {
        event.returnValue = JSON.stringify({ ok: false, error: "File is empty." });
        return;
      }
      const base64 = fs.readFileSync(localPath).toString("base64");
      const name = path.basename(localPath);
      event.returnValue = JSON.stringify({
        ok: true,
        base64,
        mimeType: inferMimeType(name),
        name,
      });
    } catch (err) {
      event.returnValue = JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : "Could not read file.",
      });
    }
  });

  ipcMain.on("hutaotik:listDownloadedFiles", (event, folderName) => {
    const cleanFolder = String(folderName || "").trim() || "Taotik Downloads";
    const downloadsRoot = app.getPath("downloads");
    const prefs = loadPrefs();
    const targetDirs = [resolveTargetFolder(cleanFolder)];
    if (cleanFolder !== "Taotik Downloads") {
      targetDirs.push(path.resolve(downloadsRoot, "Taotik Downloads"));
    }
    targetDirs.push(path.resolve(downloadsRoot, "HutaoTik Downloads"));
    if (prefs.customSubfolders) {
      for (const subPath of Object.values(prefs.customSubfolders)) {
        if (subPath && fs.existsSync(subPath)) targetDirs.push(path.resolve(subPath));
      }
    }
    const uniqueDirs = Array.from(new Set(targetDirs));
    const files = [];
    const seen = new Set();

    const walk = (dir, baseDir) => {
      if (!fs.existsSync(dir)) return;
      let entries = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full, baseDir);
        } else if (entry.isFile()) {
          if (seen.has(full)) continue;
          seen.add(full);
          try {
            const st = fs.statSync(full);
            const relDir = path.relative(baseDir, dir).replace(/\\/g, "/");
            files.push({
              id: `pc_${Buffer.from(full).toString("base64url").slice(0, 24)}`,
              filename: entry.name,
              folderName: path.basename(baseDir),
              subfolderName: relDir && relDir !== "." ? relDir : undefined,
              sizeBytes: st.size,
              modifiedAt: st.mtimeMs,
              fullPath: full,
            });
          } catch {
            /* ignore unreadable file */
          }
        }
        if (files.length >= 400) return;
      }
    };

    for (const dir of uniqueDirs) {
      walk(dir, dir);
    }
    files.sort((a, b) => b.modifiedAt - a.modifiedAt);
    event.returnValue = JSON.stringify({ source: "pc-fs", files });
  });

  ipcMain.on("hutaotik:deleteDownloadedFile", (event, target, folderName) => {
    try {
      const downloadsRoot = path.resolve(app.getPath("downloads"));
      const prefs = loadPrefs();
      const rawTarget = String(target || "").trim();
      const cleanFolder = String(folderName || "").trim() || "Taotik Downloads";
      if (!rawTarget) {
        event.returnValue = JSON.stringify({ ok: false, error: "Missing file target." });
        return;
      }
      const candidate = path.isAbsolute(rawTarget)
        ? path.resolve(rawTarget)
        : path.resolve(resolveTargetFolder(cleanFolder), path.basename(rawTarget));
      const allowedRoots = [downloadsRoot];
      if (prefs.activeCustomFolderPath) allowedRoots.push(path.resolve(prefs.activeCustomFolderPath));
      if (prefs.customSubfolders) {
        for (const subPath of Object.values(prefs.customSubfolders)) {
          if (subPath) allowedRoots.push(path.resolve(subPath));
        }
      }
      const insideAllowedRoot = allowedRoots.some((root) => {
        const rel = path.relative(root, candidate);
        return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
      });
      if (!insideAllowedRoot) {
        event.returnValue = JSON.stringify({
          ok: false,
          error: "Refused to delete outside allowed download folders.",
        });
        return;
      }
      if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
        event.returnValue = JSON.stringify({ ok: false, error: "File not found." });
        return;
      }
      fs.unlinkSync(candidate);
      event.returnValue = JSON.stringify({ ok: true });
    } catch (err) {
      event.returnValue = JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : "Delete failed.",
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Network Header & CORS Normalization for file:// Desktop Renderer
// ---------------------------------------------------------------------------

function configureDesktopSessionHeaders() {
  const ses = session.defaultSession;

  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const reqHeaders = { ...details.requestHeaders };
    try {
      const parsed = new URL(details.url);
      const host = parsed.hostname.toLowerCase();

      // Remove Origin: file:// or Origin: null when talking to media CDNs that block non-browser origins
      const isMediaOrExtractorHost =
        host.includes("tikwm.com") ||
        host.includes("tiktokcdn") ||
        host.includes("byteoversea") ||
        host.includes("ibytedtos") ||
        host.includes("pinimg.com") ||
        host.includes("pinterest.") ||
        host.includes("cdninstagram.com") ||
        host.includes("fbcdn.net") ||
        host.includes("twimg.com") ||
        host.includes("fxtwitter.com") ||
        host.includes("googlevideo.com") ||
        host.includes("ytimg.com");

      if (isMediaOrExtractorHost) {
        for (const k of Object.keys(reqHeaders)) {
          if (k.toLowerCase() === "origin" && (reqHeaders[k] === "null" || String(reqHeaders[k]).startsWith("file:"))) {
            delete reqHeaders[k];
          }
        }
        if (!reqHeaders.Referer && !reqHeaders.referer) {
          if (host.includes("tiktok") || host.includes("byte")) {
            reqHeaders.Referer = "https://www.tiktok.com/";
          } else if (host.includes("pinimg") || host.includes("pinterest")) {
            reqHeaders.Referer = "https://www.pinterest.com/";
          } else if (host.includes("instagram")) {
            reqHeaders.Referer = "https://www.instagram.com/";
          } else if (host.includes("twimg")) {
            reqHeaders.Referer = "https://x.com/";
          }
        }
      }
      reqHeaders["User-Agent"] = DESKTOP_USER_AGENT;
    } catch {
      /* ignore malformed URLs */
    }
    callback({ requestHeaders: reqHeaders });
  });

  ses.webRequest.onHeadersReceived((details, callback) => {
    const resHeaders = { ...(details.responseHeaders || {}) };
    if (/^https?:\/\//i.test(details.url)) {
      const hasAcao = Object.keys(resHeaders).some(
        (k) => k.toLowerCase() === "access-control-allow-origin",
      );
      if (!hasAcao) {
        resHeaders["Access-Control-Allow-Origin"] = ["*"];
      }
    }
    callback({ responseHeaders: resHeaders });
  });
}

// ---------------------------------------------------------------------------
// Main Window Creation
// ---------------------------------------------------------------------------

function createMainWindow() {
  const prefs = loadPrefs();
  const bounds = prefs.windowBounds || { width: 1320, height: 860 };
  const iconPath = getBuildIconPath();

  mainWindow = new BrowserWindow({
    width: Math.max(420, bounds.width || 1320),
    height: Math.max(640, bounds.height || 860),
    x: typeof bounds.x === "number" ? bounds.x : undefined,
    y: typeof bounds.y === "number" ? bounds.y : undefined,
    minWidth: 420,
    minHeight: 640,
    title: "Taotik",
    backgroundColor: "#0a0a0a",
    autoHideMenuBar: true,
    show: false,
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
      spellcheck: true,
    },
  });

  Menu.setApplicationMenu(null);

  if (bounds.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.once("ready-to-show", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  const persistBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const isMaximized = mainWindow.isMaximized();
    const normal = isMaximized ? prefs.windowBounds : mainWindow.getBounds();
    prefs.windowBounds = {
      ...normal,
      isMaximized,
    };
    savePrefs();
  };

  mainWindow.on("resize", persistBounds);
  mainWindow.on("move", persistBounds);
  mainWindow.on("close", persistBounds);

  // Sync dynamic companion data-URL favicon updates onto the Windows taskbar/titlebar icon
  mainWindow.webContents.on("page-favicon-updated", (_event, favicons) => {
    if (!mainWindow || mainWindow.isDestroyed() || !Array.isArray(favicons)) return;
    const dataFavicon = favicons.find((u) => typeof u === "string" && u.startsWith("data:image/"));
    if (dataFavicon) {
      try {
        const img = nativeImage.createFromDataURL(dataFavicon);
        if (!img.isEmpty()) mainWindow.setIcon(img);
      } catch {
        /* ignore */
      }
    }
  });

  // Route external target="_blank" / window.open URLs to the user's default Windows browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("file://")) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) {
        shell.openExternal(url).catch(() => {});
      }
    }
  });

  // Native desktop right-click context menu + keyboard shortcuts
  mainWindow.webContents.on("context-menu", (_event, params) => {
    const template = [];
    if (params.isEditable) {
      template.push(
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      );
    } else if (params.selectionText && params.selectionText.trim()) {
      template.push({ role: "copy" }, { role: "selectAll" });
    }

    if (params.linkURL && /^https?:\/\//i.test(params.linkURL)) {
      if (template.length > 0) template.push({ type: "separator" });
      template.push(
        {
          label: "Open Link in Browser",
          click: () => shell.openExternal(params.linkURL).catch(() => {}),
        },
        {
          label: "Copy Link Address",
          click: () => clipboard.writeText(params.linkURL),
        },
      );
    }

    if (template.length > 0) template.push({ type: "separator" });
    template.push({
      label: "Open Taotik Downloads Folder",
      click: () => {
        const target = resolveTargetFolder(prefs.activeCustomFolderName || "Taotik Downloads");
        shell.openPath(target).catch(() => {});
      },
    });

    Menu.buildFromTemplate(template).popup({ window: mainWindow });
  });

  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const ctrl = input.control || input.meta;
    if (input.key === "F11") {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    } else if (input.key === "F5" || (ctrl && input.key.toLowerCase() === "r")) {
      event.preventDefault();
      mainWindow.webContents.reload();
    } else if (ctrl && input.shift && input.key.toLowerCase() === "i") {
      event.preventDefault();
      mainWindow.webContents.toggleDevTools();
    }
  });

  const indexPath = path.join(getAppDistDir(), "index.html");
  if (process.env.HUTAOTIKPC_DEV_URL) {
    mainWindow.loadURL(process.env.HUTAOTIKPC_DEV_URL);
  } else {
    mainWindow.loadFile(indexPath);
  }

  // Optional smoke-test hook used during build verification
  if (process.env.HUTAOTIKPC_SMOKE_TEST === "1") {
    mainWindow.webContents.once("did-finish-load", () => {
      setTimeout(async () => {
        try {
          const diagnostics = await mainWindow.webContents.executeJavaScript(
            `JSON.stringify({
              title: document.title,
              hasBridge: Boolean(window.AndroidStorageBridge),
              hasRootContent: Boolean(document.getElementById("root")?.innerHTML?.length > 50),
              deviceInfo: window.AndroidStorageBridge?.getDeviceInfo?.() || null,
              notifStatus: window.AndroidStorageBridge?.getNotificationStatus?.() || null
            })`,
            true,
          );
          const outPath = process.env.HUTAOTIKPC_SMOKE_OUT;
          if (outPath) {
            fs.writeFileSync(outPath, diagnostics, "utf8");
          } else {
            console.log("[SMOKE_TEST_OK]", diagnostics);
          }
        } catch (err) {
          console.error("[SMOKE_TEST_ERR]", err);
        } finally {
          app.quit();
        }
      }, 1500);
    });
  }
}

function openTaoMotionWindow() {
  if (taoMotionWindow && !taoMotionWindow.isDestroyed()) {
    if (taoMotionWindow.isMinimized()) taoMotionWindow.restore();
    taoMotionWindow.show();
    taoMotionWindow.focus();
    return;
  }

  const iconPath = getBuildIconPath();
  taoMotionWindow = new BrowserWindow({
    width: 980,
    height: 700,
    minWidth: 380,
    minHeight: 520,
    title: "TaoMotion Studio",
    backgroundColor: "#0a0a0a",
    autoHideMenuBar: true,
    show: false,
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
      spellcheck: true,
    },
  });

  taoMotionWindow.once("ready-to-show", () => {
    if (taoMotionWindow && !taoMotionWindow.isDestroyed()) {
      taoMotionWindow.show();
    }
  });

  taoMotionWindow.on("closed", () => {
    taoMotionWindow = null;
  });

  taoMotionWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: "deny" };
  });

  const indexPath = path.join(getAppDistDir(), "index.html");
  if (process.env.HUTAOTIKPC_DEV_URL) {
    const base = process.env.HUTAOTIKPC_DEV_URL.replace(/#.*$/, "");
    taoMotionWindow.loadURL(`${base}#/taomotion?window=1`);
  } else {
    taoMotionWindow.loadFile(indexPath, { hash: "/taomotion?window=1" });
  }
}

// ---------------------------------------------------------------------------
// Floating Window & Quick Download Sheet (Windows PC)
// ---------------------------------------------------------------------------

function saveFloatingThemeJson(rawJson) {
  try {
    const parsed = JSON.parse(String(rawJson || "{}"));
    const prefs = loadPrefs();
    prefs.floatingWindowTheme = parsed;
    savePrefs();
    pushFloatingThemeUpdate();
  } catch {
    /* ignore malformed theme */
  }
}

function resolveFloatingIconDataUrl(characterId, iconPath) {
  const distDir = getAppDistDir();
  const candidates = [];
  if (iconPath && typeof iconPath === "string" && !iconPath.includes("..") && !iconPath.includes("\\")) {
    candidates.push(path.join(distDir, iconPath.replace(/^\/+/, "")));
  }
  const baseChar = String(characterId || "")
    .toLowerCase()
    .replace(/_\d+$/, "");
  if (baseChar && baseChar !== "default" && baseChar !== "off") {
    const variantMatch = String(characterId || "").match(/_(\d+)$/);
    const idx = variantMatch ? variantMatch[1] : "1";
    const brandingDir = path.join(distDir, "companion-branding", baseChar);
    candidates.push(path.join(brandingDir, `icon-${idx}.jpg`));
    candidates.push(path.join(brandingDir, `icon-${idx}.png`));
    candidates.push(path.join(brandingDir, "icon-1.jpg"));
    candidates.push(path.join(brandingDir, "icon-1.png"));
  }
  const fallback = getBuildIconPath();
  if (fallback) candidates.push(fallback);

  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath).toLowerCase();
        const mime =
          ext === ".png"
            ? "image/png"
            : ext === ".webp"
              ? "image/webp"
              : ext === ".ico"
                ? "image/x-icon"
                : "image/jpeg";
        const buf = fs.readFileSync(filePath);
        return `data:${mime};base64,${buf.toString("base64")}`;
      }
    } catch {
      /* continue */
    }
  }
  return null;
}

function buildFloatingThemeState() {
  const prefs = loadPrefs();
  const theme = prefs.floatingWindowTheme || {};
  const launcherKey = prefs.launcherCharacter || "default";
  // Honor explicit "off" (Simple Mode or Default character) instead of falling back to launcherCharacter
  const hasExplicitCharacter = typeof theme.characterId === "string" && theme.characterId.length > 0;
  const charId = hasExplicitCharacter ? theme.characterId : launcherKey;
  const effectiveCharId = charId === "default" ? "off" : charId;
  const iconDataUrl =
    effectiveCharId === "off" && !theme.iconPath
      ? null
      : resolveFloatingIconDataUrl(effectiveCharId, theme.iconPath);
  return {
    characterId: effectiveCharId,
    characterName: theme.characterName || (effectiveCharId !== "off" ? effectiveCharId : ""),
    accent: theme.accent || "#f97316",
    background: theme.background || "#0d0b14",
    gradientEnabled: Boolean(theme.gradientEnabled),
    gradientEnd: theme.gradientEnd || "#18181b",
    iconDataUrl,
    folderName: prefs.activeCustomFolderName || "Taotik Downloads",
  };
}

function pushFloatingThemeUpdate() {
  const payload = buildFloatingThemeState();
  if (floatingWindow && !floatingWindow.isDestroyed()) {
    floatingWindow.webContents.send("floating:theme", payload);
  }
  if (floatingSheetWindow && !floatingSheetWindow.isDestroyed()) {
    floatingSheetWindow.webContents.send("floating:theme", payload);
  }
}

let floatingWindowTucked = false;
let floatingWindowHovered = false;
let floatingWindowSide = "right";
let floatingAutoHideTimer = null;
let floatingAppWatchProc = null;
let floatingAppWatchBuffer = "";
let floatingAppAllowed = true;

const DESKTOP_BROWSER_PROCESSES = new Set([
  "chrome",
  "msedge",
  "firefox",
  "brave",
  "opera",
  "vivaldi",
  "arc",
  "duckduckgo",
  "thorium",
  "waterfox",
  "librewolf",
  "zen",
]);

function isSupportedDesktopForegroundWindow(info) {
  if (!info) return false;
  const proc = String(info.processName || "").toLowerCase().trim();
  const title = String(info.title || "").trim();
  const url = String(info.url || "").trim();

  if (proc.includes("taotik") || proc.includes("hutaotik") || /\b(taotik|hutaotik)\b/i.test(title)) {
    return false;
  }

  if (url) {
    if (extractSupportedMediaLink(url)) return true;
    const normalized = url.toLowerCase();
    if (
      /(?:^|\/\/|\.)(?:open\.)?spotify\.com(?:\/|$)/.test(normalized) ||
      /(?:^|\/\/|\.)(?:1024)?terabox(?:app)?\.com(?:\/|$)/.test(normalized) ||
      /(?:^|\/\/|\.)dubox\.com(?:\/|$)/.test(normalized)
    ) {
      return true;
    }
  }

  if (proc.includes("spotify") || proc.includes("terabox") || proc.includes("dubox")) {
    return true;
  }

  return /(?:^|[\s\-–—|(])(?:youtube|tiktok|instagram|facebook|pinterest|reddit|threads|spotify|terabox|twitter)(?:$|[\s\-–—|)])|\s\/\s+x(?:\s|$)/i.test(
    title,
  );
}

function applyFloatingWindowVisibility() {
  if (!floatingWindow || floatingWindow.isDestroyed()) return;
  const prefs = loadPrefs();
  if (!prefs.floatingWindow?.enabled) {
    floatingWindow.hide();
    return;
  }
  const restrict = prefs.floatingWindow?.onlyInSupportedApps !== false && process.platform === "win32";
  const shouldShow = !restrict || floatingAppAllowed;
  if (shouldShow) {
    if (!floatingWindow.isVisible()) {
      floatingWindow.showInactive();
      scheduleFloatingAutoHide();
    }
  } else {
    clearFloatingAutoHideTimer();
    if (floatingWindow.isVisible()) {
      floatingWindow.hide();
    }
  }
}

function startFloatingAppWatcher() {
  stopFloatingAppWatcher();
  if (process.platform !== "win32") {
    floatingAppAllowed = true;
    applyFloatingWindowVisibility();
    return;
  }
  const prefs = loadPrefs();
  if (!prefs.floatingWindow?.enabled || prefs.floatingWindow?.onlyInSupportedApps === false) {
    floatingAppAllowed = true;
    applyFloatingWindowVisibility();
    return;
  }

  // Compile WinFGInfo ONCE in a persistent lightweight watcher instead of spawning powershell.exe every 1.2s
  const psLoop = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class WinFGInfo { [DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow(); [DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId); }'",
    "Add-Type -AssemblyName UIAutomationClient",
    "$browsers = @('chrome','msedge','firefox','brave','opera','vivaldi','arc','duckduckgo','thorium','waterfox','librewolf','zen')",
    "$lastSig = ''",
    "while ($true) {",
    "  try {",
    "    $hwnd = [WinFGInfo]::GetForegroundWindow()",
    "    if ($hwnd -ne [IntPtr]::Zero) {",
    "      $pidOut = [uint32]0",
    "      [void][WinFGInfo]::GetWindowThreadProcessId($hwnd, [ref]$pidOut)",
    "      $p = Get-Process -Id $pidOut",
    "      $procName = if ($p) { [string]$p.ProcessName } else { '' }",
    "      $title = if ($p) { [string]$p.MainWindowTitle } else { '' }",
    "      $sig = \"$hwnd|$procName|$title\"",
    "      if ($sig -ne $lastSig -or $browsers -contains $procName.ToLower()) {",
    "        $url = ''",
    "        if ($browsers -contains $procName.ToLower()) {",
    "          $el = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)",
    "          if ($null -ne $el) {",
    "            $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)",
    "            $edits = $el.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)",
    "            foreach ($e in $edits) {",
    "              $vp = $null",
    "              if ($e.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {",
    "                $v = [string]$vp.Current.Value",
    "                if ($v -match '^(https?://)?(www\\.|m\\.|mobile\\.|open\\.)?(x\\.com|twitter\\.com|tiktok\\.com|instagram\\.com|youtube\\.com|youtu\\.be|facebook\\.com|fb\\.watch|reddit\\.com|threads\\.net|pinterest\\.com|pin\\.it|spotify\\.com|terabox\\.com|1024terabox\\.com|teraboxapp\\.com|dubox\\.com)(/|$)') {",
    "                  $url = $v; break",
    "                }",
    "              }",
    "            }",
    "          }",
    "        }",
    "        $fullSig = \"$sig|$url\"",
    "        if ($fullSig -ne $lastSig) {",
    "          $lastSig = $fullSig",
    "          @{ processName = $procName; title = $title; url = $url } | ConvertTo-Json -Compress",
    "        }",
    "      }",
    "    }",
    "  } catch {}",
    "  Start-Sleep -Milliseconds 700",
    "}",
  ].join("\n");

  try {
    floatingAppWatchBuffer = "";
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", psLoop],
      { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
    );
    floatingAppWatchProc = child;
    child.stdout.on("data", (chunk) => {
      floatingAppWatchBuffer += chunk.toString("utf8");
      const lines = floatingAppWatchBuffer.split(/\r?\n/);
      floatingAppWatchBuffer = lines.pop() || "";
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        if (floatingSheetWindow && !floatingSheetWindow.isDestroyed() && floatingSheetWindow.isVisible()) {
          continue;
        }
        try {
          const parsed = JSON.parse(line);
          const info = {
            processName: String(parsed.processName || ""),
            title: String(parsed.title || ""),
            url: String(parsed.url || ""),
          };
          if (!info.processName) continue;
          const nextAllowed = isSupportedDesktopForegroundWindow(info);
          if (nextAllowed !== floatingAppAllowed) {
            floatingAppAllowed = nextAllowed;
            applyFloatingWindowVisibility();
          }
        } catch {
          /* ignore non-JSON line */
        }
      }
    });
    child.on("exit", () => {
      if (floatingAppWatchProc === child) {
        floatingAppWatchProc = null;
        floatingAppWatchBuffer = "";
      }
    });
    child.on("error", () => {
      if (floatingAppWatchProc === child) {
        floatingAppWatchProc = null;
        floatingAppWatchBuffer = "";
        floatingAppAllowed = true;
        applyFloatingWindowVisibility();
      }
    });
  } catch {
    floatingAppAllowed = true;
    applyFloatingWindowVisibility();
  }
}

function stopFloatingAppWatcher() {
  if (floatingAppWatchProc) {
    try {
      floatingAppWatchProc.kill();
    } catch {
      /* ignore */
    }
    floatingAppWatchProc = null;
  }
  floatingAppWatchBuffer = "";
}

function clearFloatingAutoHideTimer() {
  if (floatingAutoHideTimer) {
    clearTimeout(floatingAutoHideTimer);
    floatingAutoHideTimer = null;
  }
}

function scheduleFloatingAutoHide() {
  clearFloatingAutoHideTimer();
  const prefs = loadPrefs();
  if (prefs.floatingWindow?.autoHideToEdge === false || floatingWindowHovered) return;
  floatingAutoHideTimer = setTimeout(() => {
    setFloatingWindowTucked(true);
  }, 2400);
}

function setFloatingWindowTucked(tucked) {
  floatingWindowTucked = Boolean(tucked);
  if (!floatingWindow || floatingWindow.isDestroyed()) return;
  const bounds = floatingWindow.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const area = display.workArea;
  const side = floatingWindowSide === "left" ? "left" : "right";
  const tuckOffset = Math.round(bounds.width * 0.42);
  const targetX = floatingWindowTucked
    ? side === "left"
      ? area.x - tuckOffset
      : area.x + area.width - bounds.width + tuckOffset
    : side === "left"
      ? area.x + 10
      : area.x + area.width - bounds.width - 10;
  floatingWindow.setPosition(targetX, bounds.y);
  floatingWindow.webContents.send("floating:tuck-state", {
    tucked: floatingWindowTucked,
    side,
  });
}

function createOrShowFloatingWindow() {
  const prefs = loadPrefs();
  const restrictOnWin = prefs.floatingWindow?.onlyInSupportedApps !== false && process.platform === "win32";

  if (floatingWindow && !floatingWindow.isDestroyed()) {
    pushFloatingThemeUpdate();
    if (restrictOnWin) {
      startFloatingAppWatcher();
    } else {
      stopFloatingAppWatcher();
      floatingAppAllowed = true;
    }
    applyFloatingWindowVisibility();
    return;
  }

  const primary = screen.getPrimaryDisplay().workArea;
  const savedPos = prefs.floatingWindowPos;
  const size = 72;
  floatingWindowSide = savedPos?.side === "left" ? "left" : "right";
  floatingWindowTucked = false;
  floatingWindowHovered = false;
  // Default visible until watcher explicitly sees a non-supported window (prevents invisible bubble if PowerShell is slow)
  floatingAppAllowed = true;
  const startX =
    savedPos && Number.isFinite(savedPos.x) ? savedPos.x : primary.x + primary.width - size - 16;
  const startY =
    savedPos && Number.isFinite(savedPos.y)
      ? savedPos.y
      : primary.y + Math.round(primary.height * 0.42);

  floatingWindow = new BrowserWindow({
    width: size,
    height: size,
    x: startX,
    y: startY,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "floating-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
    },
  });

  floatingWindow.setAlwaysOnTop(true, "floating");
  floatingWindow.loadFile(path.join(__dirname, "floating-window.html"));
  floatingWindow.webContents.once("did-finish-load", () => {
    if (floatingWindow && !floatingWindow.isDestroyed()) {
      pushFloatingThemeUpdate();
      if (restrictOnWin) {
        startFloatingAppWatcher();
      } else {
        applyFloatingWindowVisibility();
      }
    }
  });
  floatingWindow.on("closed", () => {
    clearFloatingAutoHideTimer();
    stopFloatingAppWatcher();
    floatingWindow = null;
    floatingWindowTucked = false;
    floatingWindowHovered = false;
  });
}

function destroyFloatingWindow() {
  clearFloatingAutoHideTimer();
  stopFloatingAppWatcher();
  floatingWindowTucked = false;
  floatingWindowHovered = false;
  floatingAppAllowed = true;
  if (floatingSheetWindow && !floatingSheetWindow.isDestroyed()) {
    floatingSheetWindow.destroy();
    floatingSheetWindow = null;
  }
  if (floatingWindow && !floatingWindow.isDestroyed()) {
    floatingWindow.destroy();
    floatingWindow = null;
  }
}

function extractSupportedMediaLink(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return null;
  const match = text.match(/https?:\/\/[^\s"'<>]+/i);
  const candidate = match ? match[0].replace(/[),.;]+$/, "") : /^[\w.-]+\.[a-z]{2,}\/\S+/i.test(text) ? `https://${text}` : "";
  if (!candidate) return null;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "x.com" || host === "twitter.com" || host === "mobile.twitter.com" || host === "fxtwitter.com" || host === "vxtwitter.com") {
    return { url: candidate, platform: "twitter", label: "X (Twitter)", accentColor: "#38bdf8" };
  }
  if (host.endsWith("tiktok.com")) {
    return { url: candidate, platform: "tiktok", label: "TikTok", accentColor: "#ff4d6d" };
  }
  if (host === "instagram.com" || host.endsWith(".instagram.com")) {
    return { url: candidate, platform: "instagram", label: "Instagram", accentColor: "#e879f9" };
  }
  if (host === "youtu.be" || host.endsWith("youtube.com")) {
    return { url: candidate, platform: "youtube", label: "YouTube", accentColor: "#ef4444" };
  }
  if (host === "fb.watch" || host.endsWith("facebook.com")) {
    return { url: candidate, platform: "facebook", label: "Facebook", accentColor: "#60a5fa" };
  }
  if (host === "pin.it" || host.endsWith("pinterest.com")) {
    return { url: candidate, platform: "pinterest", label: "Pinterest", accentColor: "#f43f5e" };
  }
  if (host.endsWith("reddit.com")) {
    return { url: candidate, platform: "reddit", label: "Reddit", accentColor: "#fb923c" };
  }
  if (host.endsWith("threads.net")) {
    return { url: candidate, platform: "threads", label: "Threads", accentColor: "#e4e4e7" };
  }
  return null;
}

function readForegroundBrowserUrlWin32() {
  if (process.platform !== "win32") return Promise.resolve("");
  const psScript = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "Add-Type -AssemblyName UIAutomationClient",
    "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class WinFG { [DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow(); }'",
    "$hwnd = [WinFG]::GetForegroundWindow()",
    "if ($hwnd -eq [IntPtr]::Zero) { exit 0 }",
    "$el = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)",
    "if ($null -eq $el) { exit 0 }",
    "$cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)",
    "$edits = $el.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)",
    "foreach ($e in $edits) {",
    "  $vp = $null",
    "  if ($e.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {",
    "    $v = [string]$vp.Current.Value",
    "    if ($v -match '^(https?://)?(www\\.|m\\.|mobile\\.)?(x\\.com|twitter\\.com|tiktok\\.com|instagram\\.com|youtube\\.com|youtu\\.be|facebook\\.com|fb\\.watch|reddit\\.com|threads\\.net|pinterest\\.com|pin\\.it)/') {",
    "      Write-Output $v; break",
    "    }",
    "  }",
    "}",
  ].join("; ");

  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", psScript],
      { timeout: 4500, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) return resolve("");
        resolve(String(stdout).trim().split(/\r?\n/)[0] || "");
      },
    );
  });
}

async function detectActiveVideoUrlOnWindows() {
  const prefs = loadPrefs();
  if (prefs.floatingWindow?.autoDetectOnTap !== false) {
    const browserUrl = await readForegroundBrowserUrlWin32();
    const browserLink = extractSupportedMediaLink(browserUrl);
    if (browserLink) {
      lastFloatingSource = "browser";
      return { ...browserLink, source: "browser" };
    }
  }
  const clipLink = extractSupportedMediaLink(clipboard.readText());
  if (clipLink) {
    lastFloatingSource = "clipboard";
    return { ...clipLink, source: "clipboard" };
  }
  lastFloatingSource = "manual";
  return null;
}

function positionFloatingSheetNearBubble() {
  if (!floatingSheetWindow || floatingSheetWindow.isDestroyed()) return;
  const sheetW = 400;
  const sheetH = 476;
  const display =
    floatingWindow && !floatingWindow.isDestroyed()
      ? screen.getDisplayMatching(floatingWindow.getBounds())
      : screen.getPrimaryDisplay();
  const area = display.workArea;

  let x = area.x + area.width - sheetW - 20;
  let y = area.y + area.height - sheetH - 20;

  if (floatingWindow && !floatingWindow.isDestroyed()) {
    const b = floatingWindow.getBounds();
    const onLeft = b.x + b.width / 2 < area.x + area.width / 2;
    x = onLeft ? b.x + b.width + 10 : b.x - sheetW - 10;
    y = Math.max(area.y + 12, Math.min(area.y + area.height - sheetH - 12, b.y - 60));
  }
  floatingSheetWindow.setBounds({
    x: Math.max(area.x + 8, Math.min(area.x + area.width - sheetW - 8, x)),
    y: Math.max(area.y + 8, Math.min(area.y + area.height - sheetH - 8, y)),
    width: sheetW,
    height: sheetH,
  });
}

async function openFloatingSheetWithDetection(explicitFallbackUrl) {
  const detected = await detectActiveVideoUrlOnWindows();
  const targetUrl = detected ? detected.url : explicitFallbackUrl || "";

  if (!floatingSheetWindow || floatingSheetWindow.isDestroyed()) {
    floatingSheetWindow = new BrowserWindow({
      width: 400,
      height: 476,
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, "floating-preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        webSecurity: true,
      },
    });
    floatingSheetWindow.setAlwaysOnTop(true, "floating");
    floatingSheetWindow.loadFile(path.join(__dirname, "floating-sheet.html"));
    floatingSheetWindow.on("closed", () => {
      floatingSheetWindow = null;
    });
    floatingSheetWindow.webContents.once("did-finish-load", () => {
      if (floatingSheetWindow && !floatingSheetWindow.isDestroyed()) {
        positionFloatingSheetNearBubble();
        floatingSheetWindow.webContents.send("floating:sheet-state", {
          url: targetUrl,
          theme: buildFloatingThemeState(),
        });
        floatingSheetWindow.show();
        floatingSheetWindow.focus();
      }
    });
    return;
  }

  positionFloatingSheetNearBubble();
  floatingSheetWindow.webContents.send("floating:sheet-state", {
    url: targetUrl,
    theme: buildFloatingThemeState(),
  });
  floatingSheetWindow.show();
  floatingSheetWindow.focus();
}

function focusMainApp(rawUrl) {
  if (rawUrl) pendingSharedText = rawUrl;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    if (rawUrl) {
      evalMainWorldCallback("onNativeSharedText", [rawUrl]);
    }
  }
}

async function fetchFloatingMediaInfo(rawUrl) {
  const link = extractSupportedMediaLink(rawUrl);
  if (!link) {
    return { ok: false, error: "Link isn't from a supported video platform." };
  }
  const apiBase = loadPrefs().notifications.apiBaseUrl || DEFAULT_API_BASE_URL;
  const ytDlpPath = getBundledBinPath("yt-dlp.exe");
  try {
    if (link.platform === "twitter") {
      const info = await fetchTwitterInfo(link.url, apiBase, ytDlpPath, () => {});
      const options = (info.formats || []).slice(0, 5).map((f, idx) => ({
        id: `tw-${f.height || idx}`,
        label: info.isGif ? "GIF / MP4" : f.height ? `${f.height}p` : f.label || `HD ${idx + 1}`,
        sublabel: info.isGif ? "Looping video" : "MP4 video",
        directUrl: f.downloadUrl || f.url,
        ext: "mp4",
      }));
      if (!options.length) throw new Error("No downloadable video found in this X post.");
      return {
        ok: true,
        platform: "twitter",
        label: link.label,
        accentColor: link.accentColor,
        source: lastFloatingSource,
        meta: { title: info.title || "X Video", author: info.channelName || "X Creator", thumbnail: info.thumbnail || null },
        options,
      };
    }
    if (link.platform === "tiktok") {
      const info = await fetchTikTokInfo(link.url, apiBase, ytDlpPath, () => {});
      const options = [];
      if (info.downloadUrls?.hd) options.push({ id: "tt-hd", label: "HD Video", sublabel: "No watermark", directUrl: info.downloadUrls.hd, ext: "mp4" });
      if (info.downloadUrls?.normal) options.push({ id: "tt-sd", label: "Standard", sublabel: "Balanced MP4", directUrl: info.downloadUrls.normal, ext: "mp4" });
      if (info.downloadUrls?.audio) options.push({ id: "tt-audio", label: "Audio", sublabel: "MP3 track", directUrl: info.downloadUrls.audio, ext: "mp3" });
      return {
        ok: true,
        platform: "tiktok",
        label: link.label,
        accentColor: link.accentColor,
        source: lastFloatingSource,
        meta: { title: info.title || "TikTok Video", author: info.author || "TikTok", thumbnail: info.thumbnail || null },
        options,
      };
    }
    if (link.platform === "youtube") {
      const info = await fetchYouTubeInfo(link.url, ytDlpPath, () => {});
      const formats = Array.isArray(info.formats) ? info.formats.slice(0, 4) : [];
      const options = formats.map((f, idx) => ({
        id: `yt-${idx}`,
        label: f.qualityLabel || f.label || f.quality || f.formatStr || "Best HD",
        sublabel: f.isAudio ? "Audio" : "MP4 video",
        formatStr: f.formatStr || f.formatId || "1080p",
        ext: f.isAudio ? "m4a" : "mp4",
      }));
      if (!options.length) {
        options.push({
          id: "yt-best",
          label: "Best HD",
          sublabel: "MP4 video",
          formatStr: "1080p",
          ext: "mp4",
        });
      }
      options.push({
        id: "yt-audio",
        label: "Audio",
        sublabel: "M4A track",
        formatStr: "audio",
        ext: "m4a",
      });
      return {
        ok: true,
        platform: "youtube",
        label: link.label,
        accentColor: link.accentColor,
        source: lastFloatingSource,
        meta: { title: info.title || "YouTube Video", author: info.channelName || info.author || "YouTube", thumbnail: info.thumbnail || null },
        options,
      };
    }
    if (link.platform === "facebook") {
      const info = await fetchFacebookInfo(link.url, ytDlpPath, () => {});
      return {
        ok: true,
        platform: "facebook",
        label: link.label,
        accentColor: link.accentColor,
        source: lastFloatingSource,
        meta: { title: info.title || "Facebook Video", author: info.author || "Facebook", thumbnail: info.thumbnail || null },
        options: [
          { id: "fb-hd", label: "HD Video", sublabel: "Best quality", quality: "hd", ext: "mp4" },
          { id: "fb-sd", label: "Standard", sublabel: "Faster save", quality: "sd", ext: "mp4" },
          { id: "fb-audio", label: "Audio", sublabel: "MP3 track", quality: "audio", ext: "mp3" },
        ],
      };
    }
    const info = await fetchSocialInfo(link.platform, link.url, ytDlpPath, () => {});
    const isImage = info.mediaType === "image";
    const resolvedExt = isImage
      ? (info.directUrl && /\.png(\?|$)/i.test(info.directUrl)
          ? "png"
          : info.directUrl && /\.webp(\?|$)/i.test(info.directUrl)
            ? "webp"
            : info.directUrl && /\.gif(\?|$)/i.test(info.directUrl)
              ? "gif"
              : "jpg")
      : "mp4";
    const options =
      Array.isArray(info.items) && info.items.length
        ? [
            {
              id: "soc-best",
              label: "Best Quality",
              sublabel: info.items[0].type === "image" ? "Image" : "MP4 video",
              directUrl: info.items[0].url || "",
              mediaType: info.items[0].type === "image" ? "image" : "video",
              ext: info.items[0].type === "image" ? "jpg" : "mp4",
            },
          ]
        : [
            {
              id: "soc-best",
              label: isImage ? "Save Image" : "Best Quality",
              sublabel: isImage ? resolvedExt.toUpperCase() : "MP4 video",
              directUrl: info.directUrl || "",
              mediaType: isImage ? "image" : "video",
              ext: resolvedExt,
            },
          ];
    return {
      ok: true,
      platform: link.platform,
      label: link.label,
      accentColor: link.accentColor,
      source: lastFloatingSource,
      meta: {
        title: info.title || `${link.label} Media`,
        author: info.channelName || info.author || link.label,
        thumbnail: info.thumbnail || null,
      },
      options,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not fetch video download info.",
    };
  }
}

async function downloadFloatingSelection(payload) {
  const sendProgress = (p) => {
    if (floatingSheetWindow && !floatingSheetWindow.isDestroyed()) {
      floatingSheetWindow.webContents.send("floating:download-progress", p);
    }
  };
  try {
    const url = String(payload?.url || "").trim();
    const platform = String(payload?.platform || "").trim();
    const option = payload?.option || {};
    const titleStem = sanitizeFilename(String(payload?.meta?.title || `${platform}_video`).slice(0, 64), `${platform}_video`);
    const ext = String(option.ext || "mp4").replace(/^\./, "");
    const requestedFilename = ensureFilenameExtension(titleStem, ext);
    const folderName = loadPrefs().activeCustomFolderName || "Taotik Downloads";
    const tempDir = getCacheSubDir("floating-downloads");
    const ytDlpPath = getBundledBinPath("yt-dlp.exe");
    const ffmpegPath = getBundledBinPath("ffmpeg.exe");
    const referer =
      platform === "tiktok"
        ? "https://www.tiktok.com/"
        : platform === "instagram"
          ? "https://www.instagram.com/"
          : platform === "pinterest"
            ? "https://www.pinterest.com/"
            : platform === "twitter"
              ? "https://x.com/"
              : platform === "reddit"
                ? "https://www.reddit.com/"
                : platform === "threads"
                  ? "https://www.threads.net/"
                  : undefined;

    let saved;
    if (option.directUrl && !String(option.directUrl).toLowerCase().includes(".m3u8")) {
      const tempOut = path.join(tempDir, `fl_${Date.now()}.${ext}`);
      await downloadDirectUrlToFile(option.directUrl, tempOut, {
        referer,
        onProgress: sendProgress,
      });
      saved = saveFileToUserFolder(tempOut, requestedFilename, folderName);
      try { fs.unlinkSync(tempOut); } catch {}
    } else if (platform === "youtube") {
      const res = await downloadYouTubeMedia(url, option.formatStr || "best", tempDir, ytDlpPath, ffmpegPath, sendProgress);
      saved = saveFileToUserFolder(res.file, ensureFilenameExtension(titleStem, res.extension || ext), folderName);
      try { fs.unlinkSync(res.file); } catch {}
    } else if (platform === "facebook") {
      const res = await downloadFacebookMedia(url, option.quality || "hd", tempDir, ytDlpPath, ffmpegPath, sendProgress);
      saved = saveFileToUserFolder(res.file, ensureFilenameExtension(titleStem, res.extension || ext), folderName);
      try { fs.unlinkSync(res.file); } catch {}
    } else {
      const res = await downloadSocialMedia(
        platform,
        url,
        option.directUrl || "",
        option.mediaType || "video",
        tempDir,
        ytDlpPath,
        ffmpegPath,
        sendProgress,
      );
      saved = saveFileToUserFolder(res.file, ensureFilenameExtension(titleStem, res.extension || ext), folderName);
      try { fs.unlinkSync(res.file); } catch {}
    }

    showDesktopNotification("Download Complete", `${saved.finalFilename} saved to ${folderName}`);
    return { ok: true, filename: saved.finalFilename, folderName };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Download failed." };
  }
}

app.whenReady().then(() => {
  configureDesktopSessionHeaders();
  registerIpcHandlers();
  createMainWindow();
  if (loadPrefs().floatingWindow?.enabled) {
    createOrShowFloatingWindow();
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on("before-quit", () => {
  stopFloatingAppWatcher();
  clearFloatingAutoHideTimer();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
