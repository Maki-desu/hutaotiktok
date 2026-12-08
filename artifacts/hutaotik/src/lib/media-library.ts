export type HutaoMediaKind = "image" | "video" | "audio";

export interface HutaoMediaItem {
  id: string;
  name: string;
  mimeType: string;
  kind: HutaoMediaKind;
  size: number;
  modifiedAt: number;
  album: string;
  durationMs?: number;
  width?: number;
  height?: number;
  source: "android-gallery" | "recent-vault" | "folder";
  thumbnailUrl?: string;
  nativeUri?: string;
  file?: File;
}

export interface NativeMediaBridge {
  hasMediaGalleryAccess?: () => boolean;
  requestMediaGalleryAccess?: () => boolean;
  listDeviceMedia?: (
    kind: string,
    album: string,
    limit: number,
    offset: number,
  ) => string;
  getDeviceMediaThumbnail?: (uri: string, sizePx: number) => string;
  readDeviceMediaFile?: (uri: string) => string;
}

const VAULT_DB_NAME = "hutaotik-media-vault-v1";
const VAULT_STORE_NAME = "recent-media";
const MAX_VAULT_ITEMS = 24;
const MAX_VAULT_FILE_BYTES = 28 * 1024 * 1024;

interface StoredVaultRecord {
  id: string;
  name: string;
  mimeType: string;
  kind: HutaoMediaKind;
  size: number;
  modifiedAt: number;
  addedAt: number;
  album: string;
  durationMs?: number;
  width?: number;
  height?: number;
  thumbnailDataUrl?: string;
  blob: Blob;
}

let vaultDbPromise: Promise<IDBDatabase> | undefined;

export function getNativeMediaBridge(): NativeMediaBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as unknown as { AndroidStorageBridge?: NativeMediaBridge })
    .AndroidStorageBridge;
  if (!bridge || typeof bridge.listDeviceMedia !== "function") return null;
  return bridge;
}

export function hasNativeMediaGallery(): boolean {
  return getNativeMediaBridge() !== null;
}

export function inferMediaKind(mimeType: string, filename = ""): HutaoMediaKind {
  const mime = (mimeType || "").toLowerCase();
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("image/")) return "image";

  const ext = filename.toLowerCase().split(".").pop() ?? "";
  if (["mp4", "mov", "webm", "mkv", "avi", "3gp", "m4v"].includes(ext)) {
    return "video";
  }
  if (["mp3", "m4a", "wav", "ogg", "opus", "flac", "aac"].includes(ext)) {
    return "audio";
  }
  return "image";
}

export function parseAcceptedMediaKinds(accept?: string): Set<HutaoMediaKind> {
  const kinds = new Set<HutaoMediaKind>();
  if (!accept || !accept.trim() || accept.includes("*/*")) {
    kinds.add("image");
    kinds.add("video");
    kinds.add("audio");
    return kinds;
  }

  const tokens = accept
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  for (const token of tokens) {
    if (token.startsWith("image/")) {
      kinds.add("image");
    } else if (token.startsWith("video/")) {
      kinds.add("video");
    } else if (token.startsWith("audio/")) {
      kinds.add("audio");
    } else if (token.startsWith(".")) {
      const ext = token.slice(1);
      if (["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif", "svg"].includes(ext)) {
        kinds.add("image");
      } else if (["mp4", "mov", "webm", "mkv", "avi", "3gp", "m4v"].includes(ext)) {
        kinds.add("video");
      } else if (["mp3", "m4a", "wav", "ogg", "opus", "flac", "aac"].includes(ext)) {
        kinds.add("audio");
      }
    }
  }

  if (kinds.size === 0) {
    kinds.add("image");
    kinds.add("video");
    kinds.add("audio");
  }
  return kinds;
}

export function matchesAcceptFilter(
  item: { name: string; mimeType: string; kind?: HutaoMediaKind },
  accept?: string,
): boolean {
  if (!accept || !accept.trim() || accept.includes("*/*")) return true;

  const tokens = accept
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return true;

  const mime = (item.mimeType || "").toLowerCase();
  const name = (item.name || "").toLowerCase();
  const kind = item.kind ?? inferMediaKind(mime, name);

  for (const token of tokens) {
    if (token === "*/*") return true;
    if (token.endsWith("/*")) {
      const prefix = token.slice(0, -1);
      if (mime.startsWith(prefix)) return true;
      if (prefix === `${kind}/`) return true;
    } else if (token.startsWith(".")) {
      if (name.endsWith(token)) return true;
    } else if (mime && mime === token) {
      return true;
    } else if (!mime && token.startsWith(`${kind}/`)) {
      return true;
    }
  }
  return false;
}

export function formatMediaSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatMediaDuration(durationMs?: number): string {
  if (!durationMs || !Number.isFinite(durationMs) || durationMs <= 0) return "";
  const totalSec = Math.max(1, Math.round(durationMs / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${mins}:${pad(secs)}`;
}

function openVaultDb(): Promise<IDBDatabase> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.reject(new Error("IndexedDB unavailable"));
  }
  if (!vaultDbPromise) {
    vaultDbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(VAULT_DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(VAULT_STORE_NAME)) {
          req.result.createObjectStore(VAULT_STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("Could not open media vault"));
      req.onblocked = () => reject(new Error("Media vault is blocked by another tab"));
    });
  }
  return vaultDbPromise;
}

async function createImageThumbnailDataUrl(file: File): Promise<{
  thumbnailDataUrl?: string;
  width?: number;
  height?: number;
}> {
  if (typeof document === "undefined" || typeof URL === "undefined") return {};
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image"));
      el.src = objectUrl;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) return {};
    const maxDim = 240;
    const scale = Math.min(1, maxDim / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { width, height };
    ctx.drawImage(img, 0, 0, targetW, targetH);
    return {
      thumbnailDataUrl: canvas.toDataURL("image/jpeg", 0.76),
      width,
      height,
    };
  } catch {
    return {};
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function createVideoThumbnailDataUrl(file: File): Promise<{
  thumbnailDataUrl?: string;
  durationMs?: number;
  width?: number;
  height?: number;
}> {
  if (typeof document === "undefined" || typeof URL === "undefined") return {};
  const objectUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error("timeout")), 3000);
      video.onloadeddata = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error("video decode failed"));
      };
    });

    const width = video.videoWidth || undefined;
    const height = video.videoHeight || undefined;
    const durationMs =
      Number.isFinite(video.duration) && video.duration > 0
        ? Math.round(video.duration * 1000)
        : undefined;

    if (video.duration > 0.4) {
      await new Promise<void>((resolve) => {
        const timeout = window.setTimeout(resolve, 700);
        video.onseeked = () => {
          window.clearTimeout(timeout);
          resolve();
        };
        try {
          video.currentTime = Math.min(0.4, video.duration * 0.25);
        } catch {
          window.clearTimeout(timeout);
          resolve();
        }
      });
    }

    if (width && height) {
      const maxDim = 240;
      const scale = Math.min(1, maxDim / Math.max(width, height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        return {
          thumbnailDataUrl: canvas.toDataURL("image/jpeg", 0.74),
          durationMs,
          width,
          height,
        };
      }
    }
    return { durationMs, width, height };
  } catch {
    return {};
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function rememberMediaFilesInVault(files: readonly File[]): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  const eligible = files.filter((f) => f && f.size > 0 && f.size <= MAX_VAULT_FILE_BYTES);
  if (eligible.length === 0) return;

  try {
    const db = await openVaultDb();
    for (const file of eligible.slice(0, 6)) {
      const kind = inferMediaKind(file.type, file.name);
      const id = `vault-${file.name}-${file.size}-${file.lastModified}`;
      let meta: {
        thumbnailDataUrl?: string;
        durationMs?: number;
        width?: number;
        height?: number;
      } = {};
      if (kind === "image") {
        meta = await createImageThumbnailDataUrl(file);
      } else if (kind === "video") {
        meta = await createVideoThumbnailDataUrl(file);
      }

      const record: StoredVaultRecord = {
        id,
        name: file.name,
        mimeType: file.type || `${kind}/*`,
        kind,
        size: file.size,
        modifiedAt: file.lastModified || Date.now(),
        addedAt: Date.now(),
        album: "HutaoTik Recent",
        durationMs: meta.durationMs,
        width: meta.width,
        height: meta.height,
        thumbnailDataUrl: meta.thumbnailDataUrl,
        blob: file,
      };

      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(VAULT_STORE_NAME, "readwrite");
        tx.objectStore(VAULT_STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("write failed"));
      });
    }

    // Prune oldest items beyond MAX_VAULT_ITEMS
    const allRecords = await new Promise<StoredVaultRecord[]>((resolve, reject) => {
      const tx = db.transaction(VAULT_STORE_NAME, "readonly");
      const req = tx.objectStore(VAULT_STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredVaultRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    if (allRecords.length > MAX_VAULT_ITEMS) {
      const toDelete = allRecords
        .sort((a, b) => b.addedAt - a.addedAt)
        .slice(MAX_VAULT_ITEMS);
      await new Promise<void>((resolve) => {
        const tx = db.transaction(VAULT_STORE_NAME, "readwrite");
        const store = tx.objectStore(VAULT_STORE_NAME);
        for (const rec of toDelete) {
          store.delete(rec.id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  } catch {
    /* ignore IndexedDB quota or private-mode failures */
  }
}

export async function loadRecentMediaVault(): Promise<HutaoMediaItem[]> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return [];
  try {
    const db = await openVaultDb();
    const records = await new Promise<StoredVaultRecord[]>((resolve, reject) => {
      const tx = db.transaction(VAULT_STORE_NAME, "readonly");
      const req = tx.objectStore(VAULT_STORE_NAME).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });

    return records
      .sort((a, b) => b.addedAt - a.addedAt)
      .map((rec) => {
        const file = new File([rec.blob], rec.name, {
          type: rec.mimeType,
          lastModified: rec.modifiedAt,
        });
        return {
          id: rec.id,
          name: rec.name,
          mimeType: rec.mimeType,
          kind: rec.kind,
          size: rec.size,
          modifiedAt: rec.modifiedAt,
          album: rec.album || "HutaoTik Recent",
          durationMs: rec.durationMs,
          width: rec.width,
          height: rec.height,
          source: "recent-vault" as const,
          thumbnailUrl: rec.thumbnailDataUrl,
          file,
        };
      });
  } catch {
    return [];
  }
}

export async function removeMediaFromVault(id: string): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(VAULT_STORE_NAME, "readwrite");
      tx.objectStore(VAULT_STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* ignore */
  }
}

export async function clearMediaVault(): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(VAULT_STORE_NAME, "readwrite");
      tx.objectStore(VAULT_STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* ignore */
  }
}

export function listNativeDeviceMedia(
  kind: "all" | HutaoMediaKind = "all",
  album = "",
  limit = 90,
  offset = 0,
): { items: HutaoMediaItem[]; albums: string[]; permissionGranted: boolean } {
  const bridge = getNativeMediaBridge();
  if (!bridge?.listDeviceMedia) {
    return { items: [], albums: [], permissionGranted: false };
  }
  try {
    const raw = bridge.listDeviceMedia(kind, album, limit, offset);
    const parsed = JSON.parse(raw) as {
      permissionGranted?: boolean;
      albums?: string[];
      items?: Array<{
        uri: string;
        name: string;
        mimeType: string;
        kind: HutaoMediaKind;
        size: number;
        modifiedAt: number;
        album: string;
        durationMs?: number;
        width?: number;
        height?: number;
      }>;
    };
    const items: HutaoMediaItem[] = Array.isArray(parsed.items)
      ? parsed.items.map((entry) => ({
          id: `native-${entry.uri}`,
          name: entry.name || "media",
          mimeType: entry.mimeType || `${entry.kind || "image"}/*`,
          kind: entry.kind || inferMediaKind(entry.mimeType, entry.name),
          size: Number(entry.size) || 0,
          modifiedAt: Number(entry.modifiedAt) || Date.now(),
          album: entry.album || "Gallery",
          durationMs: entry.durationMs,
          width: entry.width,
          height: entry.height,
          source: "android-gallery" as const,
          nativeUri: entry.uri,
        }))
      : [];
    return {
      items,
      albums: Array.isArray(parsed.albums) ? parsed.albums : [],
      permissionGranted: parsed.permissionGranted !== false,
    };
  } catch {
    return { items: [], albums: [], permissionGranted: false };
  }
}

export function loadNativeThumbnailDataUrl(nativeUri: string, sizePx = 220): string | null {
  const bridge = getNativeMediaBridge();
  if (!bridge?.getDeviceMediaThumbnail) return null;
  try {
    const result = bridge.getDeviceMediaThumbnail(nativeUri, sizePx);
    return result && result.startsWith("data:image/") ? result : null;
  } catch {
    return null;
  }
}

export function materializeNativeMediaFile(item: HutaoMediaItem): File | null {
  if (item.file) return item.file;
  const bridge = getNativeMediaBridge();
  if (!item.nativeUri || !bridge?.readDeviceMediaFile) return null;
  try {
    const raw = bridge.readDeviceMediaFile(item.nativeUri);
    const parsed = JSON.parse(raw) as {
      ok?: boolean;
      base64?: string;
      mimeType?: string;
      name?: string;
      error?: string;
    };
    if (!parsed.ok || !parsed.base64) return null;
    const binary = atob(parsed.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new File([bytes], parsed.name || item.name, {
      type: parsed.mimeType || item.mimeType,
      lastModified: item.modifiedAt || Date.now(),
    });
  } catch {
    return null;
  }
}

export function supportsWebDirectoryBrowser(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker ===
      "function"
  );
}

interface DirectoryHandleLike {
  name: string;
  values: () => AsyncIterable<{
    kind: "file" | "directory";
    name: string;
    getFile?: () => Promise<File>;
  }>;
}

export async function browseWebDirectoryMedia(
  accept?: string,
  maxItems = 80,
): Promise<{ folderName: string; items: HutaoMediaItem[] } | null> {
  if (!supportsWebDirectoryBrowser()) return null;
  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: { mode?: "read" }) => Promise<DirectoryHandleLike>;
      }
    ).showDirectoryPicker;
    const dirHandle = await picker({ mode: "read" });
    const items: HutaoMediaItem[] = [];
    for await (const entry of dirHandle.values()) {
      if (entry.kind !== "file" || !entry.getFile) continue;
      if (items.length >= maxItems) break;
      try {
        const file = await entry.getFile();
        const kind = inferMediaKind(file.type, file.name);
        if (!matchesAcceptFilter({ name: file.name, mimeType: file.type, kind }, accept)) {
          continue;
        }
        items.push({
          id: `folder-${dirHandle.name}-${file.name}-${file.size}-${file.lastModified}`,
          name: file.name,
          mimeType: file.type || `${kind}/*`,
          kind,
          size: file.size,
          modifiedAt: file.lastModified || Date.now(),
          album: dirHandle.name,
          source: "folder",
          thumbnailUrl: kind === "image" ? URL.createObjectURL(file) : undefined,
          file,
        });
      } catch {
        /* skip unreadable file */
      }
    }
    items.sort((a, b) => b.modifiedAt - a.modifiedAt);
    return { folderName: dirHandle.name, items };
  } catch {
    return null;
  }
}
