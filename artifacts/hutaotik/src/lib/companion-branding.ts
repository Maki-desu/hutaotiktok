import {
  isCompanionCharacterId,
  loadCompanionCharacter,
  type CompanionCharacterId,
} from "./companion-character";

export type ActiveCompanionCharacterId = Exclude<CompanionCharacterId, "off">;
export type CompanionBrandingKind = "banner" | "icon";

export interface CompanionBrandingAsset {
  id: string;
  label: string;
  src: string;
  isDefault: boolean;
  isCustom?: boolean;
}

export interface CompanionBrandingPack {
  banners: readonly CompanionBrandingAsset[];
  icons: readonly CompanionBrandingAsset[];
  defaultBannerId: string;
  defaultIconId: string;
}

export interface CustomCompanionBrandingEntry {
  banners: CompanionBrandingAsset[];
  icons: CompanionBrandingAsset[];
}

export type CustomCompanionBrandingMap = Partial<
  Record<ActiveCompanionCharacterId, CustomCompanionBrandingEntry>
>;

export interface CompanionCharacterBrandingSelection {
  bannerId?: string;
  iconId?: string;
}

export type CompanionBrandingSelections = Partial<
  Record<ActiveCompanionCharacterId, CompanionCharacterBrandingSelection>
>;

export interface EffectiveCompanionBranding {
  bannerSrc: string | null;
  iconSrc: string | null;
  bannerId: string | null;
  iconId: string | null;
}

interface StoredCustomCompanionAsset {
  id: string;
  characterId: ActiveCompanionCharacterId;
  kind: CompanionBrandingKind;
  label: string;
  src: string;
  createdAt: number;
}

export const DEFAULT_COMPANION_BRANDING_SYNC = true;
export const COMPANION_BRANDING_SYNC_STORAGE_KEY = "hutaotik-companion-branding-sync-v1";
export const COMPANION_BRANDING_SELECTIONS_STORAGE_KEY =
  "hutaotik-companion-branding-selections-v1";
export const COMPANION_BRANDING_CHANGED_EVENT = "hutaotik:companion-branding-changed";

const CUSTOM_DB_NAME = "hutaotik-companion-branding-v1";
const CUSTOM_STORE_NAME = "custom-assets";
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

let customDbPromise: Promise<IDBDatabase> | undefined;
let cachedCustomAssets: CustomCompanionBrandingMap = {};

function resolvePublicAssetPath(relPath: string): string {
  const rawBase =
    typeof import.meta !== "undefined" &&
    typeof import.meta.env !== "undefined" &&
    typeof import.meta.env.BASE_URL === "string"
      ? import.meta.env.BASE_URL
      : "/";
  const normalizedBase = rawBase.endsWith("/") ? rawBase : `${rawBase}/`;
  return `${normalizedBase}${relPath.replace(/^\/+/, "")}`;
}

function buildAssetList(
  characterId: ActiveCompanionCharacterId,
  kind: CompanionBrandingKind,
  count: number,
): readonly CompanionBrandingAsset[] {
  const prefix = kind === "banner" ? "Banner" : "Icon";
  return Array.from({ length: count }, (_, index) => {
    const number = index + 1;
    return {
      id: `${characterId}-${kind}-${number}`,
      label: `${prefix} ${number}`,
      src: resolvePublicAssetPath(`companion-branding/${characterId}/${kind}-${number}.jpg`),
      isDefault: index === 0,
    };
  });
}

function createPack(
  characterId: ActiveCompanionCharacterId,
  bannerCount: number,
  iconCount: number,
): CompanionBrandingPack {
  const banners = buildAssetList(characterId, "banner", bannerCount);
  const icons = buildAssetList(characterId, "icon", iconCount);
  return {
    banners,
    icons,
    defaultBannerId: banners[0].id,
    defaultIconId: icons[0].id,
  };
}

export const COMPANION_BRANDING_PACKS: Readonly<
  Record<ActiveCompanionCharacterId, CompanionBrandingPack>
> = {
  lily: createPack("lily", 5, 5),
  robin: createPack("robin", 6, 3),
  yangyang: createPack("yangyang", 3, 4),
  phrolova: createPack("phrolova", 11, 7),
  furina: createPack("furina", 6, 5),
  sandrone: createPack("sandrone", 4, 4),
  perlica: createPack("perlica", 6, 5),
  frieren: createPack("frieren", 5, 6),
  denia: createPack("denia", 6, 4),
  columbina: createPack("columbina", 5, 5),
  hutao: createPack("hutao", 10, 5),
  yaemiko: createPack("yaemiko", 5, 3),
  zibai: createPack("zibai", 9, 7),
  linnea: createPack("linnea", 8, 9),
  kurumi: createPack("kurumi", 7, 11),
  eula: createPack("eula", 9, 10),
  yoimiya: createPack("yoimiya", 9, 9),
  shorekeeper: createPack("shorekeeper", 10, 10),
  phoebe: createPack("phoebe", 10, 8),
  si: createPack("si", 9, 9),
  sigrika: createPack("sigrika", 8, 13),
  hiyuki: createPack("hiyuki", 9, 12),
  iroha: createPack("iroha", 8, 9),
  aemeath: createPack("aemeath", 12, 7),
  mornye: createPack("mornye", 11, 11),
  cyrene: createPack("cyrene", 8, 4),
  skirk: createPack("skirk", 12, 11),
  citlali: createPack("citlali", 11, 18),
  miyabi: createPack("miyabi", 12, 12),
};

export function isActiveCompanionCharacterId(
  value: unknown,
): value is ActiveCompanionCharacterId {
  return isCompanionCharacterId(value) && value !== "off";
}

export function isCustomCompanionAssetId(
  assetId: string,
  characterId: ActiveCompanionCharacterId,
  kind: CompanionBrandingKind,
): boolean {
  return assetId.startsWith(`custom-${characterId}-${kind}-`);
}

export function mergeCompanionBrandingPack(
  basePack: CompanionBrandingPack,
  customEntry?: CustomCompanionBrandingEntry,
): CompanionBrandingPack {
  const customBanners = customEntry?.banners ?? [];
  const customIcons = customEntry?.icons ?? [];
  if (customBanners.length === 0 && customIcons.length === 0) {
    return basePack;
  }
  return {
    banners: [...basePack.banners, ...customBanners],
    icons: [...basePack.icons, ...customIcons],
    defaultBannerId: basePack.defaultBannerId,
    defaultIconId: basePack.defaultIconId,
  };
}

export function getCompanionBrandingPack(
  id: string | null | undefined,
  customAssets?: CustomCompanionBrandingMap,
): CompanionBrandingPack | null {
  if (!isActiveCompanionCharacterId(id)) return null;
  const resolvedCustom = customAssets ?? cachedCustomAssets;
  return mergeCompanionBrandingPack(COMPANION_BRANDING_PACKS[id], resolvedCustom[id]);
}

function emitCompanionBrandingChanged(): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(new CustomEvent(COMPANION_BRANDING_CHANGED_EVENT));
  } catch {
    window.dispatchEvent(new Event(COMPANION_BRANDING_CHANGED_EVENT));
  }
}

export function loadCompanionBrandingSync(): boolean {
  try {
    const raw = localStorage.getItem(COMPANION_BRANDING_SYNC_STORAGE_KEY);
    if (raw === "false") return false;
    if (raw === "true") return true;
    return DEFAULT_COMPANION_BRANDING_SYNC;
  } catch {
    return DEFAULT_COMPANION_BRANDING_SYNC;
  }
}

export function saveCompanionBrandingSync(enabled: boolean): boolean {
  const normalized = Boolean(enabled);
  try {
    localStorage.setItem(COMPANION_BRANDING_SYNC_STORAGE_KEY, String(normalized));
  } catch {
    /* ignore storage quota errors */
  }
  emitCompanionBrandingChanged();
  return normalized;
}

export function loadCompanionBrandingSelections(
  customAssets?: CustomCompanionBrandingMap,
): CompanionBrandingSelections {
  try {
    const raw = localStorage.getItem(COMPANION_BRANDING_SELECTIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const sanitized: CompanionBrandingSelections = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!isActiveCompanionCharacterId(key)) continue;
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const record = value as Record<string, unknown>;
      const pack = getCompanionBrandingPack(key, customAssets)!;
      const entry: CompanionCharacterBrandingSelection = {};
      if (
        typeof record.bannerId === "string" &&
        (pack.banners.some((item) => item.id === record.bannerId) ||
          (customAssets === undefined &&
            isCustomCompanionAssetId(record.bannerId, key, "banner")))
      ) {
        entry.bannerId = record.bannerId;
      }
      if (
        typeof record.iconId === "string" &&
        (pack.icons.some((item) => item.id === record.iconId) ||
          (customAssets === undefined &&
            isCustomCompanionAssetId(record.iconId, key, "icon")))
      ) {
        entry.iconId = record.iconId;
      }
      if (entry.bannerId || entry.iconId) {
        sanitized[key] = entry;
      }
    }
    return sanitized;
  } catch {
    return {};
  }
}

export function saveCompanionBrandingSelection(
  characterId: ActiveCompanionCharacterId,
  kind: CompanionBrandingKind,
  assetId: string,
  customAssets?: CustomCompanionBrandingMap,
): CompanionBrandingSelections {
  const pack = getCompanionBrandingPack(characterId, customAssets)!;
  const validList = kind === "banner" ? pack.banners : pack.icons;
  const resolvedId = validList.some((item) => item.id === assetId)
    ? assetId
    : kind === "banner"
      ? pack.defaultBannerId
      : pack.defaultIconId;

  const current = loadCompanionBrandingSelections(customAssets);
  const next: CompanionBrandingSelections = {
    ...current,
    [characterId]: {
      ...current[characterId],
      [kind === "banner" ? "bannerId" : "iconId"]: resolvedId,
    },
  };

  try {
    localStorage.setItem(COMPANION_BRANDING_SELECTIONS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage quota errors */
  }
  emitCompanionBrandingChanged();
  return next;
}

export function getSelectedCompanionAsset(
  characterId: ActiveCompanionCharacterId,
  kind: CompanionBrandingKind,
  selections?: CompanionBrandingSelections,
  customAssets?: CustomCompanionBrandingMap,
): CompanionBrandingAsset {
  const pack = getCompanionBrandingPack(characterId, customAssets)!;
  const currentSelections = selections ?? loadCompanionBrandingSelections(customAssets);
  const chosenId =
    kind === "banner"
      ? currentSelections[characterId]?.bannerId
      : currentSelections[characterId]?.iconId;
  const list = kind === "banner" ? pack.banners : pack.icons;
  return list.find((item) => item.id === chosenId) ?? list[0];
}

export function resolveEffectiveCompanionBranding(
  characterId?: CompanionCharacterId,
  syncEnabled?: boolean,
  selections?: CompanionBrandingSelections,
  customAssets?: CustomCompanionBrandingMap,
): EffectiveCompanionBranding {
  const effectiveSync = syncEnabled ?? loadCompanionBrandingSync();
  const effectiveChar = characterId ?? loadCompanionCharacter();
  if (!effectiveSync || !isActiveCompanionCharacterId(effectiveChar)) {
    return {
      bannerSrc: null,
      iconSrc: null,
      bannerId: null,
      iconId: null,
    };
  }
  const activeBanner = getSelectedCompanionAsset(
    effectiveChar,
    "banner",
    selections,
    customAssets,
  );
  const activeIcon = getSelectedCompanionAsset(
    effectiveChar,
    "icon",
    selections,
    customAssets,
  );
  return {
    bannerSrc: activeBanner.src,
    iconSrc: activeIcon.src,
    bannerId: activeBanner.id,
    iconId: activeIcon.id,
  };
}

export function onCompanionBrandingChanged(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  const handler = () => listener();
  window.addEventListener(COMPANION_BRANDING_CHANGED_EVENT, handler);
  return () => window.removeEventListener(COMPANION_BRANDING_CHANGED_EVENT, handler);
}

// ---------------------------------------------------------------------------
// Per-character user-uploaded custom banners (16:9) & icons (1:1) in IndexedDB
// ---------------------------------------------------------------------------

function openCustomDatabase(): Promise<IDBDatabase> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.reject(new Error("Custom image storage is unavailable in this browser."));
  }
  if (!customDbPromise) {
    customDbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(CUSTOM_DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(CUSTOM_STORE_NAME)) {
          request.result.createObjectStore(CUSTOM_STORE_NAME, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error ?? new Error("Could not open custom companion storage."));
      request.onblocked = () =>
        reject(new Error("Custom companion storage is blocked by another open tab."));
    });
  }
  return customDbPromise;
}

function buildCustomAssetMap(
  records: readonly StoredCustomCompanionAsset[],
): CustomCompanionBrandingMap {
  const sorted = [...records].sort((a, b) => a.createdAt - b.createdAt);
  const map: CustomCompanionBrandingMap = {};
  for (const record of sorted) {
    if (!isActiveCompanionCharacterId(record.characterId)) continue;
    if (record.kind !== "banner" && record.kind !== "icon") continue;
    if (typeof record.src !== "string" || !record.src) continue;
    const entry = map[record.characterId] ?? { banners: [], icons: [] };
    const asset: CompanionBrandingAsset = {
      id: record.id,
      label: record.label,
      src: record.src,
      isDefault: false,
      isCustom: true,
    };
    if (record.kind === "banner") {
      entry.banners.push(asset);
    } else {
      entry.icons.push(asset);
    }
    map[record.characterId] = entry;
  }
  return map;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read this image."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read this image."));
    reader.readAsDataURL(file);
  });
}

async function prepareCustomCompanionImageDataUrl(
  file: File,
  kind: CompanionBrandingKind,
): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error("Choose a PNG, JPG, WebP, or GIF image.");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Choose an image smaller than 8 MB.");
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  // Preserve animated GIFs directly without flattening to static canvas frame
  if (file.type === "image/gif" || typeof document === "undefined") {
    return rawDataUrl;
  }

  const maxDim = kind === "banner" ? 1280 : 512;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode this image."));
      el.src = rawDataUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) return rawDataUrl;

    const scale = Math.min(1, maxDim / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    if (scale === 1 && file.size <= 350 * 1024) {
      return rawDataUrl;
    }

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return rawDataUrl;
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const outputMime = file.type === "image/png" ? "image/png" : "image/jpeg";
    const encoded = canvas.toDataURL(outputMime, outputMime === "image/jpeg" ? 0.88 : undefined);
    return encoded.length > 0 && encoded.length < rawDataUrl.length * 1.15 ? encoded : rawDataUrl;
  } catch {
    return rawDataUrl;
  }
}

export function getCachedCustomCompanionBrandingAssets(): CustomCompanionBrandingMap {
  return cachedCustomAssets;
}

export async function loadCustomCompanionBrandingAssets(): Promise<CustomCompanionBrandingMap> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return cachedCustomAssets;
  }
  try {
    const db = await openCustomDatabase();
    const records = await new Promise<StoredCustomCompanionAsset[]>((resolve, reject) => {
      const tx = db.transaction(CUSTOM_STORE_NAME, "readonly");
      const store = tx.objectStore(CUSTOM_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () =>
        resolve(Array.isArray(req.result) ? (req.result as StoredCustomCompanionAsset[]) : []);
      req.onerror = () =>
        reject(req.error ?? new Error("Could not load custom companion images."));
    });
    cachedCustomAssets = buildCustomAssetMap(records);
    return cachedCustomAssets;
  } catch {
    return cachedCustomAssets;
  }
}

export async function addCustomCompanionBrandingAsset(
  characterId: ActiveCompanionCharacterId,
  kind: CompanionBrandingKind,
  file: File,
): Promise<{
  asset: CompanionBrandingAsset;
  customAssets: CustomCompanionBrandingMap;
  selections: CompanionBrandingSelections;
}> {
  const src = await prepareCustomCompanionImageDataUrl(file, kind);
  const db = await openCustomDatabase();
  const existing = cachedCustomAssets[characterId];
  const nextIndex = (kind === "banner" ? existing?.banners.length : existing?.icons.length) ?? 0;
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const id = `custom-${characterId}-${kind}-${suffix}`;
  const label = `Custom ${kind === "banner" ? "Banner" : "Icon"} ${nextIndex + 1}`;
  const record: StoredCustomCompanionAsset = {
    id,
    characterId,
    kind,
    label,
    src,
    createdAt: Date.now(),
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(CUSTOM_STORE_NAME, "readwrite");
    const store = tx.objectStore(CUSTOM_STORE_NAME);
    const req = store.put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error("Could not save custom image."));
  });

  const customAssets = await loadCustomCompanionBrandingAssets();
  if (!loadCompanionBrandingSync()) {
    saveCompanionBrandingSync(true);
  }
  const selections = saveCompanionBrandingSelection(characterId, kind, id, customAssets);
  const asset: CompanionBrandingAsset = {
    id,
    label,
    src,
    isDefault: false,
    isCustom: true,
  };
  return { asset, customAssets, selections };
}

export async function removeCustomCompanionBrandingAsset(
  characterId: ActiveCompanionCharacterId,
  kind: CompanionBrandingKind,
  assetId: string,
): Promise<{
  customAssets: CustomCompanionBrandingMap;
  selections: CompanionBrandingSelections;
}> {
  const db = await openCustomDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(CUSTOM_STORE_NAME, "readwrite");
    const store = tx.objectStore(CUSTOM_STORE_NAME);
    const req = store.delete(assetId);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error("Could not remove custom image."));
  });

  const customAssets = await loadCustomCompanionBrandingAssets();
  const currentSelections = loadCompanionBrandingSelections(customAssets);
  const selectedId =
    kind === "banner"
      ? currentSelections[characterId]?.bannerId
      : currentSelections[characterId]?.iconId;

  let nextSelections = currentSelections;
  if (!selectedId || selectedId === assetId) {
    const basePack = COMPANION_BRANDING_PACKS[characterId];
    const fallbackId = kind === "banner" ? basePack.defaultBannerId : basePack.defaultIconId;
    nextSelections = saveCompanionBrandingSelection(
      characterId,
      kind,
      fallbackId,
      customAssets,
    );
  } else {
    emitCompanionBrandingChanged();
  }

  return { customAssets, selections: nextSelections };
}
