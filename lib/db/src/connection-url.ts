import net from "node:net";

export interface ParsedDatabaseUrl {
  normalizedUrl: string;
  maskedUrl: string;
  host: string;
  port: number;
  databaseName: string;
  useSsl: boolean;
}

export interface ValidateDatabaseUrlResult {
  ok: true;
  parsed: ParsedDatabaseUrl;
}

export interface ValidateDatabaseUrlError {
  ok: false;
  error: string;
}

export type DatabaseUrlValidation =
  | ValidateDatabaseUrlResult
  | ValidateDatabaseUrlError;

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((segment) => Number(segment));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata (169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (normalized === "::" || normalized === "::1") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // ULA fc00::/7
  if (normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) {
    return true; // Link-local fe80::/10
  }
  const mappedIpv4Match = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mappedIpv4Match) {
    return isPrivateIpv4(mappedIpv4Match[1]);
  }
  return false;
}

export function isBlockedDatabaseHost(
  hostname: string,
  options?: { isRenderEnv?: boolean },
): string | null {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) {
    return "Database link is missing a valid host.";
  }

  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return "Local or internal network addresses cannot be used. Paste your public/external PostgreSQL connection link.";
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4 && isPrivateIpv4(host)) {
    return "Private, loopback, or metadata IP addresses are blocked. Paste a publicly reachable PostgreSQL link.";
  }
  if (ipVersion === 6 && isPrivateIpv6(host)) {
    return "Private or loopback IPv6 addresses are blocked. Paste a publicly reachable PostgreSQL link.";
  }

  const isRender =
    options?.isRenderEnv ??
    (process.env.RENDER === "true" || Boolean(process.env.RENDER_SERVICE_ID));
  if (!isRender && /^dpg-[a-z0-9-]+$/i.test(host) && !host.includes(".")) {
    return "That looks like a Render internal database host. Paste the External Database URL instead.";
  }

  if (ipVersion === 0 && !host.includes(".")) {
    return "Database host must be a full domain name (for example, db.example.com).";
  }

  return null;
}

export function maskDatabaseUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    const userPart = parsed.username
      ? `${decodeURIComponent(parsed.username)}:****@`
      : "";
    const portPart = parsed.port ? `:${parsed.port}` : "";
    const dbPath = parsed.pathname && parsed.pathname !== "/" ? parsed.pathname : "";
    return `${parsed.protocol}//${userPart}${parsed.hostname}${portPart}${dbPath}`;
  } catch {
    return "postgresql://****";
  }
}

export function validateDatabaseUrl(
  rawInput: string,
  options?: { isRenderEnv?: boolean },
): DatabaseUrlValidation {
  if (typeof rawInput !== "string") {
    return { ok: false, error: "Please paste a PostgreSQL database link." };
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: "Please paste a PostgreSQL database link." };
  }

  if (trimmed.length > 2048) {
    return { ok: false, error: "Database link is too long." };
  }

  if (/[\r\n\t\0\s]/.test(trimmed)) {
    return {
      ok: false,
      error: "Database link cannot contain spaces or line breaks.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: "Invalid database link format. Expected postgresql://user:password@host:5432/database",
    };
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    return {
      ok: false,
      error: "Only PostgreSQL links starting with postgresql:// or postgres:// are supported.",
    };
  }

  const hostError = isBlockedDatabaseHost(parsed.hostname, options);
  if (hostError) {
    return { ok: false, error: hostError };
  }

  const port = parsed.port ? Number(parsed.port) : 5432;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, error: "Database port must be between 1 and 65535." };
  }

  const databaseName = parsed.pathname.replace(/^\/+/, "").split("/")[0] || "postgres";
  const sslMode = (parsed.searchParams.get("sslmode") ?? "").toLowerCase();
  const useSsl = sslMode !== "disable";

  return {
    ok: true,
    parsed: {
      normalizedUrl: trimmed,
      maskedUrl: maskDatabaseUrl(trimmed),
      host: parsed.hostname,
      port,
      databaseName,
      useSsl,
    },
  };
}

export function sanitizeDatabaseError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "Database connection failed");
  const redacted = raw.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, (match) =>
    maskDatabaseUrl(match),
  );
  if (/ENOTFOUND|EAI_AGAIN/i.test(redacted)) {
    return "Could not resolve the database host. Double-check the External Database URL.";
  }
  if (/ECONNREFUSED/i.test(redacted)) {
    return "Connection refused by the database host. Verify the host, port, and firewall rules.";
  }
  if (/ETIMEDOUT|timeout/i.test(redacted)) {
    return "Database connection timed out. Check that the database is online and publicly reachable.";
  }
  if (/password authentication failed|28P01/i.test(redacted)) {
    return "Database authentication failed. Check the username and password in the link.";
  }
  if (/database .* does not exist|3D000/i.test(redacted)) {
    return "The target database name in the link does not exist on that server.";
  }
  return redacted.slice(0, 220);
}
