export const COMPANION_CHARACTER_IDS = ["lily", "robin", "yangyang", "off"] as const;

export type CompanionCharacterId = (typeof COMPANION_CHARACTER_IDS)[number];

export interface CompanionCharacterMeta {
  id: CompanionCharacterId;
  name: string;
  gifPath: string | null;
  staticPath: string | null;
}

export const DEFAULT_COMPANION_CHARACTER: CompanionCharacterId = "lily";
export const COMPANION_STORAGE_KEY = "hutaotik-companion-character-v1";
export const COMPANION_CHANGED_EVENT = "hutaotik:companion-character-changed";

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

export const COMPANION_CHARACTER_OPTIONS: readonly CompanionCharacterMeta[] = [
  {
    id: "lily",
    name: "Lily",
    gifPath: resolvePublicAssetPath("companions/lily.gif"),
    staticPath: resolvePublicAssetPath("companions/lily-static.png"),
  },
  {
    id: "robin",
    name: "Robin",
    gifPath: resolvePublicAssetPath("companions/robin.gif"),
    staticPath: resolvePublicAssetPath("companions/robin-static.png"),
  },
  {
    id: "yangyang",
    name: "Yangyang",
    gifPath: resolvePublicAssetPath("companions/yangyang.gif"),
    staticPath: resolvePublicAssetPath("companions/yangyang-static.png"),
  },
  {
    id: "off",
    name: "Off",
    gifPath: null,
    staticPath: null,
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
