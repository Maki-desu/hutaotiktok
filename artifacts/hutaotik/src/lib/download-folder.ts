import { Filesystem, Directory } from "@capacitor/filesystem";
import {
  clampPercent,
  fetchBlobWithProgress,
  type DownloadProgressState,
} from "@/lib/download-progress";
import {
  isWebEdition,
  requestWebDownloadAdGate,
  WebAdGateCancelledError,
} from "@/lib/web-edition";

export { WebAdGateCancelledError };

let currentDirHandle: FileSystemDirectoryHandle | null = null;

interface NativeStorageSaveBridge {
  openDeviceFolderPicker?(): void;
  openExistingSubfolderPicker?(): void;
  setSubfolderUriMapping?(folderKey: string, treeUri: string): void;
  removeSubfolderUriMapping?(folderKey: string): void;
  setDownloadFolderName?(folderName: string): void;
  beginTempSave?(extension: string): string;
  appendTempSaveChunk?(saveId: string, base64Chunk: string): boolean;
  abortTempSave?(saveId: string): void;
  finishTempSave?(
    saveId: string,
    filename: string,
    folderName: string,
    mimeType: string,
    requestId: string,
  ): void;
}

declare global {
  interface Window {
    onNativeStorageSaveResult?: (requestId: string, response: string) => void;
    onAndroidSubfolderPicked?: (payload: string) => void;
  }
}

const pendingStorageSaves = new Map<
  string,
  { resolve: () => void; reject: (error: Error) => void }
>();

function getNativeStorageBridge(): NativeStorageSaveBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { AndroidStorageBridge?: NativeStorageSaveBridge }).AndroidStorageBridge;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

async function saveBlobViaAndroidBridge(
  blob: Blob,
  filename: string,
  folderName: string,
  onSaveProgress?: (fraction: number) => void,
): Promise<boolean> {
  const bridge = getNativeStorageBridge();
  if (
    !bridge?.beginTempSave ||
    !bridge?.appendTempSaveChunk ||
    !bridge?.finishTempSave
  ) {
    return false;
  }

  window.onNativeStorageSaveResult ??= (requestId, response) => {
    const pending = pendingStorageSaves.get(requestId);
    if (!pending) return;
    pendingStorageSaves.delete(requestId);
    try {
      const parsed = JSON.parse(response) as { error?: string };
      if (parsed.error) pending.reject(new Error(parsed.error));
      else pending.resolve();
    } catch {
      pending.reject(new Error("Invalid response from Android storage bridge."));
    }
  };

  const ext = filename.split(".").pop() || "bin";
  const saveId = bridge.beginTempSave(ext);
  if (!saveId) return false;

  const chunkSize = 1024 * 1024;
  try {
    const totalSize = Math.max(1, blob.size);
    for (let offset = 0; offset < blob.size; offset += chunkSize) {
      const end = Math.min(offset + chunkSize, blob.size);
      const slice = blob.slice(offset, end);
      const buffer = await slice.arrayBuffer();
      const base64Chunk = uint8ArrayToBase64(new Uint8Array(buffer));
      if (!bridge.appendTempSaveChunk(saveId, base64Chunk)) {
        throw new Error("Failed while streaming file chunk to device storage.");
      }
      onSaveProgress?.(Math.min(0.85, (end / totalSize) * 0.85));
    }

    const requestId = `save-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await new Promise<void>((resolve, reject) => {
      pendingStorageSaves.set(requestId, { resolve, reject });
      bridge.finishTempSave!(
        saveId,
        filename,
        folderName,
        blob.type || "",
        requestId,
      );
    });
    onSaveProgress?.(1);
    return true;
  } catch (err) {
    bridge.abortTempSave?.(saveId);
    throw err;
  }
}

export async function ensureStoragePermissions(): Promise<boolean> {
  try {
    const status = await Filesystem.checkPermissions();
    if (status.publicStorage !== "granted") {
      const request = await Filesystem.requestPermissions();
      return request.publicStorage === "granted";
    }
    return true;
  } catch {
    return true;
  }
}

export function getStoredFolderName(): string | null {
  try {
    return localStorage.getItem("hutaotik_download_folder_name");
  } catch {
    return null;
  }
}

export function setStoredFolderName(name: string): void {
  try {
    localStorage.setItem("hutaotik_download_folder_name", name);
  } catch {
    /* ignore storage write errors */
  }
  try {
    getNativeStorageBridge()?.setDownloadFolderName?.(name);
  } catch {
    /* ignore */
  }
}

export function clearStoredFolderName(): void {
  try {
    localStorage.removeItem("hutaotik_download_folder_name");
  } catch {
    /* ignore */
  }
  try {
    getNativeStorageBridge()?.setDownloadFolderName?.("Taotik Downloads");
  } catch {
    /* ignore */
  }
  currentDirHandle = null;
}

export function getDirHandle(): FileSystemDirectoryHandle | null {
  return currentDirHandle;
}

export function setDirHandle(handle: FileSystemDirectoryHandle | null): void {
  currentDirHandle = handle;
  if (handle?.name) {
    setStoredFolderName(handle.name);
  }
}

export async function createAndSetDeviceFolder(folderName: string): Promise<string> {
  await ensureStoragePermissions();
  const cleanName = folderName.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, " ") || "Taotik Downloads";

  try {
    await Filesystem.mkdir({
      path: cleanName,
      directory: Directory.Documents,
      recursive: true,
    });
  } catch {
    try {
      await Filesystem.mkdir({
        path: cleanName,
        directory: Directory.Cache,
        recursive: true,
      });
    } catch {
      /* ignore if directory already exists */
    }
  }

  setStoredFolderName(cleanName);
  return cleanName;
}

export async function openDeviceStorageFolderPicker(): Promise<string | null> {
  await ensureStoragePermissions();

  return new Promise((resolve) => {
    const bridge = getNativeStorageBridge();
    if (bridge?.openDeviceFolderPicker) {
      (window as Window & { onAndroidFolderPicked?: (name: string) => void }).onAndroidFolderPicked = (
        folderName: string,
      ) => {
        const trimmed = folderName?.trim() ?? "";
        resolve(trimmed ? trimmed : null);
      };
      try {
        bridge.openDeviceFolderPicker();
        return;
      } catch {
        /* fallback */
      }
    }

    if ("showDirectoryPicker" in window) {
      (window as unknown as { showDirectoryPicker: (opts: { mode: string }) => Promise<FileSystemDirectoryHandle> })
        .showDirectoryPicker({ mode: "readwrite" })
        .then((handle: FileSystemDirectoryHandle) => {
          if (handle) {
            setDirHandle(handle);
            resolve(handle.name);
          } else {
            resolve(null);
          }
        })
        .catch(() => resolve(null));
      return;
    }

    const input = document.createElement("input");
    input.type = "file";
    input.setAttribute("webkitdirectory", "");
    input.setAttribute("directory", "");
    input.style.display = "none";

    let settled = false;
    const cleanup = (result: string | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("focus", handleWindowFocus);
      if (document.body.contains(input)) {
        document.body.removeChild(input);
      }
      resolve(result);
    };

    const handleWindowFocus = () => {
      setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          cleanup(null);
        }
      }, 400);
    };

    input.onchange = (e: Event) => {
      const target = e.target as HTMLInputElement;
      if (target.files && target.files.length > 0) {
        const firstFile = target.files[0];
        const relPath = firstFile.webkitRelativePath || firstFile.name;
        const pickedName = relPath.split("/")[0] || "Taotik Downloads";
        cleanup(pickedName);
      } else {
        cleanup(null);
      }
    };
    input.addEventListener("cancel", () => cleanup(null));
    window.addEventListener("focus", handleWindowFocus);

    document.body.appendChild(input);
    input.click();
  });
}

export async function promptSelectDirectory(): Promise<{ name: string; handle?: FileSystemDirectoryHandle } | null> {
  const pickedName = await openDeviceStorageFolderPicker();
  if (pickedName) {
    return { name: pickedName };
  }
  return null;
}

/**
 * Lets the user pick an existing folder to bind as a subfolder save target
 * without overwriting their main base download folder.
 */
export async function openExistingSubfolderPicker(): Promise<{
  name: string;
  uri?: string;
} | null> {
  if (!isWebEdition()) {
    await ensureStoragePermissions();
  }

  return new Promise((resolve) => {
    const bridge = getNativeStorageBridge();
    if (bridge?.openExistingSubfolderPicker) {
      window.onAndroidSubfolderPicked = (payload: string) => {
        try {
          const parsed = JSON.parse(payload || "{}") as { name?: string; uri?: string };
          const name = parsed.name?.trim() ?? "";
          const uri = parsed.uri?.trim() || undefined;
          if (!name) {
            resolve(null);
            return;
          }
          resolve({ name, uri });
        } catch {
          resolve(null);
        }
      };
      try {
        bridge.openExistingSubfolderPicker();
        return;
      } catch {
        /* fallback */
      }
    }

    if (typeof window !== "undefined" && "showDirectoryPicker" in window) {
      (
        window as unknown as {
          showDirectoryPicker: (opts: { mode: string }) => Promise<FileSystemDirectoryHandle>;
        }
      )
        .showDirectoryPicker({ mode: "readwrite" })
        .then((handle: FileSystemDirectoryHandle) => {
          if (handle?.name) {
            resolve({ name: handle.name });
          } else {
            resolve(null);
          }
        })
        .catch(() => resolve(null));
      return;
    }

    const input = document.createElement("input");
    input.type = "file";
    input.setAttribute("webkitdirectory", "");
    input.setAttribute("directory", "");
    input.style.display = "none";

    let settled = false;
    const cleanup = (result: { name: string; uri?: string } | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("focus", handleWindowFocus);
      if (document.body.contains(input)) {
        document.body.removeChild(input);
      }
      resolve(result);
    };

    const handleWindowFocus = () => {
      setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          cleanup(null);
        }
      }, 400);
    };

    input.onchange = (e: Event) => {
      const target = e.target as HTMLInputElement;
      if (target.files && target.files.length > 0) {
        const firstFile = target.files[0];
        const relPath = firstFile.webkitRelativePath || firstFile.name;
        const pickedName = relPath.split("/")[0]?.trim() || "";
        cleanup(pickedName ? { name: pickedName } : null);
      } else {
        cleanup(null);
      }
    };
    input.addEventListener("cancel", () => cleanup(null));
    window.addEventListener("focus", handleWindowFocus);

    document.body.appendChild(input);
    input.click();
  });
}

export function syncSubfolderUriMappingToNative(folderKey: string, uri?: string): void {
  const bridge = getNativeStorageBridge();
  if (!bridge?.setSubfolderUriMapping || !folderKey.trim() || !uri?.trim()) return;
  try {
    bridge.setSubfolderUriMapping(folderKey.trim(), uri.trim());
  } catch {
    /* ignore */
  }
}

export function removeSubfolderUriMappingFromNative(folderKey: string): void {
  const bridge = getNativeStorageBridge();
  if (!bridge?.removeSubfolderUriMapping || !folderKey.trim()) return;
  try {
    bridge.removeSubfolderUriMapping(folderKey.trim());
  } catch {
    /* ignore */
  }
}

function triggerBrowserBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
}

export async function saveBlobToDevice(
  blob: Blob,
  filename: string,
  folderName: string,
  onProgress?: (progress: DownloadProgressState) => void,
  progressRange?: { startPercent?: number; endPercent?: number },
): Promise<void> {
  if (!isWebEdition()) {
    await ensureStoragePermissions();
  }
  const cleanFolder = folderName.trim() || "Taotik Downloads";
  const startPercent = progressRange?.startPercent ?? 88;
  const endPercent = progressRange?.endPercent ?? 100;
  const span = Math.max(1, endPercent - startPercent);
  const emitSaveProgress = (fraction: number) => {
    onProgress?.({
      percent: clampPercent(startPercent + Math.max(0, Math.min(1, fraction)) * span),
      loadedBytes: blob.size,
      totalBytes: blob.size,
      status: fraction >= 1 ? "Saved to device folder" : "Saving to device folder…",
    });
  };
  emitSaveProgress(0);

  // 1. Native Android SAF / MediaStore chunked writer (respects custom folder picker & avoids Base64 OOM)
  try {
    if (await saveBlobViaAndroidBridge(blob, filename, cleanFolder, emitSaveProgress)) {
      return;
    }
  } catch (err) {
    console.warn("Native Android storage save failed; trying fallback.", err);
  }

  const executeWebFileSave = async () => {
    // 2. Desktop File System Access API (auto-rename instead of overwriting existing files)
    if (currentDirHandle) {
      try {
        const resolveUniqueName = async (dir: FileSystemDirectoryHandle, rawName: string): Promise<string> => {
          const dot = rawName.lastIndexOf(".");
          const base = dot > 0 && dot < rawName.length - 1 ? rawName.slice(0, dot) : rawName;
          const ext = dot > 0 && dot < rawName.length - 1 ? rawName.slice(dot) : "";
          for (let i = 1; i <= 999; i++) {
            const candidate = i === 1 ? rawName : `${base} (${i})${ext}`;
            try {
              await dir.getFileHandle(candidate, { create: false });
            } catch (err) {
              if (err instanceof DOMException && err.name === "NotFoundError") {
                return candidate;
              }
              return candidate;
            }
          }
          return `${base} (${Date.now()})${ext}`;
        };
        const uniqueFilename = await resolveUniqueName(currentDirHandle, filename);
        const fileHandle = await currentDirHandle.getFileHandle(uniqueFilename, { create: true });
        const writable = await (fileHandle as unknown as {
          createWritable: () => Promise<{ write: (b: Blob) => Promise<void>; close: () => Promise<void> }>;
        }).createWritable();
        await writable.write(blob);
        await writable.close();
        return;
      } catch {
        /* fallback to Capacitor Filesystem or Blob URL */
      }
    }

    // 3. Capacitor Filesystem fallback (only for smaller payloads if native bridge unavailable)
    let savedLocally = false;
    if (!isWebEdition() && blob.size <= 35 * 1024 * 1024) {
      try {
        const base64Data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const res = reader.result as string;
            const base64 = res.split(",")[1] || res;
            resolve(base64);
          };
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        emitSaveProgress(0.5);

        try {
          await Filesystem.writeFile({
            path: `${cleanFolder}/${filename}`,
            data: base64Data,
            directory: Directory.Documents,
            recursive: true,
          });
          savedLocally = true;
        } catch {
          try {
            await Filesystem.writeFile({
              path: `${cleanFolder}/${filename}`,
              data: base64Data,
              directory: Directory.ExternalStorage,
              recursive: true,
            });
            savedLocally = true;
          } catch {
            /* fallback to browser blob link */
          }
        }
      } catch {
        /* fallback to browser blob link */
      }
    }

    if (!savedLocally) {
      triggerBrowserBlobDownload(blob, filename);
    }
  };

  // Web Edition plays a 10-30s ad before every download; native Android APK skips this completely.
  if (isWebEdition()) {
    onProgress?.({
      percent: clampPercent(startPercent),
      loadedBytes: blob.size,
      totalBytes: blob.size,
      status: "Waiting for short sponsor ad…",
    });
    const gateResult = await requestWebDownloadAdGate({
      filename,
      fileSizeBytes: blob.size,
      onExecuteSave: executeWebFileSave,
    });
    if (gateResult === "cancelled") {
      throw new WebAdGateCancelledError();
    }
    if (gateResult === "executed") {
      emitSaveProgress(1);
      return;
    }
  }

  await executeWebFileSave();
  emitSaveProgress(1);
}

export function sanitizeFolderSegment(raw: string, fallback = "Playlist"): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\.\.+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 72);
  if (!cleaned || cleaned === "." || cleaned === "..") return fallback;
  return cleaned;
}

export interface PreparedSubfolderTarget {
  baseFolder: string;
  subFolder: string;
  displayPath: string;
  dirHandle: FileSystemDirectoryHandle | null;
  usedNativeOrFsApi: boolean;
}

export function supportsDirectFolderCreation(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = getNativeStorageBridge();
  if (bridge?.beginTempSave) return true;
  if ("showDirectoryPicker" in window) return true;
  return Boolean((window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
}

/**
 * Prepares a newly created subfolder for saving a batch/playlist of tracks.
 * - On Android native bridge / Capacitor: creates the subfolder under Documents/<base>/<subFolder>.
 * - On Desktop browsers with File System Access API: prompts for a parent folder if not already selected,
 *   then creates the subfolder directly inside it using getDirectoryHandle(subFolder, { create: true }).
 * - On browsers without local folder APIs: returns gracefully so files still download cleanly.
 */
export async function preparePlaylistSubfolder(
  baseFolderName: string,
  requestedSubFolderName: string,
): Promise<PreparedSubfolderTarget> {
  await ensureStoragePermissions();
  const baseFolder = sanitizeFolderSegment(baseFolderName || "Taotik Downloads", "Taotik Downloads");
  const subFolder = sanitizeFolderSegment(requestedSubFolderName, "Playlist");
  const combinedPath = `${baseFolder}/${subFolder}`;

  const bridge = getNativeStorageBridge();
  if (bridge?.beginTempSave) {
    try {
      await Filesystem.mkdir({
        path: combinedPath,
        directory: Directory.Documents,
        recursive: true,
      });
    } catch {
      /* Android MediaFolderSaver also creates nested folders automatically */
    }
    return {
      baseFolder,
      subFolder,
      displayPath: `${baseFolder}/${subFolder}`,
      dirHandle: null,
      usedNativeOrFsApi: true,
    };
  }

  // Desktop File System Access API: create a genuine new subfolder inside the user's chosen directory
  let parentHandle = currentDirHandle;
  if (!parentHandle && typeof window !== "undefined" && "showDirectoryPicker" in window) {
    try {
      parentHandle = await (
        window as unknown as {
          showDirectoryPicker: (opts: { mode: string }) => Promise<FileSystemDirectoryHandle>;
        }
      ).showDirectoryPicker({ mode: "readwrite" });
      if (parentHandle) {
        setDirHandle(parentHandle);
      }
    } catch {
      parentHandle = null;
    }
  }

  if (parentHandle) {
    try {
      const subHandle = await parentHandle.getDirectoryHandle(subFolder, { create: true });
      return {
        baseFolder: parentHandle.name || baseFolder,
        subFolder,
        displayPath: `${parentHandle.name || baseFolder}/${subFolder}`,
        dirHandle: subHandle,
        usedNativeOrFsApi: true,
      };
    } catch {
      /* fall through */
    }
  }

  // Capacitor Filesystem fallback (native mobile without custom bridge)
  const isNativeCapacitor = Boolean(
    typeof window !== "undefined" &&
      (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.(),
  );
  if (isNativeCapacitor) {
    try {
      await Filesystem.mkdir({
        path: combinedPath,
        directory: Directory.Documents,
        recursive: true,
      });
      return {
        baseFolder,
        subFolder,
        displayPath: combinedPath,
        dirHandle: null,
        usedNativeOrFsApi: true,
      };
    } catch {
      /* ignore */
    }
  }

  return {
    baseFolder,
    subFolder,
    displayPath: combinedPath,
    dirHandle: null,
    usedNativeOrFsApi: false,
  };
}

export async function saveBlobToSubfolder(
  blob: Blob,
  filename: string,
  target: PreparedSubfolderTarget,
  onProgress?: (progress: DownloadProgressState) => void,
  progressRange?: { startPercent?: number; endPercent?: number },
): Promise<void> {
  const startPercent = progressRange?.startPercent ?? 88;
  const endPercent = progressRange?.endPercent ?? 100;

  if (target.dirHandle) {
    const writeToSubDir = async () => {
      const fileHandle = await target.dirHandle!.getFileHandle(filename, { create: true });
      const writable = await (
        fileHandle as unknown as {
          createWritable: () => Promise<{ write: (b: Blob) => Promise<void>; close: () => Promise<void> }>;
        }
      ).createWritable();
      await writable.write(blob);
      await writable.close();
    };

    try {
      if (isWebEdition()) {
        const gateResult = await requestWebDownloadAdGate({
          filename,
          fileSizeBytes: blob.size,
          onExecuteSave: writeToSubDir,
        });
        if (gateResult === "cancelled") {
          throw new WebAdGateCancelledError();
        }
        if (gateResult === "executed") {
          onProgress?.({
            percent: clampPercent(endPercent),
            loadedBytes: blob.size,
            totalBytes: blob.size,
            status: `Saved to ${target.subFolder}`,
          });
          return;
        }
      }
      await writeToSubDir();
      onProgress?.({
        percent: clampPercent(endPercent),
        loadedBytes: blob.size,
        totalBytes: blob.size,
        status: `Saved to ${target.subFolder}`,
      });
      return;
    } catch (err) {
      if (err instanceof WebAdGateCancelledError) throw err;
      /* fall through to standard save */
    }
  }

  await saveBlobToDevice(
    blob,
    filename,
    `${target.baseFolder}/${target.subFolder}`,
    onProgress,
    { startPercent, endPercent },
  );
}

export async function saveUrlToDevice(
  url: string,
  filename: string,
  folderName: string,
  onProgress?: (progress: DownloadProgressState) => void,
): Promise<void> {
  if (!isWebEdition()) {
    await ensureStoragePermissions();
  }
  const cleanFolder = folderName.trim() || "Taotik Downloads";

  const bridge = getNativeStorageBridge();
  if (!bridge?.beginTempSave && !onProgress) {
    try {
      await Filesystem.downloadFile({
        url,
        path: `${cleanFolder}/${filename}`,
        directory: Directory.Documents,
        recursive: true,
      });
      return;
    } catch {
      /* fallback to fetch blob */
    }
  }

  const res = await fetch(url, { referrerPolicy: "no-referrer" });
  if (!res.ok) throw new Error("Server returned HTTP " + res.status);
  const blob = await fetchBlobWithProgress(res, onProgress, {
    startPercent: 0,
    endPercent: 88,
    status: "Downloading media…",
  });
  await saveBlobToDevice(blob, filename, cleanFolder, onProgress, {
    startPercent: 88,
    endPercent: 100,
  });
}
