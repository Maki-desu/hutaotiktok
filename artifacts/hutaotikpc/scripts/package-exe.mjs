import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, "..");
const workspaceRoot = path.resolve(pkgRoot, "..", "..");
const retryHook = path.join(__dirname, "retry-ebusy.cjs");
const releaseDir = path.join(pkgRoot, "release");

const electronPkgJson = require.resolve("electron/package.json");
const electronDistDir = path.join(path.dirname(electronPkgJson), "dist");

// Clean any partial staging directories before packaging
fs.rmSync(releaseDir, { recursive: true, force: true, maxRetries: 15, retryDelay: 350 });

const ebCliCandidates = [
  path.join(pkgRoot, "node_modules", "electron-builder", "cli.js"),
  path.join(pkgRoot, "node_modules", "electron-builder", "out", "cli", "cli.js"),
];
let ebCli = ebCliCandidates.find((p) => fs.existsSync(p));
if (!ebCli) {
  const ebPkgPath = require.resolve("electron-builder/package.json");
  const ebPkg = JSON.parse(fs.readFileSync(ebPkgPath, "utf8"));
  const binRel =
    typeof ebPkg.bin === "string"
      ? ebPkg.bin
      : ebPkg.bin?.["electron-builder"] || "cli.js";
  ebCli = path.resolve(path.dirname(ebPkgPath), binRel);
}

console.log("[package-exe] Packaging HutaoTikPC portable Windows executable...");
const cliArgs = [
  "--require",
  retryHook,
  ebCli,
  "--win",
  "--x64",
  "--config",
  "electron-builder.json",
];
if (fs.existsSync(path.join(electronDistDir, "electron.exe"))) {
  cliArgs.push(`-c.electronDist=${electronDistDir}`);
}

const buildRes = spawnSync(process.execPath, cliArgs, {
  cwd: pkgRoot,
  env: {
    ...process.env,
    CSC_IDENTITY_AUTO_DISCOVERY: "false",
  },
  stdio: "inherit",
});

if (buildRes.status !== 0) {
  process.exit(buildRes.status ?? 1);
}

const builtPortableExe = path.join(releaseDir, "hutaotikpc.exe");
const rootTargetExe = path.join(workspaceRoot, "hutaotikpc.exe");
if (!fs.existsSync(builtPortableExe)) {
  throw new Error("Expected packaged executable not found at " + builtPortableExe);
}

fs.copyFileSync(builtPortableExe, rootTargetExe);
const sizeMb = (fs.statSync(rootTargetExe).size / (1024 * 1024)).toFixed(1);
console.log(`[package-exe] Ready! Copied hutaotikpc.exe (${sizeMb} MB) -> ${rootTargetExe}`);
