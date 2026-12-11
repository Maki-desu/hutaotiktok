import { createHash } from "crypto";
import type { Response as ExpressResponse } from "express";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { logger } from "./logger";
import {
  extractFirstHttpUrl,
  inferMimeTypeFromExtension,
  isSafeDisplayThumbnailUrl,
  parseSafeHttpUrl,
  safeFetchWithRedirectAllowlist,
  sanitizeDownloadFilename,
} from "./url-safety";

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const TERABOX_SHARE_HOSTS = new Set([
  "terabox.com",
  "www.terabox.com",
  "1024terabox.com",
  "www.1024terabox.com",
  "teraboxapp.com",
  "www.teraboxapp.com",
  "1024tera.com",
  "www.1024tera.com",
  "teraboxlink.com",
  "www.teraboxlink.com",
  "terasharelink.com",
  "www.terasharelink.com",
  "terabox.app",
  "www.terabox.app",
  "dm.terabox.app",
  "dm.terabox.com",
  "dm.1024tera.com",
  "freeterabox.com",
  "www.freeterabox.com",
  "4funbox.com",
  "www.4funbox.com",
  "4funbox.co",
  "www.4funbox.co",
  "mirrobox.com",
  "www.mirrobox.com",
  "nephobox.com",
  "www.nephobox.com",
  "momerybox.com",
  "www.momerybox.com",
  "tibibox.com",
  "www.tibibox.com",
  "terabox.fun",
  "www.terabox.fun",
  "teraboxshare.com",
  "www.teraboxshare.com",
  "1024tera.co",
  "www.1024tera.co",
  "terabox.cc",
  "www.terabox.cc",
  "terasharefile.com",
  "www.terasharefile.com",
  "terafileshare.com",
  "www.terafileshare.com",
]);

const TERABOX_CDN_SUFFIXES = [
  "terabox.com",
  "1024terabox.com",
  "1024tera.com",
  "1024tera.co",
  "teraboxapp.com",
  "teraboxcdn.com",
  "terabox.app",
  "terabox.cc",
  "terabox.club",
  "terabox.tech",
  "teraboxusercontent.com",
  "baidupcs.com",
  "bdstatic.com",
  "bcelive.com",
  "dubox.com",
  "duboxcdn.com",
  "nephobox.com",
  "4funbox.com",
  "4funbox.co",
  "freeterabox.com",
  "teraboxlink.com",
  "terasharelink.com",
  "terasharefile.com",
  "terafileshare.com",
  "mirrobox.com",
  "momerybox.com",
  "tibibox.com",
  "terabox.fun",
  "teraboxshare.com",
] as const;

// Allowlisted third-party proxy/worker CDN suffixes used by built-in public resolvers.
// Kept separate from TERABOX_CDN_SUFFIXES so TERABOX_COOKIE is never sent to third-party hosts.
const BUILTIN_RESOLVER_DOWNLOAD_SUFFIXES = [
  "teraboxdl.site",
  "playterabox.com",
] as const;

const PLAYTERABOX_HOST = "playterabox.com";
const PLAYTERABOX_TOKEN_SALT = "T9do@SM1?xGn5";

const BUILTIN_TERABOX_RESOLVER_ENDPOINTS = [
  {
    host: "wdzone-terabox-api.vercel.app",
    buildUrl: (shareUrl: string, pwd?: string) => {
      const endpoint = new URL("https://wdzone-terabox-api.vercel.app/api");
      endpoint.searchParams.set("url", shareUrl);
      if (pwd?.trim()) endpoint.searchParams.set("pwd", pwd.trim());
      return endpoint.toString();
    },
  },
] as const;

export type TeraboxFileKind =
  | "apk"
  | "archive"
  | "video"
  | "image"
  | "audio"
  | "document"
  | "file";

export interface TeraboxFilePublic {
  fsId: string;
  filename: string;
  extension: string;
  fileKind: TeraboxFileKind;
  sizeBytes: number;
  sizeLabel: string;
  thumbnail: string | null;
  mimeType: string;
}

export interface TeraboxShareInfo {
  id: string;
  shortUrl: string;
  title: string;
  totalFiles: number;
  totalSizeBytes: number;
  totalSizeLabel: string;
  canonicalUrl: string;
  files: TeraboxFilePublic[];
  requiresPasscode?: boolean;
}

interface InternalTeraboxFile extends TeraboxFilePublic {
  dlink: string | null;
}

interface CachedTeraboxEntry {
  expiresAt: number;
  info: TeraboxShareInfo;
  files: InternalTeraboxFile[];
  shareId?: string;
  uk?: string;
  sign?: string;
  timestamp?: string;
  jsToken?: string;
  bdsToken?: string;
  logId?: string;
  randsk?: string;
  cookieHeader?: string;
  pwd?: string;
  originHost: string;
}

const CACHE_TTL_MS = 240_000;
const MAX_CACHE_ENTRIES = 100;
const MAX_FILES_PER_SHARE = 40;
const teraboxCache = new Map<string, CachedTeraboxEntry>();
const teraboxInFlight = new Map<string, Promise<CachedTeraboxEntry | null>>();

function setTeraboxCacheEntry(key: string, entry: CachedTeraboxEntry): void {
  const now = Date.now();
  for (const [k, existing] of teraboxCache) {
    if (existing.expiresAt <= now) teraboxCache.delete(k);
  }
  while (teraboxCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = teraboxCache.keys().next().value;
    if (oldestKey === undefined) break;
    teraboxCache.delete(oldestKey);
  }
  teraboxCache.set(key, entry);
}

export class TeraboxPasscodeRequiredError extends Error {
  constructor(message = "This TeraBox link is protected by an extraction passcode.") {
    super(message);
    this.name = "TeraboxPasscodeRequiredError";
  }
}

export function isTeraboxUrl(input: string): boolean {
  const parsed = parseSafeHttpUrl(input, TERABOX_SHARE_HOSTS);
  if (!parsed) return false;
  return Boolean(extractSurlFromParsedUrl(parsed));
}

function extractSurlFromParsedUrl(parsed: URL): string | null {
  const querySurl = parsed.searchParams.get("surl");
  if (querySurl && /^[A-Za-z0-9_-]{4,64}$/.test(querySurl)) {
    return querySurl;
  }

  const pathMatch = parsed.pathname.match(/\/(?:s|sharing\/link|wap\/share\/filelist)\/([A-Za-z0-9_-]{4,64})/i);
  if (pathMatch?.[1]) {
    return pathMatch[1];
  }

  return null;
}

export function getAllowedTeraboxDownloadSuffixes(): string[] {
  const suffixes: string[] = [
    ...TERABOX_CDN_SUFFIXES,
    ...BUILTIN_RESOLVER_DOWNLOAD_SUFFIXES,
    ...BUILTIN_TERABOX_RESOLVER_ENDPOINTS.map((ep) => ep.host),
  ];
  const customApi = process.env.TERABOX_API_URL?.trim();
  if (customApi) {
    try {
      const parsed = new URL(customApi);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        suffixes.push(parsed.hostname.toLowerCase());
      }
    } catch {
      /* ignore invalid optional env */
    }
  }
  return Array.from(new Set(suffixes));
}

export function classifyTeraboxFileKind(extension: string): TeraboxFileKind {
  const ext = extension.toLowerCase().replace(/^\./, "");
  if (["apk", "xapk", "apks", "apkm", "obb"].includes(ext)) return "apk";
  if (["zip", "rar", "7z", "tar", "gz", "bz2", "xz", "iso"].includes(ext)) return "archive";
  if (["mp4", "mkv", "mov", "webm", "avi", "m4v", "flv", "3gp", "ts"].includes(ext)) return "video";
  if (["jpg", "jpeg", "png", "webp", "gif", "bmp", "svg", "heic"].includes(ext)) return "image";
  if (["mp3", "m4a", "wav", "flac", "ogg", "aac", "opus"].includes(ext)) return "audio";
  if (["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "csv", "epub"].includes(ext)) {
    return "document";
  }
  return "file";
}

export function formatBytesLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "Unknown size";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

function normalizeSurlVariants(rawSurl: string): { withPrefix: string; withoutPrefix: string } {
  const clean = rawSurl.trim();
  if (clean.startsWith("1") && clean.length > 5) {
    return { withPrefix: clean, withoutPrefix: clean.slice(1) };
  }
  return { withPrefix: `1${clean}`, withoutPrefix: clean };
}

function getBaseCookieHeader(): string {
  const envCookie = process.env.TERABOX_COOKIE?.trim();
  if (!envCookie) return "";
  return envCookie.includes("=") ? envCookie : `ndus=${envCookie}`;
}

function mergeCookies(baseCookie: string, response: Response): string {
  const jar = new Map<string, string>();
  const addPair = (raw: string) => {
    const firstPart = raw.split(";")[0]?.trim();
    if (!firstPart) return;
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx <= 0) return;
    jar.set(firstPart.slice(0, eqIdx).trim(), firstPart.slice(eqIdx + 1).trim());
  };

  for (const part of baseCookie.split(";")) {
    addPair(part);
  }

  const getSetCookie = (response.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  const setCookies = typeof getSetCookie === "function"
    ? getSetCookie.call(response.headers)
    : response.headers.get("set-cookie")
      ? [response.headers.get("set-cookie")!]
      : [];

  for (const header of setCookies) {
    addPair(header);
  }

  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

interface RawTeraboxItem {
  fs_id?: string | number;
  server_filename?: string;
  filename?: string;
  file_name?: string;
  title?: string;
  name?: string;
  size?: string | number;
  size_bytes?: string | number;
  isdir?: string | number;
  path?: string;
  dlink?: string;
  download_link?: string;
  direct_link?: string;
  fast_download_link?: string;
  proxy_url?: string;
  link?: string;
  thumbs?: Record<string, string | undefined>;
  thumbnails?: Record<string, string | undefined>;
  thumbnail?: string;
}

export function parseSizeStringToBytes(raw: unknown): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  }
  if (typeof raw !== "string") return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  const match = trimmed.match(/^([\d.,]+)\s*(b|kb|kib|mb|mib|gb|gib|tb|tib)$/i);
  if (!match) return 0;
  const num = Number.parseFloat(match[1].replace(/,/g, ""));
  if (!Number.isFinite(num) || num <= 0) return 0;
  const unit = match[2].toLowerCase();
  const multipliers: Record<string, number> = {
    b: 1,
    kb: 1024,
    kib: 1024,
    mb: 1024 ** 2,
    mib: 1024 ** 2,
    gb: 1024 ** 3,
    gib: 1024 ** 3,
    tb: 1024 ** 4,
    tib: 1024 ** 4,
  };
  return Math.floor(num * (multipliers[unit] ?? 1));
}

function normalizeLooseKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normalizeExternalRawItem(raw: unknown): RawTeraboxItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const out: RawTeraboxItem = { ...(rec as RawTeraboxItem) };

  for (const [key, value] of Object.entries(rec)) {
    const norm = normalizeLooseKey(key);
    if (typeof value === "string" || typeof value === "number") {
      const strVal = String(value).trim();
      if (!strVal) continue;
      if (!out.fs_id && (norm === "fsid" || norm === "fileid" || norm === "id")) {
        out.fs_id = value;
      } else if (
        !out.server_filename &&
        (norm === "serverfilename" || norm === "filename" || norm === "title" || norm === "name")
      ) {
        out.server_filename = strVal;
      } else if (!out.size && (norm === "size" || norm === "sizebytes" || norm === "filesize")) {
        out.size = value;
      } else if (
        !out.fast_download_link &&
        (norm === "fastdownloadlink" || norm === "fastlink")
      ) {
        out.fast_download_link = strVal;
      } else if (
        !out.direct_link &&
        (norm === "directdownloadlink" || norm === "directlink" || norm === "dlink")
      ) {
        out.direct_link = strVal;
      } else if (
        !out.download_link &&
        (norm === "downloadlink" || norm === "downloadurl" || norm === "proxyurl" || norm === "url")
      ) {
        out.download_link = strVal;
      } else if (!out.thumbnail && (norm === "thumbnail" || norm === "thumb" || norm === "image")) {
        out.thumbnail = strVal;
      }
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      if (norm === "thumbs" || norm === "thumbnails") {
        out.thumbnails = value as Record<string, string | undefined>;
      }
    }
  }
  return out;
}

export function extractRawItemsFromExternalPayload(payload: unknown): RawTeraboxItem[] {
  if (!payload || typeof payload !== "object") return [];
  if (Array.isArray(payload)) {
    return payload
      .map(normalizeExternalRawItem)
      .filter((item): item is RawTeraboxItem => item !== null);
  }

  const rec = payload as Record<string, unknown>;
  const candidateArrays: unknown[] = [];
  for (const [key, value] of Object.entries(rec)) {
    const norm = normalizeLooseKey(key);
    if (
      Array.isArray(value) &&
      (norm === "list" ||
        norm === "files" ||
        norm === "data" ||
        norm === "extractedinfo" ||
        norm === "results" ||
        norm === "items")
    ) {
      candidateArrays.push(...value);
    } else if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      (norm === "data" || norm === "extractedinfo" || norm === "file")
    ) {
      const nested = extractRawItemsFromExternalPayload(value);
      if (nested.length > 0) return nested;
    }
  }

  if (candidateArrays.length > 0) {
    return candidateArrays
      .map(normalizeExternalRawItem)
      .filter((item): item is RawTeraboxItem => item !== null);
  }

  const single = normalizeExternalRawItem(rec);
  return single ? [single] : [];
}

function pickFirstThumb(obj?: Record<string, string | undefined>): string | null {
  if (!obj) return null;
  const preferredKeys = ["url3", "url2", "url1", "850x580", "360x270", "140x90", "icon"];
  for (const k of preferredKeys) {
    if (typeof obj[k] === "string" && obj[k]!.trim()) return obj[k]!.trim();
  }
  for (const v of Object.values(obj)) {
    if (typeof v === "string" && v.trim().startsWith("http")) return v.trim();
  }
  return null;
}

function mapRawItemToFile(
  item: RawTeraboxItem,
  allowedDownloadSuffixes: string[],
  fallbackIdx: number,
): InternalTeraboxFile | null {
  const rawName = (
    item.server_filename ??
    item.filename ??
    item.file_name ??
    item.title ??
    item.name ??
    ""
  ).trim();
  if (!rawName) return null;

  const { filename, extension } = sanitizeDownloadFilename(rawName, `terabox_file_${fallbackIdx}`, "bin");
  const sizeBytes =
    parseSizeStringToBytes(item.size_bytes) || parseSizeStringToBytes(item.size);

  const rawThumb =
    pickFirstThumb(item.thumbs) ??
    pickFirstThumb(item.thumbnails) ??
    item.thumbnail ??
    null;
  const thumbnail = isSafeDisplayThumbnailUrl(rawThumb, allowedDownloadSuffixes);

  const dlinkCandidates = [
    item.fast_download_link,
    item.direct_link,
    item.dlink,
    item.download_link,
    item.proxy_url,
    item.link,
  ];
  let safeDlink: string | null = null;
  for (const candidate of dlinkCandidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      const validated = parseSafeHttpUrl(candidate, undefined, allowedDownloadSuffixes);
      if (validated) {
        safeDlink = validated.toString();
        break;
      }
    }
  }

  return {
    fsId: String(item.fs_id ?? `file-${fallbackIdx}`),
    filename,
    extension,
    fileKind: classifyTeraboxFileKind(extension),
    sizeBytes,
    sizeLabel: formatBytesLabel(sizeBytes),
    thumbnail,
    mimeType: inferMimeTypeFromExtension(extension),
    dlink: safeDlink,
  };
}

function buildShareInfo(
  shortUrl: string,
  canonicalUrl: string,
  files: InternalTeraboxFile[],
): TeraboxShareInfo {
  const totalSizeBytes = files.reduce((sum, f) => sum + f.sizeBytes, 0);
  const title =
    files.length === 1
      ? files[0].filename
      : `${files[0]?.filename ?? "TeraBox Files"} (+${files.length - 1} more)`;

  return {
    id: shortUrl,
    shortUrl,
    title,
    totalFiles: files.length,
    totalSizeBytes,
    totalSizeLabel: formatBytesLabel(totalSizeBytes),
    canonicalUrl,
    files: files.map(({ dlink: _dlink, ...pub }) => pub),
  };
}

export function extractTeraboxPageTokens(html: string): {
  jsToken?: string;
  bdsToken?: string;
  logId?: string;
  shareId?: string;
  uk?: string;
  sign?: string;
  timestamp?: string;
  randsk?: string;
} {
  const jsTokenMatch =
    html.match(/fn%28%22([A-Fa-f0-9]{20,})%22%29/) ??
    html.match(/fn\(\s*["']([A-Fa-f0-9]{20,})["']\s*\)/) ??
    html.match(/jsToken\s*[:=]\s*["']([A-Fa-f0-9]{20,})["']/) ??
    html.match(/"jsToken"\s*:\s*"([A-Fa-f0-9]{20,})"/);
  const bdsTokenMatch =
    html.match(/"bdstoken"\s*:\s*"([A-Za-z0-9_-]{8,})"/) ??
    html.match(/bdstoken\s*[:=]\s*["']([A-Za-z0-9_-]{8,})["']/);
  const logIdMatch =
    html.match(/dp-logid=([0-9]{10,24})/) ??
    html.match(/"logid"\s*:\s*"?([0-9]{10,24})"?/);
  const shareUkMatch = html.match(/"shareid"\s*:\s*(\d+)\s*,\s*"uk"\s*:\s*"?(\d+)"?/);
  const signMatch = html.match(/"sign"\s*:\s*"([a-f0-9]{32,64})"/i);
  const timestampMatch = html.match(/"timestamp"\s*:\s*(\d{9,13})/);
  const randskMatch = html.match(/"randsk"\s*:\s*"([^"]+)"/);

  return {
    jsToken: jsTokenMatch?.[1],
    bdsToken: bdsTokenMatch?.[1],
    logId: logIdMatch?.[1],
    shareId: shareUkMatch?.[1],
    uk: shareUkMatch?.[2],
    sign: signMatch?.[1],
    timestamp: timestampMatch?.[1],
    randsk: randskMatch?.[1],
  };
}

async function resolveShortUrlTarget(rawUrl: string): Promise<{ surl: string; originHost: string; canonicalUrl: string } | null> {
  const initial = parseSafeHttpUrl(rawUrl, TERABOX_SHARE_HOSTS);
  if (!initial) return null;

  let surl = extractSurlFromParsedUrl(initial);
  let originHost = initial.hostname.toLowerCase();
  let canonicalUrl = initial.toString();

  // If link uses a mirror short domain (e.g. teraboxlink.com), follow redirects safely
  if (!originHost.includes("1024terabox.com") && !originHost.includes("terabox.com")) {
    try {
      const { response, finalUrl } = await safeFetchWithRedirectAllowlist(initial.toString(), {
        allowedExactHosts: TERABOX_SHARE_HOSTS,
        headers: {
          "User-Agent": BROWSER_USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
        },
        timeoutMs: 12_000,
      });
      await response.body?.cancel().catch(() => {});
      const parsedFinal = parseSafeHttpUrl(finalUrl, TERABOX_SHARE_HOSTS);
      if (parsedFinal) {
        const finalSurl = extractSurlFromParsedUrl(parsedFinal);
        if (finalSurl) surl = finalSurl;
        originHost = parsedFinal.hostname.toLowerCase();
        canonicalUrl = parsedFinal.toString();
      }
    } catch (err) {
      logger.debug({ err, rawUrl }, "terabox: mirror redirect resolution failed, continuing with initial surl");
    }
  }

  if (!surl) return null;
  if (!originHost.includes("terabox")) {
    originHost = "www.1024terabox.com";
  }
  return { surl, originHost, canonicalUrl };
}

async function tryUnlockPasscode(
  originHost: string,
  withoutPrefix: string,
  pwd: string,
  cookieHeader: string,
): Promise<string> {
  const verifyUrl = `https://${originHost}/share/verify?surl=${encodeURIComponent(withoutPrefix)}&app_id=250528&web=1&channel=dubox&clienttype=0`;
  const headers: Record<string, string> = {
    "User-Agent": BROWSER_USER_AGENT,
    "Content-Type": "application/x-www-form-urlencoded",
    Referer: `https://${originHost}/sharing/init?surl=${encodeURIComponent(withoutPrefix)}`,
  };
  if (cookieHeader) headers.Cookie = cookieHeader;

  const { response } = await safeFetchWithRedirectAllowlist(verifyUrl, {
    allowedExactHosts: TERABOX_SHARE_HOSTS,
    method: "POST",
    body: new URLSearchParams({ pwd: pwd.trim() }).toString(),
    headers,
    timeoutMs: 12_000,
  });

  const nextCookie = mergeCookies(cookieHeader, response);
  const body = (await response.json().catch(() => null)) as { errno?: number } | null;
  if (body && body.errno && body.errno !== 0) {
    throw new TeraboxPasscodeRequiredError("Incorrect TeraBox extraction passcode. Please check and try again.");
  }
  return nextCookie;
}

async function fetchShareListItems(
  host: string,
  withoutPrefix: string,
  withPrefix: string,
  cookieHeader: string,
  jsToken?: string,
  dir?: string,
  logId?: string,
): Promise<{
  items: RawTeraboxItem[];
  cookieHeader: string;
  shareId?: string;
  uk?: string;
} | null> {
  const listParams = new URLSearchParams({
    app_id: "250528",
    web: "1",
    channel: "dubox",
    clienttype: "0",
    shorturl: withoutPrefix,
    page: "1",
    num: String(MAX_FILES_PER_SHARE),
    by: "name",
    order: "asc",
    site_referer: `https://${host}/sharing/link?surl=${withoutPrefix}`,
  });
  if (dir) {
    listParams.set("dir", dir);
  } else {
    listParams.set("root", "1");
  }
  if (jsToken) listParams.set("jsToken", jsToken);
  if (logId) listParams.set("dp-logid", logId);

  const headers: Record<string, string> = {
    "User-Agent": BROWSER_USER_AGENT,
    Accept: "application/json, text/plain, */*",
    "X-Requested-With": "XMLHttpRequest",
    Referer: `https://${host}/sharing/link?surl=${encodeURIComponent(withoutPrefix)}`,
    Origin: `https://${host}`,
  };
  if (cookieHeader) headers.Cookie = cookieHeader;

  try {
    const { response } = await safeFetchWithRedirectAllowlist(
      `https://${host}/share/list?${listParams.toString()}`,
      {
        allowedExactHosts: TERABOX_SHARE_HOSTS,
        headers,
        timeoutMs: 12_000,
      },
    );
    const updatedCookies = mergeCookies(cookieHeader, response);
    const json = (await response.json().catch(() => null)) as {
      errno?: number;
      share_id?: string | number;
      shareid?: string | number;
      uk?: string | number;
      list?: RawTeraboxItem[];
    } | null;
    if (json?.errno === 0 && Array.isArray(json.list) && json.list.length > 0) {
      const shareIdRaw = json.share_id ?? json.shareid;
      return {
        items: json.list,
        cookieHeader: updatedCookies,
        shareId: shareIdRaw !== undefined ? String(shareIdRaw) : undefined,
        uk: json.uk !== undefined ? String(json.uk) : undefined,
      };
    }
  } catch {
    /* ignore share/list error */
  }
  return null;
}

async function resolveViaTeraboxShortUrlInfo(
  surl: string,
  originHost: string,
  canonicalUrl: string,
  pwd?: string,
): Promise<CachedTeraboxEntry | null> {
  const { withPrefix, withoutPrefix } = normalizeSurlVariants(surl);
  const allowedDownloadSuffixes = getAllowedTeraboxDownloadSuffixes();
  const hostsToTry = Array.from(
    new Set([
      "dm.terabox.app",
      originHost,
      "www.terabox.app",
      "www.1024terabox.com",
      "www.teraboxapp.com",
      "www.terabox.com",
    ]),
  ).filter((h) => TERABOX_SHARE_HOSTS.has(h));

  let cookieHeader = getBaseCookieHeader();

  for (const host of hostsToTry) {
    try {
      if (pwd?.trim()) {
        cookieHeader = await tryUnlockPasscode(host, withoutPrefix, pwd, cookieHeader);
      }

      // First try fetching share page to collect session cookies, jsToken, bdsToken, sign & dp-logid
      let jsToken: string | undefined;
      let bdsToken: string | undefined;
      let logId: string | undefined;
      let randsk: string | undefined;
      let shareId: string | undefined;
      let uk: string | undefined;
      let sign: string | undefined;
      let timestamp: string | undefined;
      let baseList: RawTeraboxItem[] = [];
      const pagePath = host.startsWith("dm.")
        ? `https://${host}/sharing/link?surl=${encodeURIComponent(withoutPrefix)}`
        : `https://${host}/s/${encodeURIComponent(withPrefix)}`;
      try {
        const pageHeaders: Record<string, string> = {
          "User-Agent": BROWSER_USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
        };
        if (cookieHeader) pageHeaders.Cookie = cookieHeader;

        const { response: pageRes } = await safeFetchWithRedirectAllowlist(pagePath, {
          allowedExactHosts: TERABOX_SHARE_HOSTS,
          headers: pageHeaders,
          timeoutMs: 12_000,
        });
        cookieHeader = mergeCookies(cookieHeader, pageRes);
        const html = await pageRes.text();
        const tokens = extractTeraboxPageTokens(html);
        jsToken = tokens.jsToken;
        bdsToken = tokens.bdsToken;
        logId = tokens.logId;
        randsk = tokens.randsk;
        if (tokens.shareId) shareId = tokens.shareId;
        if (tokens.uk) uk = tokens.uk;
        if (tokens.sign) sign = tokens.sign;
        if (tokens.timestamp) timestamp = tokens.timestamp;
      } catch {
        /* continue even if share page scrape fails */
      }

      // Try /share/list first (works reliably on dm.terabox.app even when shorturlinfo hits dragdrop,
      // and directly returns dlink when TERABOX_COOKIE is configured)
      const directList = await fetchShareListItems(
        host,
        withoutPrefix,
        withPrefix,
        cookieHeader,
        jsToken,
        undefined,
        logId,
      );
      if (directList && directList.items.length > 0) {
        cookieHeader = directList.cookieHeader;
        shareId = directList.shareId;
        uk = directList.uk;
        baseList = directList.items;
      }

      // Also try /api/shorturlinfo if /share/list returned nothing or lacked sign/timestamp/dlink
      const listHasDlink = baseList.some((item) => Boolean(item.dlink || item.download_link));
      if (baseList.length === 0 || !listHasDlink) {
        const infoUrl = `https://${host}/api/shorturlinfo?app_id=250528&web=1&channel=dubox&clienttype=0&shorturl=${encodeURIComponent(withPrefix)}&root=1`;
        const apiHeaders: Record<string, string> = {
          "User-Agent": BROWSER_USER_AGENT,
          Accept: "application/json, text/plain, */*",
          Referer: `https://${host}/s/${encodeURIComponent(withPrefix)}`,
        };
        if (cookieHeader) apiHeaders.Cookie = cookieHeader;

        try {
          const { response } = await safeFetchWithRedirectAllowlist(infoUrl, {
            allowedExactHosts: TERABOX_SHARE_HOSTS,
            headers: apiHeaders,
            timeoutMs: 15_000,
          });
          cookieHeader = mergeCookies(cookieHeader, response);

          if (response.ok) {
            const data = (await response.json().catch(() => null)) as {
              errno?: number;
              shareid?: string | number;
              uk?: string | number;
              sign?: string;
              timestamp?: string | number;
              list?: RawTeraboxItem[];
            } | null;

            if (data) {
              if (data.errno === -9 || data.errno === -62 || data.errno === 105) {
                throw new TeraboxPasscodeRequiredError();
              }
              if (data.errno === 0 && Array.isArray(data.list) && data.list.length > 0) {
                if (data.shareid) shareId = String(data.shareid);
                if (data.uk) uk = String(data.uk);
                if (data.sign) sign = data.sign;
                if (data.timestamp) timestamp = String(data.timestamp);
                if (baseList.length === 0) {
                  baseList = data.list;
                } else {
                  const byFsId = new Map<string, RawTeraboxItem>();
                  for (const child of data.list) {
                    if (child.fs_id !== undefined) byFsId.set(String(child.fs_id), child);
                  }
                  for (const item of baseList) {
                    const matched = item.fs_id !== undefined ? byFsId.get(String(item.fs_id)) : undefined;
                    if (matched?.dlink && !item.dlink) item.dlink = matched.dlink;
                  }
                }
              }
            }
          }
        } catch (infoErr) {
          if (infoErr instanceof TeraboxPasscodeRequiredError) throw infoErr;
        }
      }

      if (baseList.length === 0) continue;

      const rawItems: RawTeraboxItem[] = [];
      for (const item of baseList) {
        if (Number(item.isdir) === 1 && item.path) {
          const dirResult = await fetchShareListItems(
            host,
            withoutPrefix,
            withPrefix,
            cookieHeader,
            jsToken,
            item.path,
            logId,
          );
          if (dirResult) {
            cookieHeader = dirResult.cookieHeader;
            for (const child of dirResult.items) {
              if (Number(child.isdir) !== 1) rawItems.push(child);
            }
          }
        } else {
          rawItems.push(item);
        }
        if (rawItems.length >= MAX_FILES_PER_SHARE) break;
      }

      const files = rawItems
        .slice(0, MAX_FILES_PER_SHARE)
        .map((item, idx) => mapRawItemToFile(item, allowedDownloadSuffixes, idx + 1))
        .filter((f): f is InternalTeraboxFile => f !== null);

      if (files.length === 0) continue;

      return {
        expiresAt: Date.now() + CACHE_TTL_MS,
        info: buildShareInfo(withPrefix, canonicalUrl, files),
        files,
        shareId,
        uk,
        sign,
        timestamp,
        jsToken,
        bdsToken,
        logId,
        randsk,
        cookieHeader,
        pwd: pwd?.trim() || undefined,
        originHost: host,
      };
    } catch (err) {
      if (err instanceof TeraboxPasscodeRequiredError) throw err;
      logger.debug({ err, host, surl }, "terabox: direct share resolution attempt failed");
    }
  }

  return null;
}

async function fetchFromExternalTeraboxEndpoint(
  endpointUrl: string,
  allowedHost: string,
  shareUrl: string,
  surl: string,
): Promise<CachedTeraboxEntry | null> {
  const allowedDownloadSuffixes = getAllowedTeraboxDownloadSuffixes();

  try {
    const { response } = await safeFetchWithRedirectAllowlist(endpointUrl, {
      allowedExactHosts: new Set([allowedHost]),
      headers: {
        "User-Agent": BROWSER_USER_AGENT,
        Accept: "application/json, text/plain, */*",
      },
      timeoutMs: 20_000,
    });
    if (!response.ok) return null;

    const payload = (await response.json().catch(() => null)) as unknown;
    const rawItems = extractRawItemsFromExternalPayload(payload);
    if (rawItems.length === 0) return null;

    const files = rawItems
      .slice(0, MAX_FILES_PER_SHARE)
      .map((item, idx) => mapRawItemToFile(item, allowedDownloadSuffixes, idx + 1))
      .filter((f): f is InternalTeraboxFile => f !== null);

    if (files.length === 0) return null;

    return {
      expiresAt: Date.now() + CACHE_TTL_MS,
      info: buildShareInfo(surl, shareUrl, files),
      files,
      originHost: allowedHost,
    };
  } catch (err) {
    logger.warn({ err, allowedHost }, "terabox: external resolver endpoint failed");
    return null;
  }
}

async function resolveViaConfiguredApi(
  shareUrl: string,
  surl: string,
  pwd?: string,
): Promise<CachedTeraboxEntry | null> {
  const customApi = process.env.TERABOX_API_URL?.trim();
  if (!customApi) return null;

  let endpoint: URL;
  try {
    endpoint = new URL(customApi);
    if (endpoint.protocol !== "https:" && endpoint.protocol !== "http:") return null;
  } catch {
    return null;
  }

  endpoint.searchParams.set("url", shareUrl);
  if (pwd?.trim()) endpoint.searchParams.set("pwd", pwd.trim());
  return fetchFromExternalTeraboxEndpoint(
    endpoint.toString(),
    endpoint.hostname.toLowerCase(),
    shareUrl,
    surl,
  );
}

async function resolveViaPlayTerabox(
  shareUrl: string,
  surl: string,
  pwd?: string,
): Promise<CachedTeraboxEntry | null> {
  const allowedDownloadSuffixes = getAllowedTeraboxDownloadSuffixes();
  try {
    const timestamp = Math.floor(Date.now() / 1000);
    const token = createHash("md5")
      .update(`${PLAYTERABOX_TOKEN_SALT}${timestamp}/api/stream.php`)
      .digest("hex");
    const endpoint = `https://${PLAYTERABOX_HOST}/api/fetch-video?token=${token}&t=${timestamp}`;
    const bodyPayload: Record<string, string> = {
      url: shareUrl,
      provider: "teraboxdl",
    };
    if (pwd?.trim()) bodyPayload.pwd = pwd.trim();

    const { response } = await safeFetchWithRedirectAllowlist(endpoint, {
      allowedExactHosts: new Set([PLAYTERABOX_HOST]),
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/plain, */*",
        "User-Agent": BROWSER_USER_AGENT,
        Origin: `https://${PLAYTERABOX_HOST}`,
        Referer: `https://${PLAYTERABOX_HOST}/`,
      },
      body: JSON.stringify(bodyPayload),
      timeoutMs: 20_000,
    });
    if (!response.ok) return null;

    const payload = (await response.json().catch(() => null)) as unknown;
    const rawItems = extractRawItemsFromExternalPayload(payload);
    if (rawItems.length === 0) return null;

    const files = rawItems
      .slice(0, MAX_FILES_PER_SHARE)
      .map((item, idx) => mapRawItemToFile(item, allowedDownloadSuffixes, idx + 1))
      .filter((f): f is InternalTeraboxFile => f !== null);

    if (files.length === 0) return null;

    return {
      expiresAt: Date.now() + CACHE_TTL_MS,
      info: buildShareInfo(surl, shareUrl, files),
      files,
      originHost: PLAYTERABOX_HOST,
    };
  } catch (err) {
    logger.warn({ err, host: PLAYTERABOX_HOST }, "terabox: playterabox resolver failed");
    return null;
  }
}

async function resolveViaBuiltinResolvers(
  shareUrl: string,
  surl: string,
  pwd?: string,
): Promise<CachedTeraboxEntry | null> {
  // Primary built-in public direct-download resolver
  const viaPlayTerabox = await resolveViaPlayTerabox(shareUrl, surl, pwd);
  if (viaPlayTerabox && viaPlayTerabox.files.some((f) => Boolean(f.dlink))) {
    return viaPlayTerabox;
  }

  for (const resolver of BUILTIN_TERABOX_RESOLVER_ENDPOINTS) {
    const result = await fetchFromExternalTeraboxEndpoint(
      resolver.buildUrl(shareUrl, pwd),
      resolver.host,
      shareUrl,
      surl,
    );
    if (result && result.files.some((f) => Boolean(f.dlink))) {
      return result;
    }
  }
  return null;
}

async function resolveTeraboxEntry(
  rawUrl: string,
  pwd?: string,
): Promise<CachedTeraboxEntry | null> {
  const cleaned = extractFirstHttpUrl(rawUrl);
  if (!isTeraboxUrl(cleaned)) return null;

  const cacheKey = `${cleaned}::${pwd?.trim() ?? ""}`;
  const cached = teraboxCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached;

  const existing = teraboxInFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<CachedTeraboxEntry | null> => {
    const target = await resolveShortUrlTarget(cleaned);
    if (!target) return null;

    const direct = await resolveViaTeraboxShortUrlInfo(
      target.surl,
      target.originHost,
      target.canonicalUrl,
      pwd,
    );
    if (direct) {
      setTeraboxCacheEntry(cacheKey, direct);
      return direct;
    }

    const viaApi = await resolveViaConfiguredApi(target.canonicalUrl, target.surl, pwd);
    if (viaApi) {
      setTeraboxCacheEntry(cacheKey, viaApi);
      return viaApi;
    }

    const viaBuiltin = await resolveViaBuiltinResolvers(target.canonicalUrl, target.surl, pwd);
    if (viaBuiltin) {
      setTeraboxCacheEntry(cacheKey, viaBuiltin);
      return viaBuiltin;
    }

    return null;
  })();

  teraboxInFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    teraboxInFlight.delete(cacheKey);
  }
}

export async function fetchTeraboxInfo(
  url: string,
  pwd?: string,
): Promise<TeraboxShareInfo | null> {
  const entry = await resolveTeraboxEntry(url, pwd);
  return entry?.info ?? null;
}

function pickMatchingExternalDlink(
  externalEntry: CachedTeraboxEntry | null,
  targetFile: InternalTeraboxFile,
  totalFilesInEntry: number,
  allowedDownloadSuffixes: string[],
): string | null {
  if (!externalEntry) return null;
  const byFsId = externalEntry.files.find((f) => f.fsId === targetFile.fsId && f.dlink);
  const byName = externalEntry.files.find(
    (f) => f.filename.toLowerCase() === targetFile.filename.toLowerCase() && f.dlink,
  );
  const singleFallback =
    totalFilesInEntry === 1 || externalEntry.files.length === 1
      ? externalEntry.files.find((f) => Boolean(f.dlink))
      : undefined;

  const candidate = byFsId?.dlink ?? byName?.dlink ?? singleFallback?.dlink ?? null;
  if (!candidate) return null;
  const safe = parseSafeHttpUrl(candidate, undefined, allowedDownloadSuffixes);
  return safe ? safe.toString() : null;
}

async function fetchFreshDownloadLink(
  entry: CachedTeraboxEntry,
  file: InternalTeraboxFile,
  forceRefresh = false,
  excludeLinks?: ReadonlySet<string>,
): Promise<string | null> {
  const allowedDownloadSuffixes = getAllowedTeraboxDownloadSuffixes();
  const isAcceptable = (url: string | null): url is string =>
    Boolean(url && !excludeLinks?.has(url));

  // Tier 1: Cached dlink from shorturlinfo / share/list
  if (!forceRefresh && file.dlink) {
    const safe = parseSafeHttpUrl(file.dlink, undefined, allowedDownloadSuffixes);
    if (safe && isAcceptable(safe.toString())) return safe.toString();
  }

  // Tier 2 & Tier 3: Direct authenticated TeraBox /share/list, /api/sharedownload, and /share/download.
  // TeraBox CDN enforces an active `ndus` session cookie (otherwise returning 403 error_code 31045),
  // so only run these loops when `ndus` is configured; otherwise jump straight to fast resolvers!
  const effectiveCookie = entry.cookieHeader || getBaseCookieHeader();
  const hasNdusCookie = /(?:^|;\s*)ndus=[^;\s]+/i.test(effectiveCookie);

  if (hasNdusCookie) {
    const { withPrefix, withoutPrefix } = normalizeSurlVariants(entry.info.shortUrl);
    const shareHosts = Array.from(
      new Set([entry.originHost, "dm.terabox.app", "www.terabox.app", "www.1024terabox.com", "www.teraboxapp.com"]),
    ).filter((h) => TERABOX_SHARE_HOSTS.has(h));

    for (const host of shareHosts) {
      const listResult = await fetchShareListItems(
        host,
        withoutPrefix,
        withPrefix,
        effectiveCookie,
        entry.jsToken,
        undefined,
        entry.logId,
      );
      if (!listResult) continue;
      entry.cookieHeader = listResult.cookieHeader;
      const matched = listResult.items.find(
        (item) =>
          String(item.fs_id ?? "") === file.fsId ||
          (item.server_filename ?? "").trim().toLowerCase() === file.filename.toLowerCase(),
      );
      const rawListLink = matched?.dlink ?? matched?.download_link ?? null;
      if (rawListLink) {
        const safe = parseSafeHttpUrl(rawListLink, undefined, allowedDownloadSuffixes);
        if (safe && isAcceptable(safe.toString())) {
          file.dlink = safe.toString();
          return safe.toString();
        }
      }
    }

    if (entry.shareId && entry.uk && entry.sign && entry.timestamp) {
      const extraJson = entry.randsk
        ? JSON.stringify({ sekey: decodeURIComponent(entry.randsk) })
        : undefined;
      for (const host of shareHosts.slice(0, 3)) {
        for (const endpointPath of ["/api/sharedownload", "/share/download"] as const) {
          const queryParams = new URLSearchParams({
            app_id: "250528",
            web: "1",
            channel: "dubox",
            clienttype: "0",
            sign: entry.sign,
            timestamp: entry.timestamp,
          });
          if (entry.jsToken) queryParams.set("jsToken", entry.jsToken);
          if (entry.bdsToken) queryParams.set("bdstoken", entry.bdsToken);
          if (endpointPath === "/share/download") {
            queryParams.set("shareid", entry.shareId);
            queryParams.set("uk", entry.uk);
            queryParams.set("primaryid", entry.shareId);
            queryParams.set("product", "share");
          }

          const formBody = new URLSearchParams({
            encrypt: "0",
            product: "share",
            uk: entry.uk,
            primaryid: entry.shareId,
            fid_list: `[${file.fsId}]`,
          });
          if (extraJson) formBody.set("extra", extraJson);

          try {
            const { response } = await safeFetchWithRedirectAllowlist(
              `https://${host}${endpointPath}?${queryParams.toString()}`,
              {
                allowedExactHosts: TERABOX_SHARE_HOSTS,
                method: "POST",
                body: formBody.toString(),
                headers: {
                  "User-Agent": BROWSER_USER_AGENT,
                  Accept: "application/json, text/plain, */*",
                  "Content-Type": "application/x-www-form-urlencoded",
                  Referer: `https://${host}/s/${encodeURIComponent(entry.info.shortUrl)}`,
                  Origin: `https://${host}`,
                  Cookie: entry.cookieHeader || effectiveCookie,
                },
                timeoutMs: 12_000,
              },
            );
            const json = (await response.json().catch(() => null)) as {
              errno?: number;
              list?: Array<{ dlink?: string }>;
              dlink?: string;
            } | null;
            const rawLink = json?.list?.[0]?.dlink ?? json?.dlink;
            if (rawLink) {
              const safe = parseSafeHttpUrl(rawLink, undefined, allowedDownloadSuffixes);
              if (safe && isAcceptable(safe.toString())) {
                file.dlink = safe.toString();
                return safe.toString();
              }
            }
          } catch (err) {
            logger.debug({ err, host, endpointPath, fsId: file.fsId }, "terabox: direct download link fetch failed");
          }
        }
      }
    }
  }

  // Tier 4: Configured TERABOX_API_URL fallback (even when shorturlinfo succeeded for metadata)
  const viaConfigured = await resolveViaConfiguredApi(
    entry.info.canonicalUrl,
    entry.info.shortUrl,
    entry.pwd,
  );
  const configuredLink = pickMatchingExternalDlink(
    viaConfigured,
    file,
    entry.files.length,
    allowedDownloadSuffixes,
  );
  if (isAcceptable(configuredLink)) {
    file.dlink = configuredLink;
    return configuredLink;
  }

  // Tier 5: Built-in allowlisted public direct-link resolver fallback (PlayTeraBox -> wdzone)
  const viaBuiltin = await resolveViaBuiltinResolvers(
    entry.info.canonicalUrl,
    entry.info.shortUrl,
    entry.pwd,
  );
  const builtinLink = pickMatchingExternalDlink(
    viaBuiltin,
    file,
    entry.files.length,
    allowedDownloadSuffixes,
  );
  if (isAcceptable(builtinLink)) {
    file.dlink = builtinLink;
    return builtinLink;
  }

  return null;
}

export async function streamTeraboxFile(
  url: string,
  res: ExpressResponse,
  options: { fsId?: string; pwd?: string; range?: string; signal?: AbortSignal },
): Promise<void> {
  const entry = await resolveTeraboxEntry(url, options.pwd);
  if (!entry || entry.files.length === 0) {
    res.status(404).json({
      error: "Could not find downloadable files for this TeraBox share link.",
    });
    return;
  }

  const targetFile = options.fsId
    ? entry.files.find((f) => f.fsId === options.fsId)
    : entry.files[0];

  if (!targetFile) {
    res.status(404).json({ error: "The requested file was not found in this TeraBox share." });
    return;
  }

  const cleanedUrl = extractFirstHttpUrl(url);
  const cacheKey = `${cleanedUrl}::${options.pwd?.trim() ?? ""}`;
  const safeRange =
    options.range && /^bytes=\d+-\d*$/i.test(options.range.trim())
      ? options.range.trim()
      : undefined;

  const allowedDownloadSuffixes = getAllowedTeraboxDownloadSuffixes();
  const effectiveCookie = entry.cookieHeader || getBaseCookieHeader();
  const buildDownloadHeaders = (link: string): Record<string, string> => {
    const hdrs: Record<string, string> = {
      "User-Agent": BROWSER_USER_AGENT,
      Accept: "*/*",
    };
    if (safeRange) {
      hdrs.Range = safeRange;
    }
    const isTeraboxCdn = TERABOX_CDN_SUFFIXES.some((suffix) => {
      try {
        const h = new URL(link).hostname.toLowerCase();
        return h === suffix || h.endsWith(`.${suffix}`);
      } catch {
        return false;
      }
    });
    if (isTeraboxCdn) {
      hdrs.Referer = `https://${TERABOX_SHARE_HOSTS.has(entry.originHost) ? entry.originHost : "www.terabox.app"}/`;
      if (effectiveCookie) {
        hdrs.Cookie = effectiveCookie;
      }
    }
    return hdrs;
  };

  const fetchUpstream = async (link: string) =>
    safeFetchWithRedirectAllowlist(link, {
      allowedSuffixes: allowedDownloadSuffixes,
      headers: buildDownloadHeaders(link),
      timeoutMs: 300_000,
      maxRedirects: 8,
      signal: options.signal,
    });

  const isTextLikeExtension = ["txt", "md", "csv", "json", "html", "htm", "xml"].includes(
    targetFile.extension.toLowerCase(),
  );

  const isInvalidPayload = (resp: Response): boolean => {
    if (!resp.ok || !resp.body) return true;
    const ct = (resp.headers.get("content-type") ?? "").toLowerCase();
    if (ct.includes("text/html") || ct.includes("application/json")) return true;
    if (!isTextLikeExtension && ct.includes("text/plain")) return true;
    return false;
  };

  const hasServerSessionConfig = Boolean(getBaseCookieHeader() || process.env.TERABOX_API_URL?.trim());
  const sessionRequiredError =
    "TeraBox requires an active server session to download files directly right now. Set TERABOX_COOKIE (ndus) or TERABOX_API_URL on the server, or open the link directly in TeraBox.";

  const triedLinks = new Set<string>();
  let downloadLink = await fetchFreshDownloadLink(entry, targetFile, false, triedLinks);
  if (!downloadLink) {
    teraboxCache.delete(cacheKey);
    res.status(hasServerSessionConfig ? 502 : 503).json({
      error: hasServerSessionConfig
        ? "Could not obtain a direct download link for this TeraBox file right now. The server session cookie may have expired."
        : sessionRequiredError,
      requiresServerSession: !hasServerSessionConfig,
      openShareUrl: entry.info.canonicalUrl,
    });
    return;
  }
  triedLinks.add(downloadLink);

  let { response } = await fetchUpstream(downloadLink);

  if (isInvalidPayload(response)) {
    await response.body?.cancel().catch(() => {});
    targetFile.dlink = null;
    const refreshedLink = await fetchFreshDownloadLink(entry, targetFile, true, triedLinks);
    if (refreshedLink) {
      triedLinks.add(refreshedLink);
      downloadLink = refreshedLink;
      ({ response } = await fetchUpstream(downloadLink));
    }
  }

  if (!response.ok || !response.body) {
    const errText = await response.text().catch(() => "");
    targetFile.dlink = null;
    teraboxCache.delete(cacheKey);
    const isAuthBlock =
      response.status === 403 ||
      errText.includes("31045") ||
      errText.toLowerCase().includes("user not exists");
    res.status(isAuthBlock && !hasServerSessionConfig ? 503 : 502).json({
      error: isAuthBlock
        ? hasServerSessionConfig
          ? "TeraBox rejected the current server session cookie (error 31045). Please refresh TERABOX_COOKIE on the server."
          : sessionRequiredError
        : `TeraBox file server returned HTTP ${response.status}. The link may have expired or hit a rate limit.`,
      requiresServerSession: isAuthBlock,
      openShareUrl: entry.info.canonicalUrl,
    });
    return;
  }

  if (isInvalidPayload(response)) {
    await response.body.cancel().catch(() => {});
    targetFile.dlink = null;
    teraboxCache.delete(cacheKey);
    res.status(hasServerSessionConfig ? 502 : 503).json({
      error: hasServerSessionConfig
        ? "TeraBox returned a verification page instead of the file. Please refresh TERABOX_COOKIE or try again later."
        : sessionRequiredError,
      requiresServerSession: !hasServerSessionConfig,
      openShareUrl: entry.info.canonicalUrl,
    });
    return;
  }

  const { filename } = sanitizeDownloadFilename(
    targetFile.filename,
    "terabox_file",
    targetFile.extension,
  );
  const contentType = targetFile.mimeType || inferMimeTypeFromExtension(targetFile.extension);
  const contentLength = response.headers.get("content-length");
  const contentRange = response.headers.get("content-range");

  if (response.status === 206 && contentRange) {
    res.status(206);
    res.setHeader("Content-Range", contentRange);
  }
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Type", contentType);
  res.setHeader(
    "Content-Disposition",
    `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (contentLength && /^\d+$/.test(contentLength)) {
    res.setHeader("Content-Length", contentLength);
  }

  const webStream = response.body as unknown as import("stream/web").ReadableStream;
  await pipeline(Readable.fromWeb(webStream), res);
}
