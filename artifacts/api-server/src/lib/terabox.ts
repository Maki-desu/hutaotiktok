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
]);

const TERABOX_CDN_SUFFIXES = [
  "terabox.com",
  "1024terabox.com",
  "1024tera.com",
  "teraboxapp.com",
  "teraboxcdn.com",
  "terabox.app",
  "baidupcs.com",
  "duboxcdn.com",
  "nephobox.com",
  "4funbox.com",
  "4funbox.co",
  "freeterabox.com",
  "teraboxlink.com",
  "terasharelink.com",
  "mirrobox.com",
  "momerybox.com",
  "tibibox.com",
  "terabox.fun",
  "teraboxshare.com",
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
  cookieHeader?: string;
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

function getAllowedDownloadSuffixes(): string[] {
  const suffixes: string[] = [...TERABOX_CDN_SUFFIXES];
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
  return suffixes;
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
  size?: string | number;
  isdir?: string | number;
  path?: string;
  dlink?: string;
  download_link?: string;
  direct_link?: string;
  thumbs?: {
    url3?: string;
    url2?: string;
    url1?: string;
    icon?: string;
  };
  thumbnail?: string;
}

function mapRawItemToFile(
  item: RawTeraboxItem,
  allowedDownloadSuffixes: string[],
  fallbackIdx: number,
): InternalTeraboxFile | null {
  const rawName = (item.server_filename ?? item.filename ?? item.file_name ?? "").trim();
  if (!rawName) return null;

  const { filename, extension } = sanitizeDownloadFilename(rawName, `terabox_file_${fallbackIdx}`, "bin");
  const sizeNum = Number(item.size ?? 0);
  const sizeBytes = Number.isFinite(sizeNum) && sizeNum > 0 ? Math.floor(sizeNum) : 0;

  const rawThumb =
    item.thumbs?.url3 ??
    item.thumbs?.url2 ??
    item.thumbs?.url1 ??
    item.thumbs?.icon ??
    item.thumbnail ??
    null;
  const thumbnail = isSafeDisplayThumbnailUrl(rawThumb, allowedDownloadSuffixes);

  const rawDlink = item.dlink ?? item.download_link ?? item.direct_link ?? null;
  let safeDlink: string | null = null;
  if (typeof rawDlink === "string" && rawDlink.trim()) {
    const validated = parseSafeHttpUrl(rawDlink, undefined, allowedDownloadSuffixes);
    if (validated) safeDlink = validated.toString();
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

async function resolveViaTeraboxShortUrlInfo(
  surl: string,
  originHost: string,
  canonicalUrl: string,
  pwd?: string,
): Promise<CachedTeraboxEntry | null> {
  const { withPrefix, withoutPrefix } = normalizeSurlVariants(surl);
  const allowedDownloadSuffixes = getAllowedDownloadSuffixes();
  const hostsToTry = Array.from(new Set([originHost, "www.1024terabox.com", "www.terabox.com"]));

  let cookieHeader = getBaseCookieHeader();

  for (const host of hostsToTry) {
    try {
      if (pwd?.trim()) {
        cookieHeader = await tryUnlockPasscode(host, withoutPrefix, pwd, cookieHeader);
      }

      // First try fetching share page to collect session cookies & jsToken
      let jsToken: string | undefined;
      try {
        const pageHeaders: Record<string, string> = {
          "User-Agent": BROWSER_USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
        };
        if (cookieHeader) pageHeaders.Cookie = cookieHeader;

        const { response: pageRes } = await safeFetchWithRedirectAllowlist(
          `https://${host}/s/${encodeURIComponent(withPrefix)}`,
          {
            allowedExactHosts: TERABOX_SHARE_HOSTS,
            headers: pageHeaders,
            timeoutMs: 12_000,
          },
        );
        cookieHeader = mergeCookies(cookieHeader, pageRes);
        const html = await pageRes.text();
        const jsTokenMatch =
          html.match(/fn%28%22([A-Fa-f0-9]{20,})%22%29/) ??
          html.match(/jsToken\s*=\s*["']([A-Fa-f0-9]{20,})["']/);
        if (jsTokenMatch?.[1]) {
          jsToken = jsTokenMatch[1];
        }
      } catch {
        /* continue to shorturlinfo even if share page scrape fails */
      }

      const infoUrl = `https://${host}/api/shorturlinfo?app_id=250528&web=1&channel=dubox&clienttype=0&shorturl=${encodeURIComponent(withPrefix)}&root=1`;
      const apiHeaders: Record<string, string> = {
        "User-Agent": BROWSER_USER_AGENT,
        Accept: "application/json, text/plain, */*",
        Referer: `https://${host}/s/${encodeURIComponent(withPrefix)}`,
      };
      if (cookieHeader) apiHeaders.Cookie = cookieHeader;

      const { response } = await safeFetchWithRedirectAllowlist(infoUrl, {
        allowedExactHosts: TERABOX_SHARE_HOSTS,
        headers: apiHeaders,
        timeoutMs: 15_000,
      });
      cookieHeader = mergeCookies(cookieHeader, response);

      if (!response.ok) continue;
      const data = (await response.json().catch(() => null)) as {
        errno?: number;
        shareid?: string | number;
        uk?: string | number;
        sign?: string;
        timestamp?: string | number;
        list?: RawTeraboxItem[];
      } | null;

      if (!data) continue;
      if (data.errno === -9 || data.errno === -62 || data.errno === 105) {
        throw new TeraboxPasscodeRequiredError();
      }
      if (data.errno !== 0 || !Array.isArray(data.list) || data.list.length === 0) {
        continue;
      }

      const rawItems: RawTeraboxItem[] = [];
      for (const item of data.list) {
        if (Number(item.isdir) === 1 && item.path) {
          // Expand one folder level via /share/list
          try {
            const listParams = new URLSearchParams({
              app_id: "250528",
              web: "1",
              channel: "dubox",
              clienttype: "0",
              shorturl: withoutPrefix,
              dir: item.path,
              page: "1",
              num: String(MAX_FILES_PER_SHARE),
              order: "name",
              desc: "0",
            });
            if (jsToken) listParams.set("jsToken", jsToken);
            const { response: dirRes } = await safeFetchWithRedirectAllowlist(
              `https://${host}/share/list?${listParams.toString()}`,
              {
                allowedExactHosts: TERABOX_SHARE_HOSTS,
                headers: apiHeaders,
                timeoutMs: 12_000,
              },
            );
            const dirJson = (await dirRes.json().catch(() => null)) as {
              errno?: number;
              list?: RawTeraboxItem[];
            } | null;
            if (dirJson?.errno === 0 && Array.isArray(dirJson.list)) {
              for (const child of dirJson.list) {
                if (Number(child.isdir) !== 1) rawItems.push(child);
              }
            }
          } catch {
            /* skip unreadable subfolder */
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
        shareId: data.shareid ? String(data.shareid) : undefined,
        uk: data.uk ? String(data.uk) : undefined,
        sign: data.sign,
        timestamp: data.timestamp ? String(data.timestamp) : undefined,
        jsToken,
        cookieHeader,
        originHost: host,
      };
    } catch (err) {
      if (err instanceof TeraboxPasscodeRequiredError) throw err;
      logger.debug({ err, host, surl }, "terabox: direct shorturlinfo attempt failed");
    }
  }

  return null;
}

async function resolveViaConfiguredApi(
  shareUrl: string,
  surl: string,
  pwd?: string,
): Promise<CachedTeraboxEntry | null> {
  const customApi = process.env.TERABOX_API_URL?.trim();
  if (!customApi) return null;

  let apiOriginHost: string;
  try {
    const parsedApi = new URL(customApi);
    if (parsedApi.protocol !== "https:" && parsedApi.protocol !== "http:") return null;
    apiOriginHost = parsedApi.hostname.toLowerCase();
  } catch {
    return null;
  }

  const allowedDownloadSuffixes = getAllowedDownloadSuffixes();

  try {
    const endpoint = new URL(customApi);
    endpoint.searchParams.set("url", shareUrl);
    if (pwd?.trim()) endpoint.searchParams.set("pwd", pwd.trim());

    const { response } = await safeFetchWithRedirectAllowlist(endpoint.toString(), {
      allowedExactHosts: new Set([apiOriginHost]),
      headers: {
        "User-Agent": BROWSER_USER_AGENT,
        Accept: "application/json",
      },
      timeoutMs: 20_000,
    });
    if (!response.ok) return null;

    const payload = (await response.json().catch(() => null)) as
      | RawTeraboxItem
      | { list?: RawTeraboxItem[]; files?: RawTeraboxItem[]; data?: RawTeraboxItem | RawTeraboxItem[] }
      | null;
    if (!payload || typeof payload !== "object") return null;

    let rawItems: RawTeraboxItem[] = [];
    if ("list" in payload && Array.isArray(payload.list)) {
      rawItems = payload.list;
    } else if ("files" in payload && Array.isArray(payload.files)) {
      rawItems = payload.files;
    } else if ("data" in payload && Array.isArray(payload.data)) {
      rawItems = payload.data;
    } else if (
      "data" in payload &&
      payload.data &&
      typeof payload.data === "object" &&
      !Array.isArray(payload.data)
    ) {
      rawItems = [payload.data];
    } else {
      rawItems = [payload as RawTeraboxItem];
    }

    const files = rawItems
      .slice(0, MAX_FILES_PER_SHARE)
      .map((item, idx) => mapRawItemToFile(item, allowedDownloadSuffixes, idx + 1))
      .filter((f): f is InternalTeraboxFile => f !== null);

    if (files.length === 0) return null;

    return {
      expiresAt: Date.now() + CACHE_TTL_MS,
      info: buildShareInfo(surl, shareUrl, files),
      files,
      originHost: apiOriginHost,
    };
  } catch (err) {
    logger.warn({ err }, "terabox: configured TERABOX_API_URL failed");
    return null;
  }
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

async function fetchFreshDownloadLink(
  entry: CachedTeraboxEntry,
  file: InternalTeraboxFile,
  forceRefresh = false,
): Promise<string | null> {
  const allowedDownloadSuffixes = getAllowedDownloadSuffixes();

  if (!forceRefresh && file.dlink) {
    const safe = parseSafeHttpUrl(file.dlink, undefined, allowedDownloadSuffixes);
    if (safe) return safe.toString();
  }

  if (entry.shareId && entry.uk && entry.sign && entry.timestamp) {
    const params = new URLSearchParams({
      app_id: "250528",
      web: "1",
      channel: "dubox",
      clienttype: "0",
      sign: entry.sign,
      timestamp: entry.timestamp,
      shareid: entry.shareId,
      uk: entry.uk,
      fid_list: `[${file.fsId}]`,
      primaryid: entry.shareId,
      product: "share",
    });
    if (entry.jsToken) params.set("jsToken", entry.jsToken);

    const headers: Record<string, string> = {
      "User-Agent": BROWSER_USER_AGENT,
      Accept: "application/json",
      Referer: `https://${entry.originHost}/s/${encodeURIComponent(entry.info.shortUrl)}`,
    };
    if (entry.cookieHeader) headers.Cookie = entry.cookieHeader;

    try {
      const { response } = await safeFetchWithRedirectAllowlist(
        `https://${entry.originHost}/share/download?${params.toString()}`,
        {
          allowedExactHosts: TERABOX_SHARE_HOSTS,
          headers,
          timeoutMs: 15_000,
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
        if (safe) {
          file.dlink = safe.toString();
          return safe.toString();
        }
      }
    } catch (err) {
      logger.warn({ err, fsId: file.fsId }, "terabox: share/download link refresh failed");
    }
  }

  return null;
}

export async function streamTeraboxFile(
  url: string,
  res: ExpressResponse,
  options: { fsId?: string; pwd?: string; signal?: AbortSignal },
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
  const hadCachedLink = Boolean(targetFile.dlink);

  const allowedDownloadSuffixes = getAllowedDownloadSuffixes();
  const headers: Record<string, string> = {
    "User-Agent": BROWSER_USER_AGENT,
    Accept: "*/*",
    Referer: `https://${entry.originHost}/`,
  };
  if (entry.cookieHeader) {
    headers.Cookie = entry.cookieHeader;
  }

  const fetchUpstream = async (link: string) =>
    safeFetchWithRedirectAllowlist(link, {
      allowedSuffixes: allowedDownloadSuffixes,
      headers,
      timeoutMs: 300_000,
      maxRedirects: 8,
      signal: options.signal,
    });

  let downloadLink = await fetchFreshDownloadLink(entry, targetFile);
  if (!downloadLink) {
    teraboxCache.delete(cacheKey);
    res.status(502).json({
      error:
        "TeraBox requires an active download session for this file right now. Try again shortly or configure a TeraBox session cookie on the server.",
    });
    return;
  }

  let { response } = await fetchUpstream(downloadLink);
  const isInvalidPayload = (resp: Response): boolean => {
    if (!resp.ok || !resp.body) return true;
    const ct = (resp.headers.get("content-type") ?? "").toLowerCase();
    return ct.includes("text/html") || ct.includes("application/json");
  };

  if (isInvalidPayload(response) && hadCachedLink) {
    await response.body?.cancel().catch(() => {});
    targetFile.dlink = null;
    const refreshedLink = await fetchFreshDownloadLink(entry, targetFile, true);
    if (refreshedLink && refreshedLink !== downloadLink) {
      downloadLink = refreshedLink;
      ({ response } = await fetchUpstream(downloadLink));
    }
  }

  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    targetFile.dlink = null;
    teraboxCache.delete(cacheKey);
    res.status(502).json({
      error: `TeraBox file server returned HTTP ${response.status}. The link may have expired or hit a rate limit.`,
    });
    return;
  }

  const upstreamCt = (response.headers.get("content-type") ?? "").toLowerCase();
  if (upstreamCt.includes("text/html") || upstreamCt.includes("application/json")) {
    await response.body.cancel().catch(() => {});
    targetFile.dlink = null;
    teraboxCache.delete(cacheKey);
    res.status(502).json({
      error:
        "TeraBox returned a verification page instead of the file. It may require login or hit a download limit.",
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
