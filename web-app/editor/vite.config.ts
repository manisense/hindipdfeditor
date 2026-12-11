import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { searchForWorkspaceRoot } from "vite";
import { defineConfig, type Plugin } from "vitest/config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const siteAssetsDir = path.resolve(rootDir, "../assets");
const engineDir = path.resolve(rootDir, "../../packages/pdf-engine");
// The engine package has no node_modules of its own; resolve its imports from this app's.
const engineDeps = Object.keys(
  (
    JSON.parse(fs.readFileSync(path.join(engineDir, "package.json"), "utf8")) as {
      peerDependencies?: Record<string, string>;
    }
  ).peerDependencies ?? {},
);

/** Serves `web-app/assets` at `/assets/*` during `vite` so hub images resolve like production. */
function serveSiteAssets(): Plugin {
  return {
    name: "serve-site-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith("/assets/")) {
          next();
          return;
        }
        const rel = decodeURIComponent(
          req.url.slice("/assets/".length).split("?")[0] ?? "",
        );
        const file = path.resolve(siteAssetsDir, rel);
        if (
          !file.startsWith(siteAssetsDir) ||
          !fs.existsSync(file) ||
          !fs.statSync(file).isFile()
        ) {
          next();
          return;
        }
        res.setHeader("Content-Type", guessType(file));
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

function guessType(file: string): string {
  if (file.endsWith(".png")) return "image/png";
  if (file.endsWith(".jpg") || file.endsWith(".jpeg")) return "image/jpeg";
  if (file.endsWith(".svg")) return "image/svg+xml";
  if (file.endsWith(".js")) return "application/javascript";
  if (file.endsWith(".css")) return "text/css";
  return "application/octet-stream";
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serveSiteAssets()],
  base: "/edit/",
  build: {
    outDir: "../edit",
    emptyOutDir: true,
    // The 595 kB pdf-lib vendor chunk is loaded only when a PDF tool needs it.
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (id.includes("node_modules/@cantoo/pdf-lib")) return "pdf-lib";
          if (id.includes("node_modules/html2canvas")) return "html2canvas";
          if (id.includes("node_modules/jspdf")) return "jspdf";
          return undefined;
        },
      },
    },
  },
  resolve: { dedupe: engineDeps },
  ssr: { noExternal: ["@hindipdfeditor/pdf-engine"] },
  server: {
    port: 5173,
    fs: { allow: [searchForWorkspaceRoot(rootDir), engineDir] },
  },
  test: {
    environment: "happy-dom",
    include: ["src/**/*.test.ts", "../../packages/pdf-engine/src/**/*.test.ts"],
    globals: true,
    setupFiles: ["src/test/setupCanvas.ts"],
  },
});
