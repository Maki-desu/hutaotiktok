import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const hutaotikPkgJson = path.join(repoRoot, "artifacts/hutaotik/package.json");
const requireFromHutaotik = createRequire(hutaotikPkgJson);

const { defineConfig } = requireFromHutaotik("vitest/config") as {
  defineConfig: (config: Record<string, unknown>) => Record<string, unknown>;
};
const reactPluginModule = requireFromHutaotik("@vitejs/plugin-react") as
  | { default?: () => unknown }
  | (() => unknown);
const react =
  typeof reactPluginModule === "function"
    ? reactPluginModule
    : (reactPluginModule.default as () => unknown);

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.join(repoRoot, "artifacts/hutaotik/src"),
      "@assets": path.join(repoRoot, "attached_assets"),
      "@workspace/api-client-react": path.join(
        repoRoot,
        "lib/api-client-react/src/index.ts",
      ),
      "@workspace/api-zod": path.join(repoRoot, "lib/api-zod/src/index.ts"),
      "@workspace/db": path.join(__dirname, "helpers/mock-db.ts"),
      "firebase-admin/app": path.join(__dirname, "helpers/fcm-app-shim.ts"),
      "firebase-admin/messaging": path.join(
        __dirname,
        "helpers/fcm-messaging-shim.ts",
      ),
      "@capacitor/core": path.join(
        repoRoot,
        "artifacts/hutaotik/node_modules/@capacitor/core",
      ),
      react: path.join(repoRoot, "artifacts/hutaotik/node_modules/react"),
      "react-dom": path.join(
        repoRoot,
        "artifacts/hutaotik/node_modules/react-dom",
      ),
      "@tanstack/react-query": path.join(
        repoRoot,
        "artifacts/hutaotik/node_modules/@tanstack/react-query",
      ),
      wouter: path.join(repoRoot, "artifacts/hutaotik/node_modules/wouter"),
      "lucide-react": path.join(
        repoRoot,
        "artifacts/hutaotik/node_modules/lucide-react",
      ),
      "drizzle-orm": path.join(
        repoRoot,
        "artifacts/api-server/node_modules/drizzle-orm",
      ),
    },
    dedupe: ["react", "react-dom"],
  },
  test: {
    root: __dirname,
    environment: "node",
    include: ["**/*.test.{ts,tsx}"],
    setupFiles: ["./setup.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
