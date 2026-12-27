import { getLocalHistory, removeLocalHistoryRecord, type LocalHistoryRecord } from "./local-history";
import { getStoredFolderName } from "./download-folder";

export interface DownloadedFileEntry {
  id: string;
  filename: string;
  title: string;
  folderName: string;
  subfolderName?: string;
  platform?: LocalHistoryRecord["platform"];
  quality?: string;
  sizeBytes?: number;
  modifiedAt: number;
  source: "android-fs" | "pc-fs" | "local-record";
  nativeUri?: string;
  fullPath?: string;
  historyRecord?: LocalHistoryRecord;
}

interface NativeDownloadsBridge {
  listDownloadedFiles?: (folderName: string) => string;
  deleteDownloadedFile?: (filenameOrPath: string, folderName: string) => string;
}

function getDownloadsBridge(): NativeDownloadsBridge | null {
  if (typeof window === "undefined") return null;
  return (
    (window as Window & { AndroidStorageBridge?: NativeDownloadsBridge })
      .AndroidStorageBridge ?? null
  );
}

export function supportsNativeFileDeletion(): boolean {
  const bridge = getDownloadsBridge();
  return Boolean(bridge?.deleteDownloadedFile);
}

export async function listDownloadedFiles(): Promise<DownloadedFileEntry[]> {
  const baseFolder = getStoredFolderName() || "Taotik Downloads";
  const entries: DownloadedFileEntry[] = [];
  const seenKeys = new Set<string>();
  const bridge = getDownloadsBridge();

  if (bridge?.listDownloadedFiles) {
    try {
      const raw = await Promise.resolve(bridge.listDownloadedFiles(baseFolder));
      const parsed = JSON.parse(raw) as {
        source?: "android-fs" | "pc-fs";
        files?: Array<{
          id?: string;
          filename?: string;
          name?: string;
          folderName?: string;
          subfolderName?: string;
          sizeBytes?: number;
          size?: number;
          modifiedAt?: number;
          uri?: string;
          fullPath?: string;
        }>;
      };
      if (Array.isArray(parsed.files)) {
        for (const f of parsed.files) {
          const filename = (f.filename || f.name || "").trim();
          if (!filename) continue;
          const folder = (f.folderName || baseFolder).trim();
          const key = `${folder.toLowerCase()}::${filename.toLowerCase()}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          entries.push({
            id: f.id || `fs_${key}`,
            filename,
            title: filename.replace(/\.[^/.]+$/, ""),
            folderName: folder,
            subfolderName: f.subfolderName,
            sizeBytes: Number(f.sizeBytes ?? f.size) || undefined,
            modifiedAt: Number(f.modifiedAt) || Date.now(),
            source: parsed.source || "android-fs",
            nativeUri: f.uri,
            fullPath: f.fullPath,
          });
        }
      }
    } catch {
      /* fall through to local records */
    }
  }

  const history = getLocalHistory();
  for (const record of history) {
    const filename =
      record.filename?.trim() ||
      `${(record.title || "taotik-media").replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").trim().slice(0, 64)}`;
    const folder = record.folderName || baseFolder;
    const key = `${folder.toLowerCase()}::${filename.toLowerCase()}`;
    if (seenKeys.has(key)) {
      const match = entries.find(
        (e) =>
          e.folderName.toLowerCase() === folder.toLowerCase() &&
          e.filename.toLowerCase() === filename.toLowerCase(),
      );
      if (match) {
        match.historyRecord = record;
        match.platform = record.platform;
        match.quality = record.quality;
        match.title = record.title || match.title;
        if (!match.subfolderName && record.subfolderName) {
          match.subfolderName = record.subfolderName;
        }
      }
      continue;
    }
    seenKeys.add(key);
    entries.push({
      id: `rec_${record.id}`,
      filename,
      title: record.title || filename,
      folderName: folder,
      subfolderName: record.subfolderName,
      platform: record.platform,
      quality: record.quality,
      sizeBytes: record.sizeBytes,
      modifiedAt: Date.parse(record.downloadedAt) || Date.now(),
      source: "local-record",
      historyRecord: record,
    });
  }

  return entries.sort((a, b) => b.modifiedAt - a.modifiedAt);
}

export async function deleteDownloadedFileEntry(
  entry: DownloadedFileEntry,
): Promise<{ deletedFromDisk: boolean; removedRecord: boolean; message: string }> {
  let deletedFromDisk = false;
  let removedRecord = false;
  const bridge = getDownloadsBridge();

  if (bridge?.deleteDownloadedFile && entry.source !== "local-record") {
    try {
      const target = entry.nativeUri || entry.fullPath || entry.filename;
      const raw = await Promise.resolve(bridge.deleteDownloadedFile(target, entry.folderName));
      const parsed = JSON.parse(raw) as { ok?: boolean; error?: string };
      if (parsed.ok) {
        deletedFromDisk = true;
      }
    } catch {
      /* ignore native error and still allow removing record */
    }
  } else if (bridge?.deleteDownloadedFile && entry.filename) {
    try {
      const raw = await Promise.resolve(
        bridge.deleteDownloadedFile(entry.filename, entry.folderName),
      );
      const parsed = JSON.parse(raw) as { ok?: boolean };
      if (parsed.ok) {
        deletedFromDisk = true;
      }
    } catch {
      /* ignore */
    }
  }

  if (entry.historyRecord?.id) {
    removeLocalHistoryRecord(entry.historyRecord.id);
    removedRecord = true;
  }

  if (deletedFromDisk) {
    return {
      deletedFromDisk: true,
      removedRecord,
      message: `Deleted ${entry.filename} from device storage.`,
    };
  }
  return {
    deletedFromDisk: false,
    removedRecord,
    message: removedRecord
      ? `Removed ${entry.filename} from Taotik Downloads list.`
      : `Could not delete ${entry.filename} from device storage.`,
  };
}
