# Phase 1: Engine Package Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the PDF engine out of `web-app/editor/src/lib` into `packages/pdf-engine`, so Android can host the same code in Phase 2, without changing anything users see.

**Architecture:** `packages/pdf-engine` is a source-only package (TypeScript, no build step, no `node_modules` of its own), linked into the editor with `file:` like `packages/translation-contract`. Its npm dependencies stay installed once, in `web-app/editor/node_modules`. Vite finds them through `resolve.dedupe` and tsc through a wildcard `paths` entry. The editor imports engine modules by subpath (`@hindipdfeditor/pdf-engine/exportPdf`). A boundary test keeps UI code out of the package.

**Tech Stack:** TypeScript 5.8 strict, Vite 7, Vitest 4 (happy-dom), ESLint 9 flat config, npm `file:` links.

**Spec:** `docs/superpowers/specs/2026-12-12-cross-platform-quality-direction-design.md` (Decision 1, "Packages"; Roadmap, Phase 1)

## Global Constraints

- Done when (spec, Phase 1): "Web gate and Index unchanged; production behaves the same".
- No user-visible change: the same pages, chunks, asset URLs (`/edit/ocr/`, `/edit/pdfjs/`, `/edit/fonts/`, `/edit/dict/`) and offline manifest behavior.
- Never draw Devanagari through `Canvas.drawText()`, `PdfDocument` or pdf-lib string `drawText()` (AGENTS.md). Moving code must not change any rendering path.
- TypeScript strict, no `any` without a one-line reason. No dead code, no commented-out blocks.
- Run lint before calling a task done. Use Conventional Commits, one small commit per task, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never report tests as passing unless they ran in this session.
- Update `web-app/CHANGELOG.md`, the ADR and the spec in the same commit as the behavior they describe.

## Where this plan differs from the spec, and why

The spec was written before the folder was read file by file. Four of its assumptions do not hold. Each change below is the smallest one that keeps Phase 1 a pure move.

1. **Not all of `lib` is engine.** The spec says only `unsavedChanges.ts` imports React. In fact `lib` also holds `i18n.tsx` (React), plus web-only modules for routing, SEO, analytics, browser storage, the share sheet, wake lock and pointer gestures. These 18 modules stay in the editor (list in Task 5). Nothing in the engine imports them; this was checked with grep on 12 December 2026.
2. **Subpath imports now; the `engine.ts` message API comes in Phase 2.** The editor's UI imports 64 engine modules directly, and `exportPdf.ts` lazy-loads `pdfVectorText`, `textRaster` and `ownFont` so pdf-lib stays in its own chunk. A single barrel file would pull everything into one chunk and change what users download. The typed request/reply API is needed only across the WebView bridge, so Phase 2 builds it with its first client.
3. **Assets stay in `web-app/editor/public` for now.** The engine gets one seam, `engineAssets.ts` (Task 3), which turns every hard-coded `/edit/...` URL into `engineAssetUrl(path)` with a configurable base. The files themselves move in Phase 2, when the Android bundle has to ship them.
4. **Package name `@hindipdfeditor/pdf-engine`**, not `@hpe/pdf-engine`, to match `@hindipdfeditor/translation-contract`. Engine tests live in the package but run through the editor's Vitest, because the only `node_modules` is the editor's.

Two probes on 12 December 2026, using a throwaway package that imported `@cantoo/pdf-lib`, confirmed the approach:
- Vitest from `web-app/editor` failed with `Failed to resolve import "@cantoo/pdf-lib"` until `resolve.dedupe` listed the dependency. It also failed with `Cannot find module '/@fs/…'` until `server.fs.allow` listed `../../packages`.
- tsc failed with `TS2307: Cannot find module '@cantoo/pdf-lib'` until `paths: { "*": ["./node_modules/@types/*", "./node_modules/*"] }` was added.

## File structure

```
packages/pdf-engine/
  package.json          name, exports "./*" → "./src/*.ts", peerDependencies = every npm import the engine makes
  README.md             what belongs here, how to test, the boundary rule
  eslint.config.js      re-exports web-app/editor/eslint.config.js
  src/
    boundary.test.ts    fails on React/UI/web-only imports or escaping relative paths
    engineAssets.ts     engineAssetUrl(), setEngineAssetBase()
    model.ts            TextEdit, MaskEdit, ImageEdit, Edit, OcrLine, FontHint, PageState, DocumentState
    …the moved engine modules, their tests and fixtures/
web-app/editor/
  package.json          adds the file: dependency; lint also covers the package
  vite.config.ts        dedupe from the package's peerDependencies; fs.allow; ssr.noExternal; test include
  tsconfig.json         wildcard paths
  src/state/editStore.ts  keeps the store; re-exports model types from the package
  src/lib/              the 18 web-only modules and their tests
```

---

### Task 1: Package skeleton, with one real module moved through every tool

**Files:**
- Create: `packages/pdf-engine/package.json`, `packages/pdf-engine/README.md`, `packages/pdf-engine/eslint.config.js`
- Move: `web-app/editor/src/lib/pdfValidation.ts` and `pdfValidation.test.ts` to `packages/pdf-engine/src/`
- Modify: `web-app/editor/package.json`, `web-app/editor/vite.config.ts`, `web-app/editor/tsconfig.json`, and every file that imports `pdfValidation`

**Interfaces:**
- Produces: the import form `@hindipdfeditor/pdf-engine/<module>` for every later task. `pdfValidation`'s exports are unchanged.

- [ ] **Step 1: Record the bundle before any change**

```bash
cd web-app/editor && npm run build >/dev/null && cd .. && (cd edit && find . -type f -name '*.js' -exec wc -c {} + | sort -k2) > /private/tmp/claude-501/s/320306744137/scratchpad/bundle-before.txt && tail -1 /private/tmp/claude-501/s/320306744137/scratchpad/bundle-before.txt
```

Expected: a total byte count. Task 5 compares against it. Also record the pdf.js worker files: `ls web-app/edit/assets | grep -i worker`. `pdfOps.ts`, `pdfToImages.ts` and `pdfPagesToImages.ts` set `workerSrc` from `new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url)`. That bare specifier is resolved by Vite at build time, and moving the files could change how it resolves.

- [ ] **Step 2: Create the package**

`packages/pdf-engine/package.json`:

```json
{
  "name": "@hindipdfeditor/pdf-engine",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    "./*": "./src/*.ts"
  },
  "peerDependencies": {
    "@cantoo/pdf-lib": "*"
  }
}
```

`peerDependencies` lists every bare npm import the engine makes. Task 5 adds the rest. The versions stay in `web-app/editor/package.json`; `*` here only declares the need.

`packages/pdf-engine/eslint.config.js`:

```js
// Same rules as the editor. The editor's config resolves its plugins from web-app/editor/node_modules.
export { default } from '../../web-app/editor/eslint.config.js';
```

`packages/pdf-engine/README.md`:

```markdown
# @hindipdfeditor/pdf-engine

The PDF engine shared by the website and (from Phase 2) the Android app: reading text layers and
scans, OCR, KrutiDev decoding, export, PDF to Word and the other tools.

- Source only. Its npm dependencies are installed in `web-app/editor/node_modules`; `peerDependencies`
  lists them and the editor's Vite config dedupes them from there.
- Import by module: `import { exportPdf } from "@hindipdfeditor/pdf-engine/exportPdf"`.
- No React, no UI state, no routing, analytics or browser-storage code. `src/boundary.test.ts`
  enforces this.
- Tests: `cd web-app/editor && npx vitest run ../../packages/pdf-engine`.
- Lint: `cd packages/pdf-engine && npx --prefix ../../web-app/editor eslint src --max-warnings 0`.
```

- [ ] **Step 3: Link it and teach the tools where its dependencies are**

In `web-app/editor/package.json` `dependencies`, add next to the translation contract:

```json
"@hindipdfeditor/pdf-engine": "file:../../packages/pdf-engine",
```

Change the `lint` script to:

```json
"lint": "eslint src --max-warnings 0 && cd ../../packages/pdf-engine && npx --prefix ../../web-app/editor eslint src --max-warnings 0",
```

In `web-app/editor/tsconfig.json` `compilerOptions`, add:

```json
"paths": {
  "*": ["./node_modules/@types/*", "./node_modules/*"]
}
```

In `web-app/editor/vite.config.ts`, add `import { searchForWorkspaceRoot } from "vite";` (`vitest/config` does not export it; `@types` must come first in `paths`, or tsc picks `react/index.js` over `@types/react`). Then, below `siteAssetsDir`, add:

```ts
const engineDir = path.resolve(rootDir, "../../packages/pdf-engine");
// The engine package has no node_modules of its own; resolve its imports from this app's.
const engineDeps = Object.keys(
  (JSON.parse(fs.readFileSync(path.join(engineDir, "package.json"), "utf8")) as {
    peerDependencies?: Record<string, string>;
  }).peerDependencies ?? {},
);
```

In `defineConfig({...})`, add these keys and extend `test`:

```ts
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
```

Replace the existing `server` block; do not add a second one.

- [ ] **Step 4: Move `pdfValidation` and repoint its importers**

```bash
cd /Users/manish/Downloads/Projects/hindi-pdf-editor
mkdir -p packages/pdf-engine/src
git mv web-app/editor/src/lib/pdfValidation.ts packages/pdf-engine/src/pdfValidation.ts
git mv web-app/editor/src/lib/pdfValidation.test.ts packages/pdf-engine/src/pdfValidation.test.ts
grep -rlE "['\"](\.\./)*(\./)?(lib/)?pdfValidation['\"]" web-app/editor/src packages/pdf-engine/src
```

`pdfValidation.ts` imports only `@cantoo/pdf-lib`, so it moves alone. Its importers are `imagesToPdf.ts`, `pdfFormFill.ts` and `pdfOps.ts`. In each of them, change the specifier that ends in `pdfValidation` to `@hindipdfeditor/pdf-engine/pdfValidation`; the test keeps `./pdfValidation`. Then run `cd web-app/editor && npm install`, which creates the `node_modules/@hindipdfeditor/pdf-engine` symlink.

- [ ] **Step 5: Run every tool**

```bash
cd web-app/editor
npx tsc --noEmit && echo TSC_OK
npx vitest run ../../packages/pdf-engine 2>&1 | tail -3
npx vitest run 2>&1 | tail -3
npm run lint && echo LINT_OK
cd .. && npm run build 2>&1 | tail -3
```

Expected: `TSC_OK`, the moved test passes, the full suite has the same pass count as before the move, `LINT_OK`, and the full build (it runs `npm ci`, the editor build, prerender and prepare-publish) succeeds.

If lint reports "File ignored because outside of base path", the package config is not being found. Run `npx --prefix ../../web-app/editor eslint --debug src 2>&1 | grep -i config` and fix the config path. Do not lint the package from the editor directory.

- [ ] **Step 6: Commit**

```bash
git add packages/pdf-engine web-app/editor/package.json web-app/editor/package-lock.json web-app/editor/vite.config.ts web-app/editor/tsconfig.json web-app/editor/src
git commit -m "refactor(web): engine package skeleton with pdfValidation moved

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Edit model types leave the store

**Files:**
- Create: `web-app/editor/src/lib/model.ts` (it moves to the package in Task 5)
- Modify: `web-app/editor/src/state/editStore.ts:1-142` and the 27 `lib` files that import types from `../state/editStore`

**Interfaces:**
- Produces: `lib/model.ts` exporting `TextEdit`, `MaskEdit`, `ImageEdit`, `Edit`, `OcrLine`, `FontHint`, `PageState` and `DocumentState`, with the exact definitions now in `editStore.ts`. `editStore.ts` re-exports them, so UI imports keep working.

- [ ] **Step 1: Confirm the engine uses the store only for types**

```bash
cd web-app/editor/src && grep -rn "useEditStore\|getState()" lib | grep -v "\.test\.ts" ; echo "runtime uses: $?"
```

Expected: no output and `runtime uses: 1`. If anything prints, stop: that module reads UI state, and that coupling has to be fixed before it can move.

- [ ] **Step 2: Move the type definitions**

Cut every `export type` from `TextEdit` through `DocumentState` (lines 5–142 of `editStore.ts`, ending just before `export type EditStoreState`) into `lib/model.ts`. Keep their doc comments, and keep any imports those types need. At the top of `editStore.ts`, add:

```ts
import type { DocumentState, Edit, FontHint, ImageEdit, MaskEdit, OcrLine, PageState, TextEdit } from "../lib/model";

export type { DocumentState, Edit, FontHint, ImageEdit, MaskEdit, OcrLine, PageState, TextEdit } from "../lib/model";
```

Drop names from the import that `editStore.ts` does not use itself; `noUnusedLocals` will report them.

- [ ] **Step 3: Point engine files at the model**

```bash
cd web-app/editor/src && grep -rl "\.\./state/editStore" lib | xargs sed -i '' "s#['\"]\.\./state/editStore['\"]#'./model'#"
grep -rn "state/editStore" lib ; echo "left: $?"
```

Expected: `left: 1`. Files that used double quotes now use single quotes for this one import. Run the formatter if the repo has one; ESLint does not enforce quote style here.

- [ ] **Step 4: Verify and commit**

```bash
cd web-app/editor && npx tsc --noEmit && npx vitest run 2>&1 | tail -3 && npm run lint && echo OK
git add src/lib src/state && git commit -m "refactor(web): edit model types live beside the engine, not in the store

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: `OK`, and the same test count as after Task 1.

---

### Task 3: One seam for engine asset URLs

**Files:**
- Create: `web-app/editor/src/lib/engineAssets.ts`, `web-app/editor/src/lib/engineAssets.test.ts` (both move in Task 5)
- Modify: `lib/ocrLanguageData.ts:7`, `lib/fontAsset.ts:17-18,69`, `lib/pdfVectorText.ts:95-96`, `lib/ocr.ts:85`, `lib/hindiDictionary.ts:18,23`, `lib/pdfjsParams.ts:3,11`

**Interfaces:**
- Produces: `engineAssetUrl(path: string): string`, where `path` is relative to the asset root (for example `"fonts/NotoSansDevanagari-Variable.ttf"`); `setEngineAssetBase(base: string): void`; `ENGINE_ASSET_BASE_DEFAULT = "/edit/"`. Phase 2's Android host calls `setEngineAssetBase` with its local file URL.

- [ ] **Step 1: Write the failing test**

`web-app/editor/src/lib/engineAssets.test.ts`:

```ts
import { afterEach, expect, test } from "vitest";
import { ENGINE_ASSET_BASE_DEFAULT, engineAssetUrl, setEngineAssetBase } from "./engineAssets";

afterEach(() => setEngineAssetBase(ENGINE_ASSET_BASE_DEFAULT));

test("defaults to the website's /edit/ root", () => {
  expect(engineAssetUrl("fonts/NotoSansDevanagari-Variable.ttf")).toBe("/edit/fonts/NotoSansDevanagari-Variable.ttf");
});

test("a host can move the root, with or without a trailing slash", () => {
  setEngineAssetBase("file:///android_asset/engine");
  expect(engineAssetUrl("dict/hi-words.txt")).toBe("file:///android_asset/engine/dict/hi-words.txt");
  setEngineAssetBase("https://cdn.example/e/");
  expect(engineAssetUrl("/ocr/lang/hin.traineddata.gz")).toBe("https://cdn.example/e/ocr/lang/hin.traineddata.gz");
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `cd web-app/editor && npx vitest run src/lib/engineAssets.test.ts`
Expected: FAIL, `Failed to resolve import "./engineAssets"`.

- [ ] **Step 3: Implement**

`web-app/editor/src/lib/engineAssets.ts`:

```ts
/** Where the website serves the engine's fonts, OCR data, dictionary and pdf.js files. */
export const ENGINE_ASSET_BASE_DEFAULT = "/edit/";

let base = ENGINE_ASSET_BASE_DEFAULT;

/** Sets the root URL the engine loads its assets from; the Android host points it at bundled files. */
export function setEngineAssetBase(next: string): void {
  base = next.endsWith("/") ? next : `${next}/`;
}

/** URL of an engine asset; `path` is relative to the asset root, e.g. "fonts/NotoSansDevanagari-Variable.ttf". */
export function engineAssetUrl(path: string): string {
  return base + path.replace(/^\/+/u, "");
}
```

- [ ] **Step 4: Run it to see it pass**

Run: `cd web-app/editor && npx vitest run src/lib/engineAssets.test.ts`
Expected: PASS, 2 tests.

- [ ] **Step 5: Replace the hard-coded paths**

In each file, replace the literal `'/edit/<rest>'` (or the template `` `/edit/<rest>` ``) with `engineAssetUrl('<rest>')` and add `import { engineAssetUrl } from './engineAssets';`. Keep any `${...}` inside the template, for example `` engineAssetUrl(`fonts/replacement/${font.file}`) ``. If a value is computed once at module load, as a constant, call `engineAssetUrl` inside the function that uses it instead. A base set after load must still apply.

```bash
cd web-app/editor/src && grep -rnE "['\"\`]/edit/" lib | grep -v "\.test\.ts"; echo "left: $?"
```

Expected: `left: 1`. Tests that assert a `/edit/...` URL still pass, because the default base is `/edit/`.

- [ ] **Step 6: Verify against the real build, then commit**

```bash
cd web-app/editor && npx tsc --noEmit && npx vitest run 2>&1 | tail -3 && npm run lint && echo OK
cd .. && npm run build >/dev/null && echo BUILD_OK
```

Restart the local preview (`cd web-app/editor && npx wrangler dev --port 8788 --ip 127.0.0.1`, after stopping the old one). Then run the gate: `cd web-app && SMOKE_BASE_URL=http://127.0.0.1:8788 NODE_PATH=/Users/manish/paithra/app/node_modules npm run test:edit-quality`. It loads fonts, OCR data, pdf.js and the dictionary through the new seam, so a wrong URL fails here.
Expected: `OK`, `BUILD_OK`, and every gate case passing.

```bash
git add src/lib && git commit -m "refactor(web): engine asset URLs go through one configurable root

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Boundary test

**Files:**
- Create: `packages/pdf-engine/src/boundary.test.ts`

**Interfaces:**
- Consumes: the package from Task 1.
- Produces: a test that later tasks must keep green.

- [ ] **Step 1: Write the test**

```ts
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const src = path.dirname(fileURLToPath(import.meta.url));
// UI libraries and app state stay in web-app/editor.
const FORBIDDEN_PACKAGES = ["react", "react-dom", "zustand", "lucide-react", "motion", "clsx", "tailwind-merge"];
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
      if (bare.startsWith("..") && !isTest) problems.push(`${file}: ${spec}`);
    }
    if (file.endsWith(".tsx")) problems.push(`${file}: JSX file`);
  }
  expect(problems).toEqual([]);
});
```

- [ ] **Step 2: Check that the test can fail**

Temporarily add `import "react";` to the top of `packages/pdf-engine/src/pdfValidation.ts`, run `cd web-app/editor && npx vitest run ../../packages/pdf-engine/src/boundary.test.ts`, and confirm it FAILS listing `pdfValidation.ts: react`. Remove the line, run again, and confirm it PASSES.

- [ ] **Step 3: Commit**

```bash
cd web-app/editor && npm run lint && cd ../.. && git add packages/pdf-engine/src/boundary.test.ts && git commit -m "test(web): engine package boundary check

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Move the engine

**Files:**
- Move: every file in `web-app/editor/src/lib` and `lib/fixtures/` except the web-only list below, to `packages/pdf-engine/src/`
- Modify: every editor file that imports a moved module; `packages/pdf-engine/package.json` `peerDependencies`
- Stay in `web-app/editor/src/lib` (with their `.test.ts`): `i18n.tsx`, `unsavedChanges.ts`, `analytics.ts`, `seo.ts`, `toolGuides.ts`, `tools.ts`, `cn.ts`, `downloadBlob.ts`, `dragIntent.ts`, `editPointerIntent.ts`, `wakeLock.ts`, `draftStorage.ts`, `draft.ts`, `sharedFiles.ts`, `pageJump.ts`, `moveItem.ts`, `conversionProgress.ts`, `userMessages.ts`

**Interfaces:**
- Consumes: `model.ts` (Task 2), `engineAssets.ts` (Task 3), the boundary test (Task 4).
- Produces: `@hindipdfeditor/pdf-engine/<module>` for every moved module. Module names and exports do not change.

- [ ] **Step 1: Check the web-only list is closed**

```bash
cd web-app/editor/src/lib
STAY="i18n unsavedChanges analytics seo toolGuides tools cn downloadBlob dragIntent editPointerIntent wakeLock draftStorage draft sharedFiles pageJump moveItem conversionProgress userMessages"
for s in $STAY; do for f in $(ls *.ts | grep -v "\.test\.ts"); do n=${f%.ts}; case " $STAY " in *" $n "*) continue;; esac; grep -lE "from ['\"]\./$s['\"]" $f; done; done; echo "engine→web-only imports above (none expected)"
```

Expected: only the trailing message. A file name printed above it is an engine module that depends on a web-only module. Fix that dependency (move a pure helper to the engine, or pass the value in) before going on.

- [ ] **Step 2: Rewrite import specifiers with a one-off script**

Save this as `/private/tmp/claude-501/s/320306744137/scratchpad/move-engine.mjs`. It is a one-off and is not committed.

```js
// Rewrites import specifiers for the engine move, then git-mvs the files. Run from the repo root.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const repo = process.cwd();
const editorSrc = path.join(repo, "web-app/editor/src");
const lib = path.join(editorSrc, "lib");
const pkgSrc = path.join(repo, "packages/pdf-engine/src");
const STAY = new Set("i18n unsavedChanges analytics seo toolGuides tools cn downloadBlob dragIntent editPointerIntent wakeLock draftStorage draft sharedFiles pageJump moveItem conversionProgress userMessages".split(" "));
const base = (f) => f.replace(/\.test\.ts$|\.tsx?$/u, "");
const moved = readdirSync(lib).filter((f) => /\.(ts|tsx)$/u.test(f) && !STAY.has(base(f)));
const movedModules = new Set(moved.filter((f) => !f.endsWith(".test.ts")).map(base));
const SPEC = /((?:from\s+|import\s*\(\s*|vi\.mock\(\s*|vi\.doMock\(\s*|new URL\(\s*)["'])(\.{1,2}\/[^"']+)(["'])/gu;

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/u.test(n) ? [p] : [];
  });
}
function rel(fromDir, target) {
  const r = path.relative(fromDir, target).split(path.sep).join("/");
  return r.startsWith(".") ? r : `./${r}`;
}

for (const file of walk(editorSrc)) {
  const inLib = path.dirname(file) === lib;
  const movingFile = inLib && moved.includes(path.basename(file));
  const newDir = movingFile ? pkgSrc : path.dirname(file);
  const text = readFileSync(file, "utf8");
  const next = text.replace(SPEC, (all, pre, spec, post) => {
    const [p, query = ""] = spec.split(/(?=\?)/u);
    const target = path.resolve(path.dirname(file), p);
    const targetInLib = path.dirname(target) === lib;
    const targetModule = path.basename(target).replace(/\.tsx?$/u, "");
    const targetMoves = targetInLib && movedModules.has(targetModule);
    if (movingFile) {
      if (targetMoves) return all; // engine → engine: same folder after the move
      if (target.startsWith(path.join(lib, "fixtures"))) return all; // fixtures move with the tests
      if (targetInLib) throw new Error(`${path.basename(file)} imports web-only ${spec}`);
      return `${pre}${rel(newDir, target)}${query}${post}`; // repo files: fixtures, public fonts, mobile fixtures
    }
    if (targetMoves) return `${pre}@hindipdfeditor/pdf-engine/${targetModule}${query}${post}`;
    return all;
  });
  if (next !== text) writeFileSync(file, next);
}

for (const f of [...moved, "fixtures"]) {
  execFileSync("git", ["mv", path.join(lib, f), path.join(pkgSrc, f)], { stdio: "inherit" });
}
console.log(`moved ${moved.length} files and fixtures/; ${STAY.size} web-only modules stay`);
```

Run it:

```bash
cd /Users/manish/Downloads/Projects/hindi-pdf-editor && node /private/tmp/claude-501/s/320306744137/scratchpad/move-engine.mjs
ls web-app/editor/src/lib
```

Expected: the moved count. Then `ls` shows only the 18 web-only modules and their tests.

The script rewrites only relative specifiers. String paths built at run time with `path.resolve(...)` or `new URL(..., import.meta.url)` inside tests are fixed in Step 4, when the tests that use them fail.

- [ ] **Step 3: Declare the engine's npm dependencies**

```bash
cd packages/pdf-engine/src && grep -hoE "from ['\"][^./'\"][^'\"]*['\"]|import\(['\"][^./'\"][^'\"]*['\"]\)" *.ts | sed -E "s/^(from |import\()['\"]//;s/['\"]\)?$//" | sed -E 's#^(@[^/]+/[^/]+|[^@/][^/]*).*#\1#' | grep -v "^node:\|^vitest$\|^@hindipdfeditor/pdf-engine$" | sort -u
```

Put every name it prints into `peerDependencies` with value `"*"`. Each one must already be in `web-app/editor/package.json` (`dependencies` or `devDependencies`); if one is not, stop and find out why. Vite's dedupe list is read from this field, so a missing name fails as `Failed to resolve import`.

- [ ] **Step 4: Make every check pass**

```bash
cd web-app/editor && npx tsc --noEmit 2>&1 | head -20
npx vitest run 2>&1 | grep -E "FAIL|Tests " | head -30
npm run lint 2>&1 | tail -20
```

Expected: tsc clean, lint clean, and the same total test count as after Task 4. The only acceptable kind of failure here is a wrong path: a fixture, font or `mobile-app/fixtures/*.pdf` that a test builds at run time. Fix each one to a path that is correct from `packages/pdf-engine/src` (the repo root is `../../..`). Any other kind of failure means the move changed behavior: stop and find the cause.

- [ ] **Step 5: Build and check the bundle did not change shape**

```bash
cd web-app && npm run build 2>&1 | tail -3
(cd edit && find . -type f -name '*.js' -exec wc -c {} + | sort -k2) > /private/tmp/claude-501/s/320306744137/scratchpad/bundle-after.txt
tail -1 /private/tmp/claude-501/s/320306744137/scratchpad/bundle-before.txt /private/tmp/claude-501/s/320306744137/scratchpad/bundle-after.txt
ls edit/assets | grep -c '^pdf-lib-'
ls edit/assets | grep -i worker
```

Expected: the build succeeds; total JS within 1 % of the Task 1 figure; one `pdf-lib-*` chunk, as before; and the same pdf.js worker file names (hashes aside) as recorded in Task 1. A missing worker means pages would fail to render: fix it before going on. If the total grew by more than 1 %, look for a chunk that now holds code that used to load lazily, and fix the import before going on.

- [ ] **Step 6: Commit**

```bash
cd /Users/manish/Downloads/Projects/hindi-pdf-editor && git add -A packages/pdf-engine web-app/editor/src && git status --short | grep -v "^R\|^M\|^A" | grep -v pdfs-for-testing
git commit -m "refactor(web): move the PDF engine into packages/pdf-engine

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

The `git status` filter must print nothing. Anything it prints is an unexpected deletion or untracked file.

---

### Task 6: Prove nothing changed, then record it

**Files:**
- Create: `web-app/docs/decisions/0028-engine-package.md`
- Modify: `web-app/CHANGELOG.md`, `docs/superpowers/specs/2026-12-12-cross-platform-quality-direction-design.md` (the "Packages" section and the test line), `web-app/editor/README.md` or the editor section of `web-app/README.md` if either names `src/lib` as the engine's home

- [ ] **Step 1: Run the web gate on the new build**

Restart the preview on the Task 5 build, then:

```bash
cd web-app && SMOKE_BASE_URL=http://127.0.0.1:8788 NODE_PATH=/Users/manish/paithra/app/node_modules npm run test:edit-quality 2>&1 | tail -15
```

Expected: every case passes, with the same cases as on `main`.

- [ ] **Step 2: Run the Quality Index against the baseline**

```bash
cd web-app && NODE_PATH=/Users/manish/paithra/app/node_modules npm run quality-index 2>&1 | grep -E "REGRESSION|baseline|Export" ; echo "exit ${pipestatus[1]}"
```

Expected: `exit 0`, no `REGRESSION` lines, and the export line still `edit applied yes; 2/2 unedited pages identical`. Do not pass `--accept`. Phase 1 must match the Phase 0 baseline, not set a new one. Delete the dated results files this run writes (`git checkout web-app/benchmark/results`), so the committed baseline run stays the reference.

- [ ] **Step 3: Check the offline app still keeps every file**

The offline manifest is built from `dist` at build time, so a changed chunk name is fine. Its gate case `offlineAppCase` ran in Step 1; confirm it is in the passing list.

- [ ] **Step 4: Write the ADR**

`web-app/docs/decisions/0028-engine-package.md`:

```markdown
# 0028 — The PDF engine lives in packages/pdf-engine

Date: <today>

## Decision

The engine (reading, OCR, KrutiDev decoding, export, PDF to Word and the other tools) moved from
`web-app/editor/src/lib` to `packages/pdf-engine`, unchanged, so the Android app can host the same code
in a hidden WebView (direction spec, 12 December 2026, Phase 2).

- Source-only package `@hindipdfeditor/pdf-engine`, linked with `file:`. Its npm dependencies stay
  installed once, in `web-app/editor/node_modules`; `peerDependencies` names them and Vite dedupes them
  from there (`resolve.dedupe`); tsc finds them through a wildcard `paths` entry.
- The editor imports modules by subpath. The typed request/reply API (`engine.ts`) is built in Phase 2
  with its first client, the Android host; a barrel now would merge lazily loaded chunks.
- Assets stay in `web-app/editor/public`; every engine URL goes through `engineAssetUrl()`, whose root
  a host can change (`setEngineAssetBase`).
- 18 web-only modules (React i18n, routing, SEO, analytics, browser storage, share sheet, wake lock,
  pointer gestures) stay in the editor. `boundary.test.ts` fails if the engine imports React, UI
  libraries or anything outside the package.
- The edit model types moved from `editStore.ts` to the engine's `model.ts`; the store re-exports them.

## Checked

Same unit-test count before and after; web gate all green; Quality Index within tolerance of the 12
December baseline; total JS within 1 % and pdf-lib still in its own chunk.

## Rejected

- npm workspaces at the repo root: they would change how Cloudflare installs the site and how
  `patch-pdfjs.mjs` finds pdf.js, for no gain in Phase 1.
- Giving the package its own `node_modules`: two copies of pdf.js, one unpatched (ADR 0023).
- Moving the asset files now: nothing but the website loads them until Phase 2.
```

- [ ] **Step 5: Update the spec, changelog and editor docs**

In the spec's "Packages" section:
- Replace the `packages/pdf-engine` bullet with: the engine moved there; assets move in Phase 2; the 18 web-only modules stay; subpath imports now and `engine.ts` in Phase 2; ADR 0028.
- Change `@hpe/pdf-engine` to `@hindipdfeditor/pdf-engine`.

In "Testing", change the first bullet to: engine unit tests live in `packages/pdf-engine` and run through the editor's Vitest.

Add a top section to `web-app/CHANGELOG.md`:

```markdown
## Engine package, <today>

### Changed
- The PDF engine moved to `packages/pdf-engine` (web ADR 0028) so the Android app can run the same code. Nothing visible changed: web gate green, Quality Index matches the 12 December baseline, bundle within 1 %.
```

If `web-app/README.md` or any other doc names `web-app/editor/src/lib` as the engine's home, update it. Find them with `grep -rn "editor/src/lib" --include=*.md . | grep -v node_modules | grep -v docs/superpowers`.

- [ ] **Step 6: Commit**

```bash
git add web-app/docs/decisions/0028-engine-package.md web-app/CHANGELOG.md docs/superpowers/specs/2026-12-12-cross-platform-quality-direction-design.md
git add -u '*.md'
git commit -m "docs(web): ADR 0028 engine package; spec and changelog

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Done when

- `cd web-app/editor && npx vitest run` passes with the same test count as before Task 1; `npm run lint` and `npx tsc --noEmit` are clean.
- `web-app/editor/src/lib` holds only the 18 web-only modules; `boundary.test.ts` passes.
- `npm run build` (from `web-app/`) succeeds, total JS is within 1 % and there is one `pdf-lib` chunk.
- The edit-quality gate passes, and the Quality Index exits 0 against the committed baseline.
- After the owner merges and Cloudflare deploys: the production smoke checks pass on `hindipdfeditor.com` (open Edit PDF and export the fixture; PDF to Word on the scanned notice). This needs the owner's merge; report it as unverified until then.
