"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("HutaoFloating", {
  onThemeUpdate: (handler) => {
    ipcRenderer.on("floating:theme", (_event, payload) => handler(payload));
  },
  onSheetState: (handler) => {
    ipcRenderer.on("floating:sheet-state", (_event, payload) => handler(payload));
  },
  onDownloadProgress: (handler) => {
    ipcRenderer.on("floating:download-progress", (_event, payload) => handler(payload));
  },
  onTuckState: (handler) => {
    ipcRenderer.on("floating:tuck-state", (_event, payload) => handler(payload));
  },
  activateBubble: () => ipcRenderer.send("floating:activate"),
  moveBubbleBy: (dx, dy) => ipcRenderer.send("floating:move-by", Number(dx) || 0, Number(dy) || 0),
  bubbleDragEnd: () => ipcRenderer.send("floating:drag-end"),
  setBubbleHovered: (hovered) => ipcRenderer.send("floating:set-hover", Boolean(hovered)),
  showBubbleContextMenu: () => ipcRenderer.send("floating:context-menu"),
  closeSheet: () => ipcRenderer.send("floating:close-sheet"),
  detectUrlNow: () => ipcRenderer.invoke("floating:detect-url"),
  fetchInfo: (url) => ipcRenderer.invoke("floating:fetch-info", String(url ?? "")),
  startDownload: (payload) => ipcRenderer.invoke("floating:start-download", payload),
  openMainApp: (url) => ipcRenderer.send("floating:open-main", String(url ?? "")),
  openDownloadsFolder: () => ipcRenderer.send("hutaotik:openDownloadsFolder"),
  readClipboardText: () => String(ipcRenderer.sendSync("hutaotik:readClipboardText") ?? ""),
});
