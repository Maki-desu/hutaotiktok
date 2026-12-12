import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, "..");
const workspaceRoot = path.resolve(pkgRoot, "..", "..");
const hutaotikDir = path.join(workspaceRoot, "artifacts", "hutaotik");
const appDistDir = path.join(pkgRoot, "app-dist");
const gradlePath = path.join(hutaotikDir, "android", "app", "build.gradle");

let versionCode = "63";
let versionName = "1.3.4";
if (fs.existsSync(gradlePath)) {
  const gradleText = fs.readFileSync(gradlePath, "utf8");
  const codeMatch = gradleText.match(
    /configuredVersionCode\s*=\s*\(project\.findProperty\('appVersionCode'\)\s*\?:\s*"(\d+)"\)/,
  );
  const nameMatch = gradleText.match(
    /configuredVersionName\s*=\s*project\.findProperty\('appVersionName'\)\s*\?:\s*"([^"]+)"/,
  );
  if (codeMatch?.[1]) versionCode = codeMatch[1];
  if (nameMatch?.[1]) versionName = nameMatch[1];
}

const apiUrl = (
  process.env.VITE_API_URL || "https://hutaotiktok-api-2abr.onrender.com"
).trim();

console.log(`[build-web] Building HutaoTik frontend for PC (v${versionName}, build ${versionCode})`);
console.log(`[build-web] API origin: ${apiUrl}`);

fs.rmSync(appDistDir, { recursive: true, force: true });

const viteCli = path.join(hutaotikDir, "node_modules", "vite", "bin", "vite.js");
const env = {
  ...process.env,
  NODE_ENV: "production",
  PORT: process.env.PORT || "22394",
  BASE_PATH: "./",
  VITE_API_URL: apiUrl,
  VITE_APP_MODE: "user",
  VITE_APP_EDITION: "pc",
  VITE_ADMIN_APP_KEY: "",
  VITE_APP_VERSION_CODE: versionCode,
  VITE_APP_VERSION_NAME: versionName,
  VITE_FIREBASE_PUSH_ENABLED: "false",
};

const result = spawnSync(
  process.execPath,
  [
    viteCli,
    "build",
    "--config",
    "vite.config.ts",
    "--outDir",
    appDistDir,
    "--emptyOutDir",
  ],
  {
    cwd: hutaotikDir,
    env,
    stdio: "inherit",
  },
);

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const indexHtml = path.join(appDistDir, "index.html");
if (!fs.existsSync(indexHtml)) {
  throw new Error("Frontend build did not produce " + indexHtml);
}
console.log("[build-web] Frontend bundle written to", appDistDir);
