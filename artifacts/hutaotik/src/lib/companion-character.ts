import type { ThemeCustomization } from "./theme-customization";

export const COMPANION_CHARACTER_IDS = [
  "lily",
  "robin",
  "yangyang",
  "phrolova",
  "furina",
  "sandrone",
  "perlica",
  "frieren",
  "denia",
  "columbina",
  "hutao",
  "yaemiko",
  "zibai",
  "linnea",
  "kurumi",
  "eula",
  "yoimiya",
  "shorekeeper",
  "phoebe",
  "si",
  "sigrika",
  "hiyuki",
  "iroha",
  "aemeath",
  "mornye",
  "cyrene",
  "skirk",
  "citlali",
  "miyabi",
  "off",
] as const;

export type CompanionCharacterId = (typeof COMPANION_CHARACTER_IDS)[number];

export const COMPANION_CATEGORIES = [
  "genshin",
  "wuwa",
  "hsr",
  "endfield",
  "zzz",
  "anime",
] as const;

export type CompanionCategoryId = (typeof COMPANION_CATEGORIES)[number];

export interface CompanionCategoryMeta {
  id: CompanionCategoryId;
  label: string;
  shortLabel: string;
}

export const COMPANION_CATEGORY_OPTIONS: readonly CompanionCategoryMeta[] = [
  { id: "genshin", label: "Genshin Impact", shortLabel: "Genshin" },
  { id: "wuwa", label: "Wuthering Waves", shortLabel: "WuWa" },
  { id: "hsr", label: "Honkai: Star Rail", shortLabel: "HSR" },
  { id: "endfield", label: "Arknights: Endfield", shortLabel: "Endfield" },
  { id: "zzz", label: "Zenless Zone Zero", shortLabel: "ZZZ" },
  { id: "anime", label: "Anime", shortLabel: "Anime" },
] as const;

export const COMPANION_POSES = ["peek", "curious", "blush", "thinking", "bell"] as const;

export type CompanionPose = (typeof COMPANION_POSES)[number];

export interface CompanionPoseAsset {
  pose: CompanionPose;
  label: string;
  gifPath: string;
  staticPath: string;
}

export interface CompanionCharacterMeta {
  id: CompanionCharacterId;
  name: string;
  category: CompanionCategoryId | null;
  gifPath: string | null;
  staticPath: string | null;
  poses: Record<CompanionPose, CompanionPoseAsset> | null;
  /** Signature accent swatch shown in Settings */
  swatchColor: string | null;
  /** Companion-matched app theme applied when companion theme sync is enabled */
  theme: ThemeCustomization | null;
}

export const DEFAULT_COMPANION_CHARACTER: CompanionCharacterId = "hutao";
export const COMPANION_STORAGE_KEY = "hutaotik-companion-character-v1";
export const COMPANION_CHANGED_EVENT = "hutaotik:companion-character-changed";

export const DEFAULT_COMPANION_THEME_SYNC = true;
export const COMPANION_THEME_SYNC_STORAGE_KEY = "hutaotik-companion-theme-sync-v1";

const POSE_LABELS: Record<CompanionPose, string> = {
  peek: "Peek",
  curious: "Curious",
  blush: "Blush",
  thinking: "Thinking",
  bell: "Bell",
};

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

function buildPoseMap(id: Exclude<CompanionCharacterId, "off">): Record<CompanionPose, CompanionPoseAsset> {
  return {
    peek: {
      pose: "peek",
      label: POSE_LABELS.peek,
      gifPath: resolvePublicAssetPath(`companions/${id}-peek.gif`),
      staticPath: resolvePublicAssetPath(`companions/${id}-peek-static.png`),
    },
    curious: {
      pose: "curious",
      label: POSE_LABELS.curious,
      gifPath: resolvePublicAssetPath(`companions/${id}-curious.gif`),
      staticPath: resolvePublicAssetPath(`companions/${id}-curious-static.png`),
    },
    blush: {
      pose: "blush",
      label: POSE_LABELS.blush,
      gifPath: resolvePublicAssetPath(`companions/${id}-blush.gif`),
      staticPath: resolvePublicAssetPath(`companions/${id}-blush-static.png`),
    },
    thinking: {
      pose: "thinking",
      label: POSE_LABELS.thinking,
      gifPath: resolvePublicAssetPath(`companions/${id}-thinking.gif`),
      staticPath: resolvePublicAssetPath(`companions/${id}-thinking-static.png`),
    },
    bell: {
      pose: "bell",
      label: POSE_LABELS.bell,
      gifPath: resolvePublicAssetPath(`companions/${id}-bell.gif`),
      staticPath: resolvePublicAssetPath(`companions/${id}-bell-static.png`),
    },
  };
}

function createCharacterOption(
  id: Exclude<CompanionCharacterId, "off">,
  name: string,
  category: CompanionCategoryId,
  theme: ThemeCustomization,
): CompanionCharacterMeta {
  const poses = buildPoseMap(id);
  return {
    id,
    name,
    category,
    gifPath: poses.peek.gifPath,
    staticPath: poses.peek.staticPath,
    poses,
    swatchColor: theme.accent,
    theme,
  };
}

export const COMPANION_CHARACTER_OPTIONS: readonly CompanionCharacterMeta[] = [
  createCharacterOption("lily", "Lily", "wuwa", {
    accent: "#a78bfa",
    background: "#0d0b14",
    gradientEnabled: true,
    gradientEnd: "#1e1633",
  }),
  createCharacterOption("robin", "Robin", "hsr", {
    accent: "#818cf8",
    background: "#0b0d17",
    gradientEnabled: true,
    gradientEnd: "#1c203d",
  }),
  createCharacterOption("yangyang", "Yangyang", "wuwa", {
    accent: "#38bdf8",
    background: "#08111a",
    gradientEnabled: true,
    gradientEnd: "#102a42",
  }),
  createCharacterOption("phrolova", "Phrolova", "wuwa", {
    accent: "#e11d48",
    background: "#14080b",
    gradientEnabled: true,
    gradientEnd: "#2d0e17",
  }),
  createCharacterOption("furina", "Furina", "genshin", {
    accent: "#2563eb",
    background: "#070c19",
    gradientEnabled: true,
    gradientEnd: "#10204a",
  }),
  createCharacterOption("sandrone", "Sandrone", "genshin", {
    accent: "#c98a5b",
    background: "#140f0c",
    gradientEnabled: true,
    gradientEnd: "#2d1e16",
  }),
  createCharacterOption("perlica", "Perlica", "endfield", {
    accent: "#facc15",
    background: "#12110a",
    gradientEnabled: true,
    gradientEnd: "#2b2610",
  }),
  createCharacterOption("frieren", "Frieren", "anime", {
    accent: "#e2e8f0",
    background: "#0f1116",
    gradientEnabled: true,
    gradientEnd: "#232936",
  }),
  createCharacterOption("denia", "Denia", "wuwa", {
    accent: "#f472b6",
    background: "#140b12",
    gradientEnabled: true,
    gradientEnd: "#2b1528",
  }),
  createCharacterOption("columbina", "Columbina", "genshin", {
    accent: "#d946ef",
    background: "#130916",
    gradientEnabled: true,
    gradientEnd: "#2b1233",
  }),
  createCharacterOption("hutao", "Hu Tao", "genshin", {
    accent: "#f97316",
    background: "#0a0a0a",
    gradientEnabled: false,
    gradientEnd: "#7c2d12",
  }),
  createCharacterOption("yaemiko", "Yae Miko", "genshin", {
    accent: "#fb7185",
    background: "#160a14",
    gradientEnabled: true,
    gradientEnd: "#33122c",
  }),
  createCharacterOption("zibai", "Zibai", "genshin", {
    accent: "#34d399",
    background: "#081410",
    gradientEnabled: true,
    gradientEnd: "#123026",
  }),
  createCharacterOption("linnea", "Linnea", "genshin", {
    accent: "#fda4af",
    background: "#160c0f",
    gradientEnabled: true,
    gradientEnd: "#321821",
  }),
  createCharacterOption("kurumi", "Kurumi", "anime", {
    accent: "#dc2626",
    background: "#120608",
    gradientEnabled: true,
    gradientEnd: "#2e0a10",
  }),
  createCharacterOption("eula", "Eula", "genshin", {
    accent: "#67e8f9",
    background: "#07111c",
    gradientEnabled: true,
    gradientEnd: "#102842",
  }),
  createCharacterOption("yoimiya", "Yoimiya", "genshin", {
    accent: "#fb923c",
    background: "#1a0d08",
    gradientEnabled: true,
    gradientEnd: "#35180d",
  }),
  createCharacterOption("shorekeeper", "Shorekeeper", "wuwa", {
    accent: "#60a5fa",
    background: "#060b18",
    gradientEnabled: true,
    gradientEnd: "#0f1e3d",
  }),
  createCharacterOption("phoebe", "Phoebe", "wuwa", {
    accent: "#fbbf24",
    background: "#080d1a",
    gradientEnabled: true,
    gradientEnd: "#152347",
  }),
  createCharacterOption("si", "Si", "endfield", {
    accent: "#4ade80",
    background: "#07140d",
    gradientEnabled: true,
    gradientEnd: "#102e1f",
  }),
  createCharacterOption("sigrika", "Sigrika", "wuwa", {
    accent: "#f59e0b",
    background: "#120d1a",
    gradientEnabled: true,
    gradientEnd: "#26183b",
  }),
  createCharacterOption("hiyuki", "Hiyuki", "wuwa", {
    accent: "#f43f5e",
    background: "#0b0e16",
    gradientEnabled: true,
    gradientEnd: "#28101c",
  }),
  createCharacterOption("iroha", "Iroha", "anime", {
    accent: "#2dd4bf",
    background: "#090c18",
    gradientEnabled: true,
    gradientEnd: "#171c3a",
  }),
  createCharacterOption("aemeath", "Aemeath", "wuwa", {
    accent: "#ec4899",
    background: "#110a1a",
    gradientEnabled: true,
    gradientEnd: "#1e1638",
  }),
  createCharacterOption("mornye", "Mornye", "wuwa", {
    accent: "#a5b4fc",
    background: "#080b1a",
    gradientEnabled: true,
    gradientEnd: "#161e40",
  }),
  createCharacterOption("cyrene", "Cyrene", "hsr", {
    accent: "#e879f9",
    background: "#12081c",
    gradientEnabled: true,
    gradientEnd: "#2a123d",
  }),
  createCharacterOption("skirk", "Skirk", "genshin", {
    accent: "#8b5cf6",
    background: "#070816",
    gradientEnabled: true,
    gradientEnd: "#1b123b",
  }),
  createCharacterOption("citlali", "Citlali", "genshin", {
    accent: "#f0abfc",
    background: "#0e0918",
    gradientEnabled: true,
    gradientEnd: "#26183f",
  }),
  createCharacterOption("miyabi", "Miyabi", "zzz", {
    accent: "#06b6d4",
    background: "#061116",
    gradientEnabled: true,
    gradientEnd: "#0f2a33",
  }),
  {
    id: "off",
    name: "None",
    category: null,
    gifPath: null,
    staticPath: null,
    poses: null,
    swatchColor: null,
    theme: null,
  },
] as const;

export function getCompanionsByCategory(
  category: CompanionCategoryId,
): readonly CompanionCharacterMeta[] {
  return COMPANION_CHARACTER_OPTIONS.filter((option) => option.category === category);
}

export function isCompanionCharacterId(value: unknown): value is CompanionCharacterId {
  return (
    typeof value === "string" &&
    (COMPANION_CHARACTER_IDS as readonly string[]).includes(value)
  );
}

export function getCompanionCharacterMeta(
  id: string | null | undefined,
): CompanionCharacterMeta {
  return (
    COMPANION_CHARACTER_OPTIONS.find((option) => option.id === id) ??
    COMPANION_CHARACTER_OPTIONS.find((option) => option.id === DEFAULT_COMPANION_CHARACTER) ??
    COMPANION_CHARACTER_OPTIONS[COMPANION_CHARACTER_OPTIONS.length - 1]
  );
}

export function getCompanionDisplayTitle(
  id: string | null | undefined,
  defaultTitle = "HutaoTik",
): string {
  const meta = getCompanionCharacterMeta(id);
  return meta.id === "off" ? defaultTitle : meta.name;
}

export function getCompanionPoseAsset(
  id: string | null | undefined,
  pose: CompanionPose = "peek",
): CompanionPoseAsset | null {
  const meta = getCompanionCharacterMeta(id);
  if (!meta.poses) return null;
  return meta.poses[pose] ?? meta.poses.peek;
}

export function getCompanionTheme(
  id: string | null | undefined,
): ThemeCustomization | null {
  return getCompanionCharacterMeta(id).theme;
}

export function loadCompanionThemeSync(): boolean {
  try {
    const raw = localStorage.getItem(COMPANION_THEME_SYNC_STORAGE_KEY);
    if (raw === "false") return false;
    if (raw === "true") return true;
    return DEFAULT_COMPANION_THEME_SYNC;
  } catch {
    return DEFAULT_COMPANION_THEME_SYNC;
  }
}

export function saveCompanionThemeSync(enabled: boolean): boolean {
  const normalized = Boolean(enabled);
  try {
    localStorage.setItem(COMPANION_THEME_SYNC_STORAGE_KEY, String(normalized));
  } catch {
    /* ignore storage quota errors */
  }
  return normalized;
}

export function loadCompanionCharacter(): CompanionCharacterId {
  try {
    const stored = localStorage.getItem(COMPANION_STORAGE_KEY);
    return isCompanionCharacterId(stored) ? stored : DEFAULT_COMPANION_CHARACTER;
  } catch {
    return DEFAULT_COMPANION_CHARACTER;
  }
}

export function saveCompanionCharacter(id: CompanionCharacterId): CompanionCharacterMeta {
  const normalized: CompanionCharacterId = isCompanionCharacterId(id)
    ? id
    : DEFAULT_COMPANION_CHARACTER;
  const meta = getCompanionCharacterMeta(normalized);
  try {
    localStorage.setItem(COMPANION_STORAGE_KEY, normalized);
  } catch {
    /* ignore storage quota errors */
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(
        new CustomEvent<CompanionCharacterId>(COMPANION_CHANGED_EVENT, { detail: normalized }),
      );
    } catch {
      window.dispatchEvent(new Event(COMPANION_CHANGED_EVENT));
    }
  }
  return meta;
}

export function onCompanionCharacterChanged(
  listener: (id: CompanionCharacterId) => void,
): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  const handler = (event: Event) => {
    if (event instanceof CustomEvent && isCompanionCharacterId(event.detail)) {
      listener(event.detail);
    } else {
      listener(loadCompanionCharacter());
    }
  };
  window.addEventListener(COMPANION_CHANGED_EVENT, handler);
  return () => window.removeEventListener(COMPANION_CHANGED_EVENT, handler);
}
