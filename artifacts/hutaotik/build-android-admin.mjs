import { existsSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { build } from "vite";

const apiUrl = process.env.VITE_API_URL?.trim() || "https://hutaotiktok-api-2abr.onrender.com";
const gradleFile = new URL("./android/app/build.gradle", import.meta.url);
const gradleConfig = readFileSync(gradleFile, "utf8");
const versionCode = gradleConfig.match(
  /configuredVersionCode\s*=\s*\(project\.findProperty\('appVersionCode'\)\s*\?:\s*"(\d+)"\)/,
)?.[1];
const versionName = gradleConfig.match(
  /configuredVersionName\s*=\s*project\.findProperty\('appVersionName'\)\s*\?:\s*"([^"]+)"/,
)?.[1];

if (!versionCode || !versionName) {
  throw new Error("Could not read the Hutaotik app version from android/app/build.gradle.");
}

if (apiUrl && new URL(apiUrl).protocol !== "https:") {
  throw new Error("VITE_API_URL must use HTTPS for Android builds.");
}

function resolveAdminAppKey() {
  const fromEnv = (
    process.env.VITE_ADMIN_APP_KEY ||
    process.env.ADMIN_APP_KEY ||
    process.env.ADMIN_PASSWORD ||
    ""
  ).trim();
  if (fromEnv) return fromEnv;

  const keyFileUrl = new URL("./.admin-app-key.local", import.meta.url);
  if (existsSync(keyFileUrl)) {
    const raw = readFileSync(keyFileUrl, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const match = trimmed.match(/^(?:VITE_)?(?:ADMIN_APP_KEY|ADMIN_PASSWORD)\s*=\s*(.+)$/);
      const value = (match ? match[1] : trimmed).trim().replace(/^["']|["']$/g, "");
      if (value) return value;
    }
  }

  console.log(
    "No ADMIN_APP_KEY or ADMIN_PASSWORD provided — building Hutaotik-Admin.apk with interactive Admin Sign-In.",
  );
  return "";
}

const adminAppKey = resolveAdminAppKey();

process.env.PORT ??= "22394";
process.env.BASE_PATH = "./";
process.env.NODE_ENV = "production";
process.env.VITE_API_URL = apiUrl;
process.env.VITE_APP_MODE = "admin";
process.env.VITE_ADMIN_APP_KEY = adminAppKey;
process.env.VITE_FIREBASE_PUSH_ENABLED = "false";
process.env.VITE_DEFAULT_RELEASE_VERSION_CODE = versionCode;
process.env.VITE_DEFAULT_RELEASE_VERSION_NAME = versionName;

await build({ configFile: "vite.config.ts" });

const packageManager = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
execSync(`${packageManager} exec cap sync android`, {
  stdio: "inherit",
  env: process.env,
});
