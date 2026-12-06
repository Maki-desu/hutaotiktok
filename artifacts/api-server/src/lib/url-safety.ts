import net from "node:net";

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);
const ALLOWED_PORTS = new Set(["", "80", "443"]);

export function extractFirstHttpUrl(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/https?:\/\/[^\s<>"']+/i);
  return (match?.[0] ?? trimmed).replace(/[),.;!?]+$/, "");
}

export function isPrivateOrReservedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return true;
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    // Disallow all raw IPv4 literals for outbound media fetching.
    return true;
  }
  if (ipVersion === 6) {
    // Disallow all raw IPv6 literals for outbound media fetching.
    return true;
  }

  // Also reject decimal/hex/octal obfuscated IP hostnames (e.g. 2130706433, 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return true;
  }

  return false;
}

export function matchesAllowedHost(
  hostname: string,
  allowedExactHosts?: ReadonlySet<string>,
  allowedSuffixes?: readonly string[],
): boolean {
  const host = hostname.toLowerCase();
  if (isPrivateOrReservedHost(host)) return false;

  if (allowedExactHosts?.has(host)) return true;
  if (allowedSuffixes) {
    for (const suffix of allowedSuffixes) {
      const normalized = suffix.toLowerCase();
      if (host === normalized || host.endsWith(`.${normalized}`)) {
        return true;
      }
    }
  }
  return false;
}

export function parseSafeHttpUrl(
  input: string,
  allowedExactHosts?: ReadonlySet<string>,
  allowedSuffixes?: readonly string[],
): URL | null {
  try {
    const parsed = new URL(extractFirstHttpUrl(input));
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return null;
    if (parsed.username || parsed.password) return null;
    if (!ALLOWED_PORTS.has(parsed.port)) return null;
    if (!matchesAllowedHost(parsed.hostname, allowedExactHosts, allowedSuffixes)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface SafeRedirectFetchOptions {
  allowedExactHosts?: ReadonlySet<string>;
  allowedSuffixes?: readonly string[];
  headers?: Record<string, string>;
  method?: "GET" | "POST" | "HEAD";
  body?: string;
  timeoutMs?: number;
  maxRedirects?: number;
  signal?: AbortSignal;
}

export async function safeFetchWithRedirectAllowlist(
  initialUrl: string,
  options: SafeRedirectFetchOptions,
): Promise<{ response: Response; finalUrl: string }> {
  const maxRedirects = options.maxRedirects ?? 6;
  const timeoutMs = options.timeoutMs ?? 20_000;
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validated = parseSafeHttpUrl(
      currentUrl,
      options.allowedExactHosts,
      options.allowedSuffixes,
    );
    if (!validated) {
      throw new Error("Blocked redirect or target URL outside allowed hosts.");
    }

    const signals: AbortSignal[] = [AbortSignal.timeout(timeoutMs)];
    if (options.signal) signals.push(options.signal);

    const response = await fetch(validated.toString(), {
      method: hop === 0 ? (options.method ?? "GET") : "GET",
      headers: options.headers,
      body: hop === 0 ? options.body : undefined,
      redirect: "manual",
      signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
    });

    const isRedirect = response.status >= 300 && response.status < 400;
    const location = response.headers.get("location");
    if (isRedirect && location) {
      try {
        await response.body?.cancel();
      } catch {
        /* ignore cancel error */
      }
      currentUrl = new URL(location, validated.toString()).toString();
      continue;
    }

    return { response, finalUrl: validated.toString() };
  }

  throw new Error("Too many redirects while fetching upstream resource.");
}

export function sanitizeDownloadFilename(
  rawName: string,
  fallbackBase: string,
  fallbackExt?: string,
): { filename: string; extension: string } {
  const cleaned = rawName
    .replace(/[\x00-\x1f\x7f]/g, "")
    .replace(/[<>:"/\\|?*]/g, " ")
    .replace(/\.\.+/g, ".")
    .replace(/\s+/g, " ")
    .trim();

  const strippedLeadingDots = cleaned.replace(/^\.+/, "").trim();
  const baseCandidate = strippedLeadingDots || fallbackBase;

  const dotIdx = baseCandidate.lastIndexOf(".");
  const hasValidExt =
    dotIdx > 0 &&
    dotIdx < baseCandidate.length - 1 &&
    /^[a-z0-9]{1,10}$/i.test(baseCandidate.slice(dotIdx + 1));

  if (hasValidExt) {
    const ext = baseCandidate.slice(dotIdx + 1).toLowerCase();
    const stem = baseCandidate.slice(0, dotIdx).trim().slice(0, 100) || fallbackBase;
    return {
      filename: `${stem}.${ext}`,
      extension: ext,
    };
  }

  const normalizedFallbackExt = (fallbackExt ?? "bin")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase() || "bin";
  const stem = baseCandidate.slice(0, 100) || fallbackBase;
  return {
    filename: `${stem}.${normalizedFallbackExt}`,
    extension: normalizedFallbackExt,
  };
}

export function inferMimeTypeFromExtension(ext: string): string {
  switch (ext.toLowerCase().replace(/^\./, "")) {
    case "apk":
      return "application/vnd.android.package-archive";
    case "xapk":
    case "apks":
    case "apkm":
    case "zip":
      return "application/zip";
    case "rar":
      return "application/vnd.rar";
    case "7z":
      return "application/x-7z-compressed";
    case "tar":
      return "application/x-tar";
    case "gz":
      return "application/gzip";
    case "pdf":
      return "application/pdf";
    case "mp4":
    case "m4v":
      return "video/mp4";
    case "webm":
      return "video/webm";
    case "mkv":
      return "video/x-matroska";
    case "mov":
      return "video/quicktime";
    case "mp3":
      return "audio/mpeg";
    case "m4a":
      return "audio/mp4";
    case "wav":
      return "audio/wav";
    case "flac":
      return "audio/flac";
    case "ogg":
    case "opus":
      return "audio/ogg";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "txt":
      return "text/plain; charset=utf-8";
    default:
      return "application/octet-stream";
  }
}

export function isSafeDisplayThumbnailUrl(
  input: unknown,
  allowedSuffixes?: readonly string[],
): string | null {
  if (typeof input !== "string" || !input.trim()) return null;
  try {
    const parsed = new URL(input.trim());
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (isPrivateOrReservedHost(parsed.hostname)) return null;
    if (allowedSuffixes && !matchesAllowedHost(parsed.hostname, undefined, allowedSuffixes)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}
