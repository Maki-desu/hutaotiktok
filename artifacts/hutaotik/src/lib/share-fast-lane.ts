import { extractFirstHttpUrl, isPinterestUrl } from "@/lib/pinterest-url";
import { isInstagramUrl } from "@/lib/instagram-url";
import { isTwitterUrl } from "@/lib/twitter-url";
import { isYouTubeUrl } from "@/lib/youtube-url";
import { isRedditUrl } from "@/lib/reddit-url";
import { isThreadsUrl } from "@/lib/threads-url";
import { isTeraboxUrl } from "@/lib/terabox-url";
import {
  getCompanionCharacterMeta,
  getCompanionTheme,
  loadCompanionCharacter,
  loadCompanionThemeSync,
} from "@/lib/companion-character";
import {
  loadCompanionBrandingSync,
  resolveEffectiveCompanionBranding,
} from "@/lib/companion-branding";
import { loadThemeCustomization } from "@/lib/theme-customization";
import { loadSimpleModeState, resolveSimpleModeAccentHex } from "@/lib/simple-mode";
import {
  getEffectiveSeasonalTheme,
  type SnowIntensity,
} from "@/lib/seasonal-theme";
import { resolveSmartQualityFallback } from "@/lib/smart-quality";

export type ShareFastLanePlatform =
  | "tiktok"
  | "instagram"
  | "youtube"
  | "facebook"
  | "twitter"
  | "pinterest"
  | "reddit"
  | "threads"
  | "terabox";

export type FastLaneDefaultQuality =
  | "best"
  | "4k"
  | "1080p60"
  | "1080p"
  | "720p"
  | "480p"
  | "audio";

export interface ShareFastLanePrefs {
  enabled: boolean;
  defaultQuality: FastLaneDefaultQuality;
  autoSaveOnShare: boolean;
}

export interface ShareFastLaneThemePayload {
  characterId: string;
  characterName: string;
  accent: string;
  background: string;
  gradientEnabled: boolean;
  gradientEnd: string;
  brandingSync: boolean;
  bannerPath: string | null;
  iconPath: string | null;
  christmasEnabled: boolean;
  snowIntensity: SnowIntensity;
  snowEnabled: boolean;
}

export interface FastLaneQualityOption {
  id: string;
  label: string;
  sublabel: string;
  isAudio?: boolean;
  isImage?: boolean;
  height?: number;
}

export interface ShareFastLaneTarget {
  url: string;
  platform: ShareFastLanePlatform;
  label: string;
  accentColor: string;
}

export interface ShareFastLaneMediaMeta {
  title: string;
  author: string;
  thumbnail: string | null;
  durationSeconds?: number;
  mediaType?: "video" | "image" | "slideshow";
  detectedHeights?: number[];
  isGif?: boolean;
}

export const SHARE_FAST_LANE_STORAGE_KEY = "hutaotik-share-fast-lane-v1";
export const SHARE_FAST_LANE_CHANGED_EVENT = "hutaotik:share-fast-lane-changed";

export const DEFAULT_SHARE_FAST_LANE_PREFS: ShareFastLanePrefs = {
  enabled: true,
  defaultQuality: "best",
  autoSaveOnShare: false,
};

export const FAST_LANE_DEFAULT_QUALITY_OPTIONS: ReadonlyArray<{
  id: FastLaneDefaultQuality;
  label: string;
  hint: string;
}> = [
  { id: "best", label: "Highest", hint: "Best HD / Original (Smart Fallback)" },
  { id: "4k", label: "4K", hint: "2160p with closest-lower fallback" },
  { id: "1080p60", label: "1080p60", hint: "Smooth 60fps or 1080p fallback" },
  { id: "1080p", label: "1080p", hint: "Full HD when available" },
  { id: "720p", label: "720p", hint: "Balanced size & speed" },
  { id: "480p", label: "480p", hint: "Fast & data-light" },
  { id: "audio", label: "Audio", hint: "Extract MP3 / M4A" },
];

interface NativeShareFastLaneBridge {
  getShareFastLanePrefs?: () => string;
  setShareFastLanePrefs?: (json: string) => void;
  setShareFastLaneTheme?: (json: string) => void;
  setFloatingWindowTheme?: (json: string) => void;
  launchShareFastLaneSample?: (url: string) => boolean;
}

function getNativeShareBridge(): NativeShareFastLaneBridge | null {
  if (typeof window === "undefined") return null;
  return (
    (window as Window & { AndroidStorageBridge?: NativeShareFastLaneBridge })
      .AndroidStorageBridge ?? null
  );
}

export function supportsNativeShareFastLane(): boolean {
  const bridge = getNativeShareBridge();
  return Boolean(bridge?.setShareFastLanePrefs || bridge?.getShareFastLanePrefs);
}

export function isFastLaneDefaultQuality(
  value: unknown,
): value is FastLaneDefaultQuality {
  return (
    value === "best" ||
    value === "4k" ||
    value === "1080p60" ||
    value === "1080p" ||
    value === "720p" ||
    value === "480p" ||
    value === "audio"
  );
}

export function normalizeShareFastLanePrefs(
  raw: Partial<ShareFastLanePrefs> | null | undefined,
): ShareFastLanePrefs {
  return {
    enabled: typeof raw?.enabled === "boolean" ? raw.enabled : DEFAULT_SHARE_FAST_LANE_PREFS.enabled,
    defaultQuality: isFastLaneDefaultQuality(raw?.defaultQuality)
      ? raw.defaultQuality
      : DEFAULT_SHARE_FAST_LANE_PREFS.defaultQuality,
    autoSaveOnShare:
      typeof raw?.autoSaveOnShare === "boolean"
        ? raw.autoSaveOnShare
        : DEFAULT_SHARE_FAST_LANE_PREFS.autoSaveOnShare,
  };
}

export function loadShareFastLanePrefs(): ShareFastLanePrefs {
  if (typeof localStorage !== "undefined") {
    try {
      const raw = localStorage.getItem(SHARE_FAST_LANE_STORAGE_KEY);
      if (raw) {
        return normalizeShareFastLanePrefs(JSON.parse(raw) as Partial<ShareFastLanePrefs>);
      }
    } catch {
      /* fall through */
    }
  }

  const bridge = getNativeShareBridge();
  if (bridge?.getShareFastLanePrefs) {
    try {
      const nativeRaw = bridge.getShareFastLanePrefs();
      if (nativeRaw) {
        return normalizeShareFastLanePrefs(JSON.parse(nativeRaw) as Partial<ShareFastLanePrefs>);
      }
    } catch {
      /* ignore */
    }
  }

  return { ...DEFAULT_SHARE_FAST_LANE_PREFS };
}

export function saveShareFastLanePrefs(
  patch: Partial<ShareFastLanePrefs>,
): ShareFastLanePrefs {
  const next = normalizeShareFastLanePrefs({
    ...loadShareFastLanePrefs(),
    ...patch,
  });

  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(SHARE_FAST_LANE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }

  const bridge = getNativeShareBridge();
  if (bridge?.setShareFastLanePrefs) {
    try {
      bridge.setShareFastLanePrefs(JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }

  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(
        new CustomEvent(SHARE_FAST_LANE_CHANGED_EVENT, { detail: next }),
      );
    } catch {
      /* ignore */
    }
  }

  return next;
}

const DEFAULT_FAST_LANE_THEME_COLORS = {
  accent: "#f97316",
  background: "#0a0a0a",
  gradientEnabled: false,
  gradientEnd: "#7c2d12",
} as const;

export function toRelativeBrandingAssetPath(src: string | null | undefined): string | null {
  if (!src) return null;
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (/^(data|blob|https?|file|content):/i.test(trimmed)) return null;
  if (trimmed.includes("..") || trimmed.includes("\\")) return null;
  const marker = "companion-branding/";
  const idx = trimmed.indexOf(marker);
  if (idx === -1) return null;
  const rel = trimmed.slice(idx).replace(/[?#].*$/, "");
  return rel || null;
}

export function buildShareFastLaneThemePayload(): ShareFastLaneThemePayload {
  const simpleMode = loadSimpleModeState();
  if (simpleMode.enabled) {
    const background = simpleMode.polarity === "light" ? "#ffffff" : "#0a0a0a";
    return {
      characterId: "off",
      characterName: "",
      accent: resolveSimpleModeAccentHex(simpleMode),
      background,
      gradientEnabled: false,
      gradientEnd: background,
      brandingSync: false,
      bannerPath: null,
      iconPath: null,
      christmasEnabled: false,
      snowIntensity: "gentle",
      snowEnabled: false,
    };
  }
  const charId = loadCompanionCharacter();
  const meta = getCompanionCharacterMeta(charId);
  const themeSync = loadCompanionThemeSync();
  const brandingSync = loadCompanionBrandingSync();
  const savedTheme = loadThemeCustomization();
  const fallbackTheme =
    themeSync && meta.theme ? meta.theme : DEFAULT_FAST_LANE_THEME_COLORS;
  const resolvedTheme = savedTheme ?? fallbackTheme;
  const effectiveBranding =
    brandingSync && meta.id !== "off"
      ? resolveEffectiveCompanionBranding(meta.id, true)
      : null;

  const seasonal = getEffectiveSeasonalTheme();

  return {
    characterId: meta.id,
    characterName: meta.id === "off" ? "" : meta.name,
    accent: resolvedTheme.accent,
    background: resolvedTheme.background,
    gradientEnabled: resolvedTheme.gradientEnabled,
    gradientEnd: resolvedTheme.gradientEnd,
    brandingSync: brandingSync && meta.id !== "off",
    bannerPath: toRelativeBrandingAssetPath(effectiveBranding?.bannerSrc),
    iconPath: toRelativeBrandingAssetPath(effectiveBranding?.iconSrc),
    christmasEnabled: seasonal.festiveActive,
    snowIntensity: seasonal.snowIntensity,
    snowEnabled: seasonal.snowActive,
  };
}

export function syncShareFastLaneThemeToAndroid(): void {
  const bridge = getNativeShareBridge();
  if (bridge?.setShareFastLaneTheme || bridge?.setFloatingWindowTheme) {
    try {
      const json = JSON.stringify(buildShareFastLaneThemePayload());
      bridge.setShareFastLaneTheme?.(json);
      bridge.setFloatingWindowTheme?.(json);
    } catch {
      /* ignore */
    }
  }
}

export function syncShareFastLanePrefsToAndroid(): void {
  const prefs = loadShareFastLanePrefs();
  const bridge = getNativeShareBridge();
  if (bridge?.setShareFastLanePrefs) {
    try {
      bridge.setShareFastLanePrefs(JSON.stringify(prefs));
    } catch {
      /* ignore */
    }
  }
  syncShareFastLaneThemeToAndroid();
}

export function onShareFastLanePrefsChanged(
  listener: (prefs: ShareFastLanePrefs) => void,
): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  const handler = (event: Event) => {
    const custom = event as CustomEvent<ShareFastLanePrefs>;
    listener(custom.detail ?? loadShareFastLanePrefs());
  };
  window.addEventListener(SHARE_FAST_LANE_CHANGED_EVENT, handler);
  return () => window.removeEventListener(SHARE_FAST_LANE_CHANGED_EVENT, handler);
}

function isTikTokUrl(input: string): boolean {
  try {
    const parsed = new URL(input);
    const host = parsed.hostname.toLowerCase();
    return host === "tiktok.com" || host.endsWith(".tiktok.com");
  } catch {
    return false;
  }
}

function isFacebookUrl(input: string): boolean {
  try {
    const parsed = new URL(input);
    const host = parsed.hostname.toLowerCase();
    return (
      host === "fb.watch" ||
      host === "fb.com" ||
      host === "facebook.com" ||
      host.endsWith(".facebook.com")
    );
  } catch {
    return false;
  }
}

const PLATFORM_META: Record<
  ShareFastLanePlatform,
  { label: string; accentColor: string }
> = {
  tiktok: { label: "TikTok", accentColor: "#fe2c55" },
  instagram: { label: "Instagram", accentColor: "#e1306c" },
  youtube: { label: "YouTube", accentColor: "#ff3333" },
  facebook: { label: "Facebook", accentColor: "#1877f2" },
  twitter: { label: "X / Twitter", accentColor: "#e4e4e7" },
  pinterest: { label: "Pinterest", accentColor: "#e60023" },
  reddit: { label: "Reddit", accentColor: "#ff4500" },
  threads: { label: "Threads", accentColor: "#f4f4f5" },
  terabox: { label: "TeraBox", accentColor: "#38bdf8" },
};

export function detectShareFastLaneTarget(
  rawText: string,
): ShareFastLaneTarget | null {
  const url = extractFirstHttpUrl(rawText);
  if (!url) return null;

  let platform: ShareFastLanePlatform | null = null;
  if (isTikTokUrl(url)) platform = "tiktok";
  else if (isInstagramUrl(url)) platform = "instagram";
  else if (isYouTubeUrl(url)) platform = "youtube";
  else if (isFacebookUrl(url)) platform = "facebook";
  else if (isTwitterUrl(url)) platform = "twitter";
  else if (isPinterestUrl(url)) platform = "pinterest";
  else if (isRedditUrl(url)) platform = "reddit";
  else if (isThreadsUrl(url)) platform = "threads";
  else if (isTeraboxUrl(url)) platform = "terabox";

  if (!platform) return null;
  const meta = PLATFORM_META[platform];
  return {
    url,
    platform,
    label: meta.label,
    accentColor: meta.accentColor,
  };
}

export function getFastLaneQualityOptions(
  platform: ShareFastLanePlatform,
  meta?: Partial<ShareFastLaneMediaMeta> | null,
): FastLaneQualityOption[] {
  if (platform === "tiktok") {
    if (meta?.mediaType === "slideshow") {
      return [
        { id: "slideshow", label: "All Photos", sublabel: "Save slideshow", isImage: true },
        { id: "audio", label: "Sound MP3", sublabel: "Audio only", isAudio: true },
      ];
    }
    return [
      { id: "hd", label: "HD No-WM", sublabel: "Crispest MP4", height: 1080 },
      { id: "normal", label: "Standard", sublabel: "Fast MP4", height: 720 },
      { id: "low", label: "Compact", sublabel: "Data saver", height: 480 },
      { id: "audio", label: "MP3 Audio", sublabel: "Sound only", isAudio: true },
    ];
  }

  if (platform === "youtube") {
    const heights = Array.isArray(meta?.detectedHeights) && meta.detectedHeights.length > 0
      ? Array.from(
          new Set(
            meta.detectedHeights
              .filter((h) => Number.isFinite(h) && h >= 144 && h <= 4320)
              .map((h) => Math.round(h)),
          ),
        )
          .sort((a, b) => b - a)
          .slice(0, 4)
      : [1080, 720, 480, 360];

    const options: FastLaneQualityOption[] = heights.map((height) => ({
      id: `${height}p`,
      label: `${height}p`,
      sublabel: height >= 1440 ? "Ultra HD" : height >= 1080 ? "Full HD" : height >= 720 ? "HD MP4" : "Fast SD",
      height,
    }));
    options.push({
      id: "audio",
      label: "Audio M4A",
      sublabel: "Music / Podcast",
      isAudio: true,
    });
    return options;
  }

  if (platform === "facebook") {
    return [
      { id: "hd", label: "HD Video", sublabel: "Best MP4", height: 1080 },
      { id: "sd", label: "SD 480p", sublabel: "Smaller file", height: 480 },
      { id: "audio", label: "MP3 Audio", sublabel: "Sound only", isAudio: true },
    ];
  }

  if (platform === "twitter") {
    const heights = Array.isArray(meta?.detectedHeights) && meta.detectedHeights.length > 0
      ? Array.from(
          new Set(
            meta.detectedHeights
              .filter((h) => Number.isFinite(h) && h >= 144)
              .map((h) => Math.round(h)),
          ),
        )
          .sort((a, b) => b - a)
          .slice(0, 4)
      : [1080, 720, 480];

    const mp4Options: FastLaneQualityOption[] = heights.map((height) => ({
      id: `${height}p`,
      label: `${height}p`,
      sublabel: meta?.isGif ? "MP4 Clip" : "MP4 Video",
      height,
    }));
    const gifOption: FastLaneQualityOption = {
      id: "gif",
      label: "Animated GIF",
      sublabel: meta?.isGif ? "Looping .gif" : "Convert to .gif",
      isImage: true,
    };
    return meta?.isGif ? [gifOption, ...mp4Options] : [...mp4Options, gifOption];
  }

  if (platform === "instagram" || platform === "pinterest") {
    if (meta?.mediaType === "image") {
      return [
        { id: "best", label: "Original Photo", sublabel: "Full resolution", isImage: true },
      ];
    }
    return [
      { id: "best", label: "Best MP4", sublabel: "Original reel / video", height: 1080 },
    ];
  }

  if (platform === "reddit" || platform === "threads") {
    if (meta?.mediaType === "image") {
      return [
        { id: "best", label: "Original Image", sublabel: "Full resolution", isImage: true },
      ];
    }
    return [
      { id: "best", label: "Best Quality", sublabel: "Original MP4", height: 1080 },
    ];
  }

  return [
    { id: "best", label: "Save File", sublabel: "Original file" },
  ];
}

export function resolveDefaultQualityOptionId(
  options: ReadonlyArray<FastLaneQualityOption>,
  preferred: FastLaneDefaultQuality,
): string {
  if (options.length === 0) return "best";

  if (preferred === "audio") {
    const audioOpt = options.find((opt) => opt.isAudio);
    if (audioOpt) return audioOpt.id;
  }

  if (options[0]?.id === "gif") {
    return "gif";
  }

  const videoOrGeneral = options.filter((opt) => !opt.isAudio);
  if (videoOrGeneral.length === 0) return options[0].id;

  if (preferred === "best") {
    return videoOrGeneral[0].id;
  }

  const fallback = resolveSmartQualityFallback(
    options.map((opt) => ({
      ...opt,
      qualityLabel: opt.label,
    })),
    preferred,
  );
  if (fallback.item) return fallback.item.id;

  return videoOrGeneral[0].id;
}

const GENERIC_MEDIA_TITLE_REGEX =
  /^(tiktok|youtube|facebook|instagram|pinterest|reddit|threads|twitter|x)(\s+(video|audio|photo|image|gif|media|download|reel|post))?(\s*#?\d+)?$/i;

const KNOWN_MEDIA_EXT_REGEX =
  /\.(mp4|webm|mov|mkv|avi|3gp|mp3|m4a|wav|ogg|opus|flac|aac|gif|jpe?g|png|webp|bmp|avif|zip)$/i;

export function isGenericFastLaneTitle(raw: string | null | undefined): boolean {
  const cleaned = (raw ?? "").trim();
  if (!cleaned) return true;
  const lower = cleaned.toLowerCase();
  if (
    lower === "null" ||
    lower === "undefined" ||
    lower === "untitled" ||
    lower === "unknown" ||
    lower === "media" ||
    lower === "download" ||
    lower === "video" ||
    lower === "audio" ||
    lower === "original sound"
  ) {
    return true;
  }
  return GENERIC_MEDIA_TITLE_REGEX.test(cleaned);
}

export function sanitizeFastLaneFilename(
  rawTitle: string | null | undefined,
  fallbackBase: string,
  extension: string,
): string {
  const maxLen = 96;
  let cleaned = (rawTitle ?? "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length > maxLen) {
    const cut = cleaned.lastIndexOf(" ", maxLen);
    cleaned = (cut >= maxLen - 28 ? cleaned.slice(0, cut) : cleaned.slice(0, maxLen)).trim();
  }
  cleaned = cleaned.replace(/[.\s]+$/g, "").trim();
  const base =
    cleaned && cleaned !== "." && cleaned !== ".." ? cleaned : fallbackBase;
  const cleanExt = extension.replace(/^\.+/, "").toLowerCase() || "mp4";
  if (base.toLowerCase().endsWith(`.${cleanExt}`)) {
    return base;
  }
  const stripped = base.replace(KNOWN_MEDIA_EXT_REGEX, "").replace(/[.\s]+$/g, "").trim();
  return `${stripped || base}.${cleanExt}`;
}

export function buildFastLaneFilename(
  platform: ShareFastLanePlatform,
  title: string | null | undefined,
  qualityId: string,
  mediaType?: "video" | "image" | "slideshow",
): string {
  const label = PLATFORM_META[platform]?.label ?? "Media";
  const fallbackBase = `${label} Download`;
  let ext = "mp4";
  if (qualityId === "audio") {
    ext = platform === "youtube" ? "m4a" : "mp3";
  } else if (qualityId === "gif") {
    ext = "gif";
  } else if (mediaType === "image") {
    ext = "jpg";
  }
  const preferredTitle = isGenericFastLaneTitle(title) ? fallbackBase : title;
  return sanitizeFastLaneFilename(preferredTitle, fallbackBase, ext);
}
