import { execFile, type ExecFileOptions } from "child_process";
import { accessSync, chmodSync, constants as fsConstants, existsSync, statSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { promisify } from "util";
import { logger } from "./logger";

const execFileAsync = promisify(execFile);

export interface ResolvedExecutable {
  command: string;
  prefixArgs: string[];
  binaryPath: string;
}

let cachedYtDlp: ResolvedExecutable | null = null;
let cachedFfmpegPath: string | null | undefined;

function getCandidateYtDlpPaths(): string[] {
  const candidates: string[] = [];
  const envPath = process.env.YT_DLP_PATH?.trim();
  if (envPath) candidates.push(resolve(envPath));

  const cwd = process.cwd();
  candidates.push(
    resolve(cwd, "yt-dlp"),
    resolve(cwd, "..", "yt-dlp"),
    resolve(cwd, "..", "..", "yt-dlp"),
    resolve(cwd, "..", "..", "..", "yt-dlp"),
  );

  try {
    const currentDir = dirname(fileURLToPath(import.meta.url));
    candidates.push(
      resolve(currentDir, "..", "yt-dlp"),
      resolve(currentDir, "..", "..", "yt-dlp"),
      resolve(currentDir, "..", "..", "..", "yt-dlp"),
      resolve(currentDir, "..", "..", "..", "..", "yt-dlp"),
    );
  } catch {
    /* ignore if import.meta.url is unavailable in bundled CJS contexts */
  }

  return Array.from(new Set(candidates));
}

function isFileExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function tryMakeExecutable(filePath: string): boolean {
  if (isFileExecutable(filePath)) return true;
  try {
    chmodSync(filePath, 0o755);
    return isFileExecutable(filePath);
  } catch {
    return false;
  }
}

/**
 * Finds the bundled yt-dlp binary reliably regardless of whether the server
 * starts from the monorepo root or from artifacts/api-server (e.g. Render).
 * Falls back to invoking via python3 if the bundled script lacks +x permissions.
 */
export function resolveYtDlpCommand(): ResolvedExecutable {
  if (cachedYtDlp) return cachedYtDlp;

  for (const candidate of getCandidateYtDlpPaths()) {
    try {
      if (!existsSync(candidate) || !statSync(candidate).isFile()) continue;
      if (tryMakeExecutable(candidate)) {
        cachedYtDlp = { command: candidate, prefixArgs: [], binaryPath: candidate };
        return cachedYtDlp;
      }
      // Bundled yt-dlp is a Python zipapp; run via python3 when +x cannot be set
      cachedYtDlp = {
        command: process.env.PYTHON_BIN?.trim() || "python3",
        prefixArgs: [candidate],
        binaryPath: candidate,
      };
      return cachedYtDlp;
    } catch {
      continue;
    }
  }

  cachedYtDlp = { command: "yt-dlp", prefixArgs: [], binaryPath: "yt-dlp" };
  return cachedYtDlp;
}

export function resetMediaToolCaches(): void {
  cachedYtDlp = null;
  cachedFfmpegPath = undefined;
}

/**
 * Checks whether ffmpeg is available on the server for MP3 transcoding and MP4 muxing.
 * Prefers absolute filesystem paths so `--ffmpeg-location` works reliably with yt-dlp.
 */
export async function resolveFfmpegPath(): Promise<string | null> {
  if (cachedFfmpegPath !== undefined) return cachedFfmpegPath;

  const envPath = process.env.FFMPEG_PATH?.trim();
  const candidates = [envPath, "/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg", "ffmpeg"].filter(
    (v): v is string => Boolean(v),
  );

  for (const bin of candidates) {
    try {
      await execFileAsync(bin, ["-version"], { timeout: 5_000, maxBuffer: 512 * 1024 });
      cachedFfmpegPath = bin;
      return bin;
    } catch {
      continue;
    }
  }

  cachedFfmpegPath = null;
  return null;
}

/**
 * Returns `--ffmpeg-location` args only when ffmpegPath is an explicit path
 * (passing bare "ffmpeg" makes yt-dlp look for ./ffmpeg in cwd and fail).
 */
export function getYtDlpFfmpegArgs(ffmpegPath: string | null): string[] {
  if (!ffmpegPath || !ffmpegPath.includes("/")) return [];
  return ["--ffmpeg-location", ffmpegPath];
}

/**
 * Executes yt-dlp safely without invoking a shell. Automatically retries via
 * python3 if direct execution fails with EACCES/ENOEXEC.
 */
export async function execYtDlp(
  args: string[],
  options: ExecFileOptions & { encoding?: BufferEncoding } = {},
): Promise<{ stdout: string; stderr: string }> {
  const resolved = resolveYtDlpCommand();
  const execOpts = {
    maxBuffer: 8 * 1024 * 1024,
    ...options,
    encoding: "utf8" as const,
  };

  try {
    return await execFileAsync(resolved.command, [...resolved.prefixArgs, ...args], execOpts);
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (
      (code === "EACCES" || code === "ENOEXEC") &&
      resolved.prefixArgs.length === 0 &&
      resolved.binaryPath !== "yt-dlp"
    ) {
      logger.warn({ binaryPath: resolved.binaryPath, code }, "yt-dlp direct exec failed, retrying via python3");
      cachedYtDlp = {
        command: process.env.PYTHON_BIN?.trim() || "python3",
        prefixArgs: [resolved.binaryPath],
        binaryPath: resolved.binaryPath,
      };
      return await execFileAsync(
        cachedYtDlp.command,
        [...cachedYtDlp.prefixArgs, ...args],
        execOpts,
      );
    }
    throw err;
  }
}
