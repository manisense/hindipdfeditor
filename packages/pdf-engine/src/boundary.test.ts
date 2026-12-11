import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const src = path.dirname(fileURLToPath(import.meta.url));
// UI libraries and app state stay in web-app/editor.
const FORBIDDEN_PACKAGES = ["react", "react-dom", "zustand", "lucide-react", "motion", "clsx", "tailwind-merge"];
// Asset data still served from the editor's public folder; it moves with the fonts in Phase 2.
const ASSET_DATA = new Set(["../../../web-app/editor/public/fonts/replacement/manifest.json"]);
const SPECIFIER = /(?:from\s+|import\s+|import\s*\(\s*|vi\.mock\(\s*)["']([^"']+)["']/gu;

function sources(): string[] {
  return readdirSync(src).filter((f) => /\.(ts|tsx)$/u.test(f));
}

test("the engine imports no UI library and no app code", () => {
  const problems: string[] = [];
  for (const file of sources()) {
    const text = readFileSync(path.join(src, file), "utf8");
    const isTest = file.endsWith(".test.ts");
    for (const [, spec] of text.matchAll(SPECIFIER)) {
      const bare = spec.split("?")[0] ?? spec;
      const pkg = bare.startsWith("@") ? bare.split("/").slice(0, 2).join("/") : bare.split("/")[0];
      if (FORBIDDEN_PACKAGES.includes(pkg ?? "")) problems.push(`${file}: ${spec}`);
      // Tests may read repo fixtures; engine code may not reach outside the package.
      if (bare.startsWith("..") && !isTest && !ASSET_DATA.has(bare)) problems.push(`${file}: ${spec}`);
    }
    if (file.endsWith(".tsx")) problems.push(`${file}: JSX file`);
  }
  expect(problems).toEqual([]);
});
