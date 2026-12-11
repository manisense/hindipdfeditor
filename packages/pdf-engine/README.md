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
