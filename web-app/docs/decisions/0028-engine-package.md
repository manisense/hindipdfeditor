# 0028 — The PDF engine lives in packages/pdf-engine

Date: 12 December 2026

## Decision

The engine (reading, OCR, KrutiDev decoding, export, PDF to Word and the other tools) moved from
`web-app/editor/src/lib` to `packages/pdf-engine`, unchanged, so the Android app can host the same code in
a hidden WebView (direction spec, 12 December 2026, Phase 2).

- Source-only package `@hindipdfeditor/pdf-engine`, linked with `file:` like the translation contract. Its
  npm dependencies stay installed once, in `web-app/editor/node_modules`. `peerDependencies` names them;
  Vite dedupes them from there (`resolve.dedupe`, read from that field), and tsc finds them through a
  wildcard `paths` entry with `@types` first (otherwise tsc picks `react/index.js` over `@types/react`).
- The editor imports modules by subpath (`@hindipdfeditor/pdf-engine/exportPdf`). The typed request/reply
  API (`engine.ts`) is built in Phase 2 with its first client, the Android host; a single barrel now would
  merge chunks that load lazily today.
- Assets stay in `web-app/editor/public`. Every engine URL goes through `engineAssetUrl()`, whose root a
  host can change with `setEngineAssetBase()`. The replacement-font manifest is read from there too, the one
  named exception in `boundary.test.ts`, until the fonts move in Phase 2.
- 18 web-only modules (React i18n, routing, SEO, analytics, browser storage, share sheet, wake lock,
  pointer gestures, UI messages) stay in the editor. `boundary.test.ts` fails if engine code imports React,
  a UI library or anything outside the package.
- The edit model types moved from `editStore.ts` to the engine's `model.ts`; the store re-exports them.
- Engine tests live in the package and run through the editor's Vitest (`include` covers the package).
  `@napi-rs/canvas` and `fflate`, which tests imported without declaring, are now editor devDependencies.

## Checked

623 unit tests pass (620 before the move, plus 3 new ones); tsc and lint clean; edit-quality gate 30/30;
Quality Index identical to the 12 December baseline (Hindi words 88.9 %, export unchanged); total JS
10,905,685 → 10,905,740 bytes, same 50 files, the pdf.js worker and the pdf-lib chunk unchanged.

## Rejected

- npm workspaces at the repo root: they would change how Cloudflare installs the site and where
  `patch-pdfjs.mjs` finds pdf.js, for no gain in Phase 1.
- Giving the package its own `node_modules`: two copies of pdf.js, one unpatched (ADR 0023).
- Moving the asset files now: only the website loads them until Phase 2.
