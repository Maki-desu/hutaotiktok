"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const androidStorageBridge = {
  getDeviceInfo: () => ipcRenderer.sendSync("hutaotik:getDeviceInfo"),
  getInstalledAppInfo: () => ipcRenderer.sendSync("hutaotik:getInstalledAppInfo"),
  cancelUpdateNotifications: () => {
    ipcRenderer.send("hutaotik:cancelUpdateNotifications");
  },
  openExternalUrl: (rawUrl) =>
    Boolean(ipcRenderer.sendSync("hutaotik:openExternalUrl", String(rawUrl ?? ""))),
  installAppUpdate: (rawUrl, expectedSha256) =>
    String(
      ipcRenderer.sendSync(
        "hutaotik:installAppUpdate",
        String(rawUrl ?? ""),
        String(expectedSha256 ?? ""),
      ),
    ),

  getPendingBackgroundFetch: () =>
    String(ipcRenderer.sendSync("hutaotik:getPendingBackgroundFetch") ?? ""),
  clearPendingBackgroundFetch: (requestId) => {
    ipcRenderer.send("hutaotik:clearPendingBackgroundFetch", String(requestId ?? ""));
  },

  getTikTokInfo: (url, requestId) => {
    ipcRenderer.send("hutaotik:getTikTokInfo", String(url ?? ""), String(requestId ?? ""));
  },
  getTwitterInfo: (url, requestId) => {
    ipcRenderer.send("hutaotik:getTwitterInfo", String(url ?? ""), String(requestId ?? ""));
  },
  getFacebookInfo: (url, requestId) => {
    ipcRenderer.send("hutaotik:getFacebookInfo", String(url ?? ""), String(requestId ?? ""));
  },
  downloadFacebook: (url, quality, filename, folderName, requestId) => {
    ipcRenderer.send(
      "hutaotik:downloadFacebook",
      String(url ?? ""),
      String(quality ?? ""),
      String(filename ?? ""),
      String(folderName ?? ""),
      String(requestId ?? ""),
    );
  },
  getYouTubeInfo: (url, requestId) => {
    ipcRenderer.send("hutaotik:getYouTubeInfo", String(url ?? ""), String(requestId ?? ""));
  },
  downloadYouTube: (url, formatStr, filename, folderName, requestId) => {
    ipcRenderer.send(
      "hutaotik:downloadYouTube",
      String(url ?? ""),
      String(formatStr ?? ""),
      String(filename ?? ""),
      String(folderName ?? ""),
      String(requestId ?? ""),
    );
  },
  getSocialVideoInfo: (platform, url, requestId) => {
    ipcRenderer.send(
      "hutaotik:getSocialVideoInfo",
      String(platform ?? ""),
      String(url ?? ""),
      String(requestId ?? ""),
    );
  },
  downloadSocialVideo: (
    platform,
    url,
    directUrl,
    mediaType,
    filename,
    folderName,
    requestId,
  ) => {
    ipcRenderer.send(
      "hutaotik:downloadSocialVideo",
      String(platform ?? ""),
      String(url ?? ""),
      String(directUrl ?? ""),
      String(mediaType ?? ""),
      String(filename ?? ""),
      String(folderName ?? ""),
      String(requestId ?? ""),
    );
  },

  beginTempSave: (extension) =>
    String(ipcRenderer.sendSync("hutaotik:beginTempSave", String(extension ?? "bin")) ?? ""),
  appendTempSaveChunk: (saveId, base64Chunk) =>
    Boolean(
      ipcRenderer.sendSync(
        "hutaotik:appendTempSaveChunk",
        String(saveId ?? ""),
        String(base64Chunk ?? ""),
      ),
    ),
  abortTempSave: (saveId) => {
    ipcRenderer.send("hutaotik:abortTempSave", String(saveId ?? ""));
  },
  finishTempSave: (saveId, filename, folderName, mimeType, requestId) => {
    ipcRenderer.send(
      "hutaotik:finishTempSave",
      String(saveId ?? ""),
      String(filename ?? ""),
      String(folderName ?? ""),
      String(mimeType ?? ""),
      String(requestId ?? ""),
    );
  },

  convertTempVideoToGif: (saveId, filename, folderName, maxSeconds, requestId) => {
    ipcRenderer.send(
      "hutaotik:convertTempVideoToGif",
      String(saveId ?? ""),
      String(filename ?? ""),
      String(folderName ?? ""),
      Number(maxSeconds) || 15,
      String(requestId ?? ""),
    );
  },
  compressTempVideo: (saveId, crf, maxHeight, requestId) => {
    ipcRenderer.send(
      "hutaotik:compressTempVideo",
      String(saveId ?? ""),
      Number(crf) || 24,
      Number(maxHeight) || 0,
      String(requestId ?? ""),
    );
  },
  saveCompressedVideo: (compressedId, filename, folderName, requestId) => {
    ipcRenderer.send(
      "hutaotik:saveCompressedVideo",
      String(compressedId ?? ""),
      String(filename ?? ""),
      String(folderName ?? ""),
      String(requestId ?? ""),
    );
  },
  shareCompressedVideo: (compressedId, filename) =>
    Boolean(
      ipcRenderer.sendSync(
        "hutaotik:shareCompressedVideo",
        String(compressedId ?? ""),
        String(filename ?? ""),
      ),
    ),
  discardCompressedVideo: (compressedId) => {
    ipcRenderer.send("hutaotik:discardCompressedVideo", String(compressedId ?? ""));
  },

  convertTempMedia: (
    saveId,
    sourceKind,
    targetFormat,
    mp3BitrateKbps,
    imageQuality,
    webpLossless,
    requestId,
  ) => {
    ipcRenderer.send(
      "hutaotik:convertTempMedia",
      String(saveId ?? ""),
      String(sourceKind ?? "image"),
      String(targetFormat ?? "mp4"),
      Number(mp3BitrateKbps) || 192,
      Number(imageQuality) || 90,
      Boolean(webpLossless),
      String(requestId ?? ""),
    );
  },
  cropTempMedia: (
    saveId,
    sourceKind,
    cropX,
    cropY,
    cropW,
    cropH,
    durationSeconds,
    requestId,
  ) => {
    ipcRenderer.send(
      "hutaotik:cropTempMedia",
      String(saveId ?? ""),
      String(sourceKind ?? "video"),
      Number(cropX) || 0,
      Number(cropY) || 0,
      Number(cropW) || 2,
      Number(cropH) || 2,
      Number(durationSeconds) || 0,
      String(requestId ?? ""),
    );
  },
  reverseTempVideo: (
    saveId,
    audioMode,
    speedMultiplier,
    boomerang,
    durationSeconds,
    requestId,
  ) => {
    ipcRenderer.send(
      "hutaotik:reverseTempVideo",
      String(saveId ?? ""),
      String(audioMode ?? "reverse"),
      Number(speedMultiplier) || 1,
      Boolean(boomerang),
      Number(durationSeconds) || 0,
      String(requestId ?? ""),
    );
  },
  saveConvertedMedia: (convertedId, filename, folderName, requestId) => {
    ipcRenderer.send(
      "hutaotik:saveConvertedMedia",
      String(convertedId ?? ""),
      String(filename ?? ""),
      String(folderName ?? ""),
      String(requestId ?? ""),
    );
  },
  shareConvertedMedia: (convertedId, filename) =>
    Boolean(
      ipcRenderer.sendSync(
        "hutaotik:shareConvertedMedia",
        String(convertedId ?? ""),
        String(filename ?? ""),
      ),
    ),
  discardConvertedMedia: (convertedId) => {
    ipcRenderer.send("hutaotik:discardConvertedMedia", String(convertedId ?? ""));
  },

  openDeviceFolderPicker: () => {
    ipcRenderer.send("hutaotik:openDeviceFolderPicker");
  },
  openExistingSubfolderPicker: () => {
    ipcRenderer.send("hutaotik:openExistingSubfolderPicker");
  },
  getPendingSharedText: () =>
    String(ipcRenderer.sendSync("hutaotik:getPendingSharedText") ?? ""),
  readClipboardText: () =>
    String(ipcRenderer.sendSync("hutaotik:readClipboardText") ?? ""),
  getCacheStorageInfo: () =>
    String(ipcRenderer.sendSync("hutaotik:getCacheStorageInfo") ?? "{}"),
  clearAppCache: () =>
    String(ipcRenderer.sendSync("hutaotik:clearAppCache") ?? '{"freedBytes":0}'),

  getNotificationStatus: () =>
    String(ipcRenderer.sendSync("hutaotik:getNotificationStatus") ?? '{"granted":true}'),
  configureNotifications: (downloads, updates, announcements, apiBaseUrl) => {
    ipcRenderer.send(
      "hutaotik:configureNotifications",
      Boolean(downloads),
      Boolean(updates),
      Boolean(announcements),
      String(apiBaseUrl ?? ""),
    );
  },
  requestNotificationPermission: () => "granted",
  openNotificationSettings: () => {
    ipcRenderer.send("hutaotik:openNotificationSettings");
  },
  sendTestNotification: () =>
    Boolean(ipcRenderer.sendSync("hutaotik:sendTestNotification")),
  checkNotificationsNow: () => {
    ipcRenderer.send("hutaotik:checkNotificationsNow");
  },
  notifyUpdateAvailable: (versionCode, versionName, title, changelog) => {
    ipcRenderer.send(
      "hutaotik:notifyUpdateAvailable",
      Number(versionCode) || 0,
      String(versionName ?? ""),
      String(title ?? ""),
      String(changelog ?? ""),
    );
  },
  notifyAnnouncement: (announcementId, colorType, content) => {
    ipcRenderer.send(
      "hutaotik:notifyAnnouncement",
      Number(announcementId) || 0,
      String(colorType ?? "info"),
      String(content ?? ""),
    );
  },
  notifyCustomPush: (pushId, title, body, accentType, targetRoute) => {
    ipcRenderer.send(
      "hutaotik:notifyCustomPush",
      Number(pushId) || 0,
      String(title ?? ""),
      String(body ?? ""),
      String(accentType ?? "info"),
      String(targetRoute ?? "/"),
    );
  },
  getPendingNotificationRoute: () =>
    String(ipcRenderer.sendSync("hutaotik:getPendingNotificationRoute") ?? ""),

  downloadUrlInBackground: (url, filename, folderName, title, mimeType, requestId) => {
    ipcRenderer.send(
      "hutaotik:downloadUrlInBackground",
      String(url ?? ""),
      String(filename ?? ""),
      String(folderName ?? ""),
      String(title ?? ""),
      String(mimeType ?? ""),
      String(requestId ?? ""),
    );
  },
  startLiveDownloadNotification: (taskId, title, folderName) => {
    ipcRenderer.send(
      "hutaotik:startLiveDownloadNotification",
      String(taskId ?? ""),
      String(title ?? ""),
      String(folderName ?? ""),
    );
  },
  updateLiveDownloadNotification: (taskId, percent, loadedBytes, totalBytes, status) => {
    ipcRenderer.send(
      "hutaotik:updateLiveDownloadNotification",
      String(taskId ?? ""),
      Number(percent) || 0,
      Number(loadedBytes) || 0,
      Number(totalBytes) || 0,
      String(status ?? ""),
    );
  },
  finishLiveDownloadNotification: (
    taskId,
    success,
    filename,
    folderName,
    errorMessage,
  ) => {
    ipcRenderer.send(
      "hutaotik:finishLiveDownloadNotification",
      String(taskId ?? ""),
      Boolean(success),
      String(filename ?? ""),
      String(folderName ?? ""),
      String(errorMessage ?? ""),
    );
  },

  supportsDynamicLauncherIcon: () => true,
  getActiveLauncherCharacter: () =>
    String(ipcRenderer.sendSync("hutaotik:getActiveLauncherCharacter") ?? "default"),
  setAppLauncherIdentity: (characterId) =>
    Boolean(
      ipcRenderer.sendSync("hutaotik:setAppLauncherIdentity", String(characterId ?? "default")),
    ),

  supportsFloatingWindow: () =>
    Boolean(ipcRenderer.sendSync("hutaotik:supportsFloatingWindow")),
  getFloatingWindowPrefs: () =>
    String(ipcRenderer.sendSync("hutaotik:getFloatingWindowPrefs") ?? "{}"),
  setFloatingWindowPrefs: (json) => {
    ipcRenderer.send("hutaotik:setFloatingWindowPrefs", String(json ?? "{}"));
  },
  setFloatingWindowTheme: (json) => {
    ipcRenderer.send("hutaotik:setFloatingWindowTheme", String(json ?? "{}"));
  },
  setShareFastLaneTheme: (json) => {
    ipcRenderer.send("hutaotik:setShareFastLaneTheme", String(json ?? "{}"));
  },
  getFloatingWindowPermissions: () =>
    String(ipcRenderer.sendSync("hutaotik:getFloatingWindowPermissions") ?? "{}"),
  launchFloatingBubbleTest: (fallbackUrl) =>
    Boolean(
      ipcRenderer.sendSync("hutaotik:launchFloatingBubbleTest", String(fallbackUrl ?? "")),
    ),

  hasMediaGalleryAccess: () => true,
  requestMediaGalleryAccess: () => true,
  listDeviceMedia: (kind, album, limit, offset) =>
    String(
      ipcRenderer.sendSync(
        "hutaotik:listDeviceMedia",
        String(kind ?? "all"),
        String(album ?? ""),
        Number(limit) || 90,
        Number(offset) || 0,
      ) ?? '{"permissionGranted":true,"albums":[],"items":[]}',
    ),
  getDeviceMediaThumbnail: (uriString, sizePx) =>
    String(
      ipcRenderer.sendSync(
        "hutaotik:getDeviceMediaThumbnail",
        String(uriString ?? ""),
        Number(sizePx) || 220,
      ) ?? "",
    ),
  readDeviceMediaFile: (uriString) =>
    String(
      ipcRenderer.sendSync("hutaotik:readDeviceMediaFile", String(uriString ?? "")) ??
        '{"ok":false}',
    ),
  listDownloadedFiles: (folderName) =>
    String(
      ipcRenderer.sendSync("hutaotik:listDownloadedFiles", String(folderName ?? "Taotik Downloads")) ??
        '{"source":"pc-fs","files":[]}',
    ),
  deleteDownloadedFile: (target, folderName) =>
    String(
      ipcRenderer.sendSync(
        "hutaotik:deleteDownloadedFile",
        String(target ?? ""),
        String(folderName ?? "Taotik Downloads"),
      ) ?? '{"ok":false}',
    ),
};

contextBridge.exposeInMainWorld("AndroidStorageBridge", androidStorageBridge);
contextBridge.exposeInMainWorld("HutaoTikPC", {
  platform: "win32",
  version: "1.3.7",
  openDownloadsFolder: () => ipcRenderer.send("hutaotik:openDownloadsFolder"),
  openTaoMotionWindow: () => ipcRenderer.send("hutaotik:openTaoMotionWindow"),
});
