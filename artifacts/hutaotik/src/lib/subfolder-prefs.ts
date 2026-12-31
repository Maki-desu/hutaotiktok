import { sanitizeFolderSegment } from "./download-folder";

export type SubfolderPlatformId =
  | "all"
  | "tiktok"
  | "twitter"
  | "youtube"
  | "instagram"
  | "facebook"
  | "pinterest"
  | "reddit"
  | "threads"
  | "spotify"
  | "terabox";

export interface SubfolderRule {
  id: string;
  platform: SubfolderPlatformId;
  name: string;
  folderPath: string;
  treeUri?: string;
  createdAt: string;
}

export const SUBFOLDER_PLATFORM_OPTIONS: ReadonlyArray<{
  id: SubfolderPlatformId;
  label: string;
}> = [
  { id: "all", label: "All Platforms" },
  { id: "twitter", label: "X / Twitter" },
  { id: "tiktok", label: "TikTok" },
  { id: "youtube", label: "YouTube" },
  { id: "instagram", label: "Instagram" },
  { id: "facebook", label: "Facebook" },
  { id: "pinterest", label: "Pinterest" },
  { id: "reddit", label: "Reddit" },
  { id: "threads", label: "Threads" },
  { id: "spotify", label: "Spotify" },
  { id: "terabox", label: "TeraBox" },
];

export const SUBFOLDER_PREFS_STORAGE_KEY = "taotik-subfolder-rules-v1";
export const SUBFOLDER_PREFS_CHANGED_EVENT = "taotik:subfolder-rules-changed";

function notifySubfolderRulesChanged(rules: SubfolderRule[]): void {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(
        new CustomEvent(SUBFOLDER_PREFS_CHANGED_EVENT, { detail: rules }),
      );
    } catch {
      /* ignore */
    }
  }
}

export function normalizeSubfolderName(raw: string): string {
  return sanitizeFolderSegment(raw, "").trim();
}

export function normalizeSubfolderPath(rawPath: string | null | undefined, fallbackName: string): string {
  const cleaned = (rawPath ?? "")
    .replace(/\0/g, "")
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/\.\.\//g, "")
    .trim()
    .slice(0, 180);
  if (cleaned) return cleaned;
  return fallbackName;
}

export function loadSubfolderRules(): SubfolderRule[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(SUBFOLDER_PREFS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SubfolderRule =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as SubfolderRule).id === "string" &&
          typeof (item as SubfolderRule).name === "string" &&
          typeof (item as SubfolderRule).platform === "string",
      )
      .map((item) => ({
        id: item.id,
        platform: item.platform,
        name: normalizeSubfolderName(item.name) || item.name.trim(),
        folderPath: normalizeSubfolderPath(item.folderPath, item.name.trim()),
        ...(typeof item.treeUri === "string" && item.treeUri.trim()
          ? { treeUri: item.treeUri.trim() }
          : {}),
        createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

function persistSubfolderRules(rules: SubfolderRule[]): SubfolderRule[] {
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(SUBFOLDER_PREFS_STORAGE_KEY, JSON.stringify(rules));
    } catch {
      /* ignore */
    }
  }
  notifySubfolderRulesChanged(rules);
  return rules;
}

export function addSubfolderRule(input: {
  platform: SubfolderPlatformId;
  name: string;
  folderPath?: string;
  treeUri?: string;
}): SubfolderRule[] {
  const cleanName = normalizeSubfolderName(input.name);
  if (!cleanName) {
    throw new Error("Please choose an existing folder.");
  }
  const existing = loadSubfolderRules();
  const duplicate = existing.find(
    (r) => r.platform === input.platform && r.name.toLowerCase() === cleanName.toLowerCase(),
  );
  if (duplicate) {
    throw new Error(`"${cleanName}" is already added for this platform.`);
  }
  const cleanUri = input.treeUri?.trim() || undefined;
  const nextRule: SubfolderRule = {
    id: `sf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    platform: input.platform,
    name: cleanName,
    folderPath: normalizeSubfolderPath(input.folderPath, cleanName),
    ...(cleanUri ? { treeUri: cleanUri } : {}),
    createdAt: new Date().toISOString(),
  };
  return persistSubfolderRules([...existing, nextRule]);
}

export function updateSubfolderRule(
  id: string,
  patch: Partial<Pick<SubfolderRule, "name" | "platform" | "folderPath">>,
): SubfolderRule[] {
  const existing = loadSubfolderRules();
  const updated = existing.map((rule) => {
    if (rule.id !== id) return rule;
    const nextName =
      patch.name !== undefined ? normalizeSubfolderName(patch.name) || rule.name : rule.name;
    const nextPath =
      patch.folderPath !== undefined
        ? normalizeSubfolderPath(patch.folderPath, nextName)
        : rule.folderPath;
    return {
      ...rule,
      platform: patch.platform ?? rule.platform,
      name: nextName,
      folderPath: nextPath,
    };
  });
  return persistSubfolderRules(updated);
}

export function removeSubfolderRule(id: string): SubfolderRule[] {
  const updated = loadSubfolderRules().filter((r) => r.id !== id);
  return persistSubfolderRules(updated);
}

export function onSubfolderRulesChanged(
  listener: (rules: SubfolderRule[]) => void,
): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  const handler = (event: Event) => {
    const custom = event as CustomEvent<SubfolderRule[]>;
    listener(Array.isArray(custom.detail) ? custom.detail : loadSubfolderRules());
  };
  window.addEventListener(SUBFOLDER_PREFS_CHANGED_EVENT, handler);
  return () => window.removeEventListener(SUBFOLDER_PREFS_CHANGED_EVENT, handler);
}

export function getSubfoldersForPlatform(
  platform: SubfolderPlatformId,
  rules?: ReadonlyArray<SubfolderRule>,
): SubfolderRule[] {
  const source = rules ?? loadSubfolderRules();
  return source.filter((r) => r.platform === platform || r.platform === "all");
}

export function resolveSaveFolderWithSubfolder(
  baseFolder: string | null | undefined,
  subfolder: SubfolderRule | null | undefined,
): string {
  const cleanBase = sanitizeFolderSegment(baseFolder || "Taotik Downloads", "Taotik Downloads");
  if (!subfolder) return cleanBase;
  const subName = normalizeSubfolderName(subfolder.name);
  if (!subName) return cleanBase;
  // If user configured a nested relative path (not absolute OS path), keep it inside base folder cleanly
  if (subfolder.folderPath && subfolder.folderPath !== subName) {
    const segments = subfolder.folderPath
      .split("/")
      .map((s) => normalizeSubfolderName(s))
      .filter(Boolean);
    if (segments.length > 0) {
      return `${cleanBase}/${segments.join("/")}`;
    }
  }
  return `${cleanBase}/${subName}`;
}
