# Cross-platform quality direction: one engine, one scorecard

Date: 12 December 2026. Status: approved in conversation with the owner, awaiting review of this written spec.

## Goal

Make Hindi PDF Editor the world's #1 PDF editor for Hindi and English, on the web and on Android. "#1" is decided by **output quality**, measured on a public benchmark. Usage, feature coverage and revenue are tracked, but when goals conflict, output quality wins.

## Where we start (11 December 2026)

- The web app has 15 tools. Its engine reads the PDF's own text layer, repairs broken font maps (Word 2016/2021, Gazette, drawing order, faux-bold), decodes KrutiDev and checks the result against OCR, handles rotated scans and invisible OCR layers, and exports by copying unedited pages unchanged.
- The Android app has 6 tools (Edit, Translate, Merge, Split, Compress, View), a native reader and a device-wide Files list. It reads text only through OCR (ML Kit, or AI OCR after consent) and exports every page as an image through `expo-print`.
- Almost all quality work since November landed only on the web. Android cannot reuse it because the engine needs a browser runtime (42 of 110 engine files use canvas, DOM or Workers; 24 use pdf.js; Tesseract and harfbuzz run as WASM) and Hermes does not run WASM.
- Competitors (checked 11 December 2026): Acrobat still has no Hindi OCR and still scatters matras when editing existing Hindi ([Adobe Community](https://community.adobe.com/questions-15/make-hindi-language-available-in-text-recognition-ocr-in-adobe-acrobat-1640655)). iLovePDF lists Hindi OCR, with the better mode paid; its Devanagari editing is untested. UPDF markets itself as a Hindi PDF editor without independent tests. No public side-by-side test of Hindi output exists.

## Decision 1: a shared engine, hosted in a hidden WebView on Android

Chosen over a hybrid shell (web tool pages inside the app), a TWA (pause the native app), and two separate engines.

Why: it brings the web's text-layer quality to Android in one move, every later fix ships to both platforms on the same day, and the native UI (reader, Files, gestures, ML Kit) stays native. Android's WebView is Chromium, the engine the web already runs and tests in.

### Packages

- `packages/pdf-engine` (`@hindipdfeditor/pdf-engine`, done in Phase 1, web ADR 0028): the engine code moved from `web-app/editor/src/lib`; 18 web-only modules (React i18n, routing, SEO, analytics, browser storage and similar) stay in the editor. The editor imports engine modules by subpath; the single public entry `engine.ts`, with typed requests and replies, is built in Phase 2 with the Android host. Assets (pdf.js 3.3 MB, OCR data 12 MB, fonts 1.7 MB, dictionary 0.36 MB) are still served from `web-app/editor/public` through `engineAssetUrl()` and move into the package in Phase 2.
- `packages/translation-contract`: unchanged.
- `web-app/editor`: imports `@hindipdfeditor/pdf-engine` directly. Its UI and `editStore` stay where they are.
- `mobile-app/src/engine/`: the hidden engine host and a typed client, `engineClient.ts`, that native screens call. Android's own reading, OCR-only editing and flattening export are deleted once their engine replacements pass the gate.

### Message API

Every call is async, carries a request id, and can emit progress events.

- `open(file)`: returns a document id, the page count and the font report.
- `readPage(doc, page, { ocr: 'auto' | 'off', extraReadings?: OcrLine[] })`: `extraReadings` carries ML Kit lines from Android for the engine to merge.
- `exportEdits(doc, edits)`, `toWord`, `fromWord`, `sign`, `fillForm`, `organize`, `merge`, `split`, `compress`, `toImages`, `fromImages`, `convertFont`.
- Every call that writes a file returns `{ outputPath, bytes, verified: true }`. The engine reopens its output before answering, so the "validate before reporting success" rule is enforced in one place.
- Every numeric field names its unit (`*Pt`, `*Px`). Coordinates cross the native–engine boundary only in PDF points.

### Android host

- One hidden `@expo/dom-webview` WebView per app process. It ships inside Expo SDK 56, so no new native dependency is added. It starts on the first tool use and stays alive while the app runs.
- The engine bundle and its assets load from the APK as local files.
- Input files are read by the engine from a `file://` path; output is written by native code in chunks. PDFs never cross the bridge as one base64 string.
- Memory budget: at most 2 pages rendered at once, at 2–3× point size (the existing project rule).
- If the WebView process dies, the client restarts it and retries the request once, then shows an error. It never reports success it did not get.
- The only visible change in the native UI is a progress bar while the engine works.

### Android export changes

Android moves from flattening every page to the web's export: unedited pages are copied unchanged, replaced text is removed, new words are drawn as images. This is still Plan A (web ADR 0009), not Plan B. It changes the mobile spec, so it lands with a new mobile ADR and a spec update in the same commit, per AGENTS.md. The AGENTS.md rules for `coordinateMath.ts`, `htmlCompositor.ts` and `legacyFontDetector.ts` move to the engine modules that replace them.

### Testing

- Engine unit tests live in `packages/pdf-engine` and run through the editor's Vitest; the benchmark runs once, in `web-app/benchmark`.
- `web-app/scripts/edit-quality-gate.mjs` keeps testing the web.
- A new Android gate runs on an emulator: it opens each fixture through `engineClient` and checks the output against the same truth files, so web and Android must agree word for word.
- Checks on a real 2–3 GB phone stay manual and are reported as unverified until the owner runs them.

### Risks

- WebView memory on low-end phones. Phase 2 must pass the 31-page KrutiDev notice and a 100-page file on a real 3 GB phone before Phase 3 starts.
- APK size grows by about 15–17 MB, mostly OCR data. Fallback: download OCR data on first use.

## Decision 2: best-of-both features

From the web, to both platforms through the engine: text-layer reading and repair, KrutiDev decoding, rotated scans and invisible OCR layers, the copy-unedited-pages export (and Plan B later), and the tools PDF to Word, Word to PDF, Sign, Fill form, Organize, PDF to JPG, JPG to PDF, photo/signature resize, KrutiDev ↔ Unicode converter, Merge, Split, Compress and Translate. Android gains 9 tools.

From Android, to both:

- ML Kit becomes a third OCR reading. The engine merges ML Kit, Tesseract `hin` and Tesseract `eng` word by word, the way it already merges two readings in scanned table cells. Only Android has ML Kit.
- The reader (page scroller, page grid, Find, zoom) becomes a "View PDF" tool on the web, built from the same design.
- Hand-picked pages in Split come to the web.

Made the same on both:

- Compress: one quality slider, plus target size (50/100/200/500 KB) once the owner approves it (decision #5). Until then, the slider only.
- Legacy fonts: KrutiDev is decoded. A page in another positively identified legacy font may use raster-only Unicode replacement after a warning (today Android only). Unknown fonts stay blocked on both.

Platform-specific: Android keeps the device-wide Files list, the native share sheet and on-device ML Kit. The web keeps SEO and article pages and the installed-app offline copy.

Out of scope: iOS, accounts and cloud sync, collaboration. None of them improves output quality.

## Decision 3: the Quality Index decides "#1"

The Hindi + English PDF Quality Index grows from `web-app/benchmark/` (today one notice, 144 Hindi words).

Corpus: about 30 real documents covering Word-made digital files (2016/2021/365), Chrome/Skia files, the Gazette, KrutiDev and other legacy fonts, scans at 100/150/200 dpi, rotated scans, two-column pages, forms, and mixed Hindi/English pages. Only files we may publish go into the public set; files the owner sent privately (`pdfs-for-testing/`, never committed) are scored in a private set.

Measures:

| Measure | What it checks |
|---|---|
| Reading accuracy | Share of Hindi and English words exactly right, from the text layer or OCR |
| Edit round-trip | Edited lines come out shaped correctly (conjuncts, matras, reph), checked by rendering the output and comparing |
| Untouched pages | Unedited pages copied byte for byte |
| Searchable output | Edited words findable with Ctrl+F (0 until Plan B ships) |
| PDF to Word layout | Reading order, tables, headers and footers |
| Speed and stability | Seconds per page on a 3 GB phone; no crash on 100 pages |
| Platform match | Android returns the same words as the web |

We score ourselves, Acrobat, iLovePDF, Smallpdf, UPDF and IndiaPDF Editor, publish dated results with method and files at `/benchmark/`, and re-run every quarter.

Rule for every phase: no fix counts unless the Index shows it failing first and passing after.

## Roadmap

| Phase | Work | Done when | Owner decision needed |
|---|---|---|---|
| 0 | Quality Index v1 and a baseline for web, Android and competitors | Scores reproduce from one command; a private baseline is recorded | #8: competitor outputs and more real files |
| 1 | Move the engine into `packages/pdf-engine` | Web gate and Index unchanged; production behaves the same | none |
| 2 | Android Edit runs on the engine; mobile export ADR | Android reading accuracy on digital files within 0.5 points of the web; untouched pages 100 % byte-identical; the 31-page KrutiDev file and a 100-page file run on a real 3 GB phone | #4 (Play: new app or replace) before release |
| 3 | Port the 9 tools to Android, one PR each | Each tool passes the shared gate on Android | none |
| 4 | Scan accuracy: ML Kit as third reading, PaddleOCR trial, preprocessing | Scans at least 97 % words right at 200 dpi and 93 % at 150 dpi on the corpus | a model over 10 MB |
| 5 | Searchable output: Plan B web trial, then default | Searchable score 100 %; edit round-trip stays 100 % | #1 |
| 6 | Legacy fonts beyond KrutiDev; Compress to target size | Chanakya decoded and checked on real files; target size met or an honest "cannot" | #2, #5 |
| 7 | Paid AI layer (Sarvam OCR and translation) | Free tools unchanged; paid OCR beats free on the Index | #3 |
| ongoing | `/benchmark/` page, articles, CSC outreach | Index page live and dated | #7 (analytics fix) |

The Phase 4 targets are proposals; the Phase 0 baseline may move them, and this spec is updated when it does.

Owner decisions referenced above are the numbered list in `docs/hard-problems-brief.md`.
