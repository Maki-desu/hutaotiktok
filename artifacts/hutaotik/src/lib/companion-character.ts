export const COMPANION_CHARACTER_IDS = ["lily", "robin", "yangyang", "off"] as const;

export type CompanionCharacterId = (typeof COMPANION_CHARACTER_IDS)[number];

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
  gifPath: string | null;
  staticPath: string | null;
  poses: Record<CompanionPose, CompanionPoseAsset> | null;
}

export const DEFAULT_COMPANION_CHARACTER: CompanionCharacterId = "lily";
export const COMPANION_STORAGE_KEY = "hutaotik-companion-character-v1";
export const COMPANION_CHANGED_EVENT = "hutaotik:companion-character-changed";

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
): CompanionCharacterMeta {
  const poses = buildPoseMap(id);
  return {
    id,
    name,
    gifPath: poses.peek.gifPath,
    staticPath: poses.peek.staticPath,
    poses,
  };
}

export const COMPANION_CHARACTER_OPTIONS: readonly CompanionCharacterMeta[] = [
  createCharacterOption("lily", "Lily"),
  createCharacterOption("robin", "Robin"),
  createCharacterOption("yangyang", "Yangyang"),
  {
    id: "off",
    name: "Off",
    gifPath: null,
    staticPath: null,
    poses: null,
  },
] as const;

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
    COMPANION_CHARACTER_OPTIONS[0]
  );
}

export function getCompanionPoseAsset(
  id: string | null | undefined,
  pose: CompanionPose = "peek",
): CompanionPoseAsset | null {
  const meta = getCompanionCharacterMeta(id);
  if (!meta.poses) return null;
  return meta.poses[pose] ?? meta.poses.peek;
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
