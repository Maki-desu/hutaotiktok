import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";

globalThis.require = createRequire(import.meta.url);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiServerDir = path.resolve(__dirname, "../..");

const CJS_SHIM_BANNER = `import { createRequire as __bannerCrReq } from 'node:module';
import __bannerPath from 'node:path';
import __bannerUrl from 'node:url';

globalThis.require = __bannerCrReq(import.meta.url);
globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);
globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);
`;

const SHARED_EXTERNALS = [
  "firebase-admin",
  "firebase-admin/app",
  "firebase-admin/messaging",
  "pino",
  "pino-http",
  "pino-pretty",
];

function createExternalizePlugin() {
  return {
    name: "externalize-db-and-sut",
    setup(build) {
      build.onResolve({ filter: /^@workspace\/db$/ }, () => ({
        path: "@workspace/db",
        external: true,
      }));
      build.onResolve({ filter: /^\.\/sut(?:\.ts)?$/ }, () => ({
        path: "./sut.mjs",
        external: true,
      }));
    },
  };
}

async function run() {
  const tempOutDir = await mkdtemp(path.join(apiServerDir, ".test-dist-"));
  const apkScratchDir = await mkdtemp(path.join(apiServerDir, ".test-apk-"));

  try {
    // 1. Bundle SUT (src/app.ts + route/event helpers) into a single shared ESM artifact
    await esbuild({
      entryPoints: [path.join(__dirname, "sut.ts")],
      platform: "node",
      bundle: true,
      format: "esm",
      outfile: path.join(tempOutDir, "sut.mjs"),
      external: SHARED_EXTERNALS,
      banner: { js: CJS_SHIM_BANNER },
      plugins: [createExternalizePlugin()],
      logLevel: "silent",
    });

    // 2. Discover and bundle all *.test.ts files, rewriting ./sut imports to ./sut.mjs
    const entries = await readdir(__dirname, { withFileTypes: true });
    const testFiles = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".test.ts"))
      .map((entry) => entry.name)
      .sort();

    if (testFiles.length === 0) {
      throw new Error("No *.test.ts files found in src/__tests__.");
    }

    const compiledTests = [];
    for (const fileName of testFiles) {
      const outName = fileName.replace(/\.ts$/, ".mjs");
      const outPath = path.join(tempOutDir, outName);
      await esbuild({
        entryPoints: [path.join(__dirname, fileName)],
        platform: "node",
        bundle: true,
        format: "esm",
        outfile: outPath,
        external: [...SHARED_EXTERNALS, "./sut.mjs"],
        banner: { js: CJS_SHIM_BANNER },
        logLevel: "silent",
        plugins: [createExternalizePlugin()],
      });
      compiledTests.push(outPath);
    }

    // 3. Execute compiled tests with node:test and module mocking enabled
    const exitCode = await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ["--test", "--experimental-test-module-mocks", ...compiledTests],
        {
          cwd: apiServerDir,
          stdio: "inherit",
          env: {
            ...process.env,
            NODE_ENV: "test",
            LOG_LEVEL: "silent",
            DATABASE_URL:
              process.env.DATABASE_URL || "postgres://test:test@127.0.0.1:5432/hutaotik_test",
            APK_STORAGE_DIR: apkScratchDir,
          },
        },
      );
      child.on("error", reject);
      child.on("exit", (code) => resolve(code ?? 1));
    });

    process.exitCode = exitCode;
  } finally {
    await rm(tempOutDir, { recursive: true, force: true });
    await rm(apkScratchDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
