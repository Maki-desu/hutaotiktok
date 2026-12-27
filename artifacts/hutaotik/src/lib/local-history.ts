export interface LocalHistoryRecord {
  id: string;
  title: string;
  author: string;
  authorUsername: string;
  thumbnail: string | null;
  quality: string;
  sourceUrl: string;
  downloadUrl?: string | null;
  platform:
    | "tiktok"
    | "youtube"
    | "spotify"
    | "facebook"
    | "twitter"
    | "pinterest"
    | "instagram"
    | "reddit"
    | "threads"
    | "terabox";
  downloadedAt: string;
  filename?: string;
  folderName?: string;
  subfolderName?: string;
  sizeBytes?: number;
}

export const LOCAL_HISTORY_KEY = "hutaotik_local_history";
const HISTORY_CHANGED_EVENT = "hutaotik:history-changed";

function notifyHistoryChanged(): void {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new Event(HISTORY_CHANGED_EVENT));
  }
}

export function onLocalHistoryChanged(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(HISTORY_CHANGED_EVENT, listener);
  return () => window.removeEventListener(HISTORY_CHANGED_EVENT, listener);
}

export function getLocalHistory(): LocalHistoryRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalHistoryRecord[]) : [];
  } catch {
    return [];
  }
}

export function getLocalHistoryBytes(): number {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
    if (!raw) return 0;
    return typeof TextEncoder !== "undefined" ? new TextEncoder().encode(raw).length : raw.length * 2;
  } catch {
    return 0;
  }
}

export function saveLocalHistoryRecord(
  record: Omit<LocalHistoryRecord, "id" | "downloadedAt">,
): LocalHistoryRecord {
  const history = getLocalHistory();
  const newRecord: LocalHistoryRecord = {
    ...record,
    id: String(Date.now()) + "_" + Math.random().toString(36).substring(2, 7),
    downloadedAt: new Date().toISOString(),
  };

  // Prepend new record & deduplicate by sourceUrl + quality
  const updated = [
    newRecord,
    ...history.filter(
      (r) => !(r.sourceUrl === record.sourceUrl && r.quality === record.quality),
    ),
  ].slice(0, 100);

  try {
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(updated));
    notifyHistoryChanged();
  } catch {
    /* ignore storage full */
  }

  return newRecord;
}

export function removeLocalHistoryRecord(id: string): LocalHistoryRecord[] {
  const updated = getLocalHistory().filter((r) => r.id !== id);
  try {
    if (updated.length === 0) {
      localStorage.removeItem(LOCAL_HISTORY_KEY);
    } else {
      localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(updated));
    }
    notifyHistoryChanged();
  } catch {
    /* ignore */
  }
  return updated;
}

export function clearLocalHistory(): void {
  try {
    localStorage.removeItem(LOCAL_HISTORY_KEY);
    notifyHistoryChanged();
  } catch {
    /* ignore */
  }
}

export type HistorySortMode = "newest" | "oldest" | "platform";

export function filterAndSortHistoryRecords(
  records: LocalHistoryRecord[],
  options: {
    platform?: "all" | LocalHistoryRecord["platform"];
    query?: string;
    sort?: HistorySortMode;
  } = {},
): LocalHistoryRecord[] {
  const platform = options.platform ?? "all";
  const normalizedQuery = (options.query ?? "").trim().toLowerCase();
  const sort = options.sort ?? "newest";

  const filtered = records.filter((record) => {
    if (platform !== "all" && record.platform !== platform) return false;
    if (!normalizedQuery) return true;
    const haystack = [
      record.title,
      record.author,
      record.authorUsername,
      record.quality,
      record.platform,
      record.sourceUrl,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  const sorted = [...filtered];
  if (sort === "oldest") {
    sorted.sort((a, b) => {
      const ta = Date.parse(a.downloadedAt) || 0;
      const tb = Date.parse(b.downloadedAt) || 0;
      return ta - tb;
    });
  } else if (sort === "platform") {
    sorted.sort((a, b) => {
      const cmp = a.platform.localeCompare(b.platform);
      if (cmp !== 0) return cmp;
      const ta = Date.parse(a.downloadedAt) || 0;
      const tb = Date.parse(b.downloadedAt) || 0;
      return tb - ta;
    });
  } else {
    sorted.sort((a, b) => {
      const ta = Date.parse(a.downloadedAt) || 0;
      const tb = Date.parse(b.downloadedAt) || 0;
      return tb - ta;
    });
  }

  return sorted;
}
