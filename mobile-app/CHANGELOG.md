# Changelog

All notable changes to this project are documented here, grouped by phase (see `hindi-pdf-editor-spec.md` Section 10 for the phase definitions). Format loosely follows [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased] — 1.2.0: Compress, saved files and opening from other apps, 29 December 2026

Native change, so this needs a new build and can't go over the air. Checked with unit tests, a compile of the native module, the real compress code on six PDFs, and a browser preview. **Not verified on a device.**

### Added

- The app is listed under "Open with" and "Share" for PDFs in WhatsApp, Gmail and file managers (ADR 0017).
- The Files menu has Translate, Merge, Split and Compress, and Delete for PDFs the app saved.
- Compress shows the page it is on and can be cancelled.

### Fixed

- Compress makes files smaller. It saved page pictures at near-lossless quality, so ordinary PDFs came out several times bigger. Now each level has its own picture quality, a PDF that packs smaller without pictures keeps its text, and the app says so when no smaller copy is possible.
- Saved PDFs no longer disappear from Files after 30 newer files, after another file with the same name, or through "Remove from list". Ones that were already lost come back.
- Split starts with no pages chosen, shows its grid at once, and still opens when one page can't be drawn.
- Files: name and size order are one list without date headings, "Oldest first" starts with the oldest, an unknown page count is left out instead of shown as 1, search matches both ways of typing ज़ and ड़, and previews are not drawn again after every tool.
- PDFs opened from Files now show under Recent files on Home, and a missing preview there is drawn again.
- Split, Compress and Translate say when a chosen file can't be opened. Share and pick errors in Files are shown too.
- "Save a copy" keeps the file's name instead of adding "-edited".

## [Unreleased] — Editor opens at once and keeps your pages sharp, 29 December 2026

Checked with unit tests, a browser preview of the app, and the export code run on eight real PDFs with Chromium printing in place of Android's. **Not verified on a device.**

### Changed

- The editor opens as soon as page 1 is ready, then prepares the page on screen and the next one. Before, it drew every page first, which took minutes on a file of 100 pages or more (ADR 0016).
- A saved PDF keeps unedited pages exactly as they were: sharp, searchable and the same size. Before, every page became a picture. Only pages you changed are rebuilt. Translate keeps pages without translated text the same way.
- The page counter sits above the page, so it no longer covers text. Tap it to see all pages or type a page number.

### Fixed

- Tapping a line while the app was still finding text put an empty box on top of the old text. The editor now says it is finding text, says when it could not, and offers to try again.
- Undo after adding a page at the end no longer leaves an empty screen. Undo and redo show the page they changed.
- Text you added has Delete instead of "Restore original".
- The save sheet says "1 line changed on 1 page", not "1 lines changed on 1 pages".

### Added

- Text can be moved with arrows in the line sheet.

## [Unreleased] — Fixes from the December review

### Fixed

- Merge and Split keep the pages of PDFs that are locked against changes. Before, those pages came out blank and the app still said the file was saved. A PDF that needs a password to open is now refused with the existing "may be locked" message.
- The editor warns about old fonts whose names have spaces or hyphens ("Kruti Dev 010", "SHREE-DEV7-0714E") and about Shree Lipi fonts. Before, it let these pages be edited as if they were Unicode. A page with a font whose name cannot be read is now blocked, as unknown encodings are. Checked against the fixture PDFs; not verified on a device.
- Undo and redo no longer remove detected text, so lines stay tappable. Adding a blank page while text is still being detected no longer puts lines, or the "type over old font" choice, on the wrong page.
- A quick double tap on a line opens it once. Before, it made two copies on top of each other.
- Starred files stay starred when opened again, are kept however many newer files are opened, and are not replaced by another file with the same name.
- Translate says at once when a PDF has more than 40 pages, instead of stopping partway. Translate and Compress no longer leave page images in the phone's cache.
- `npm audit fix` without breaking changes: findings drop from 17 (1 critical) to 12 (0 critical). The rest need Expo SDK 57.

## [Unreleased] — Translation on Cloudflare Workers AI, 16 December 2026 (server only)

### Changed

- The shared AI API translates on Cloudflare Workers AI first, with Gemini as fallback (web ADR 0035). The app needs no update; `docs/PRIVACY_POLICY.md` and `docs/DATA_SAFETY.md` name Workers AI. The Play Console data-safety form should list Cloudflare as a processor too.

## [Unreleased] — Dependency patches, 21 November 2026

### Security

- `npm audit fix` and `npx expo install --fix` within Expo SDK 56: patch updates to `expo` 56.0.24, `expo-sharing`, `expo-splash-screen`, `expo-dev-client` 56.0.28, `jest-expo` 56.0.6, Babel, typescript-eslint, `node-forge` and `brace-expansion`. Audit findings drop from 23 to 16; the rest are in Expo CLI tooling and need SDK 57. `expo-sharing` and `expo-splash-screen` contain native code, so this ships with the next native build, not an OTA update.
- `npm run check` passed (276 tests) and npm 10 accepts the lock file (`npm ci --dry-run`). **Not verified on a device.**

### Known issue

- `expo-doctor` flags the Hermes V1 memory regression in SDK 56. The fix is Expo SDK 57; not done here.

## [Unreleased] — Translate fixes (JS only, no native change)

### Fixed — Translate

- AI requests now fail with a typed `AiServiceError` that carries the API error code (`QUOTA_EXHAUSTED`, `RATE_LIMITED` and so on), or `NETWORK` / `TIMEOUT` when no response arrived. Errors the API marks retryable are sent again after 2 s and then 5 s before failing (tested). Before, every failure was a plain `Error`, so the tool could not tell a used-up daily limit from a lost connection.
- Translate says why it stopped. A used-up daily limit, a busy service, no connection, a service that is down, a page whose text could not be read, and a document with no text in the chosen language each get their own message in English and Hindi (`classifyTranslateFailure`, tested). The limit and no-text messages offer no Try again. Before, every failure said "Check your internet connection", including the daily limit.
- Translate no longer reports success for a PDF it did not translate. A text-detection error on any page used to count as "no text", and a run that translated nothing still exported an unchanged copy and opened the Saved screen. Both now stop with an error. **Not verified on a device.**
- Picking the same PDF again no longer uses up another of the free daily documents. Each pick made a random AI job ID, so translating one file twice counted as two of the two allowed per day. The job ID now comes from a SHA-256 of the file name, size and page count (`translationJobId`, tested).
- The free AI allowance is 10 documents a day per device, up from 2; the 50 pages a day ceiling is unchanged and stays the cost cap. Changed in `AI_LIMITS.anonymousDocumentsPerDay` and the D1 trigger (migration `0003_raise_daily_document_limit.sql`). The web Translate tool shows the new number. Takes effect once the migration is applied and the Worker is deployed.

## [Unreleased] — Native UI redesign (1.1.0, versionCode 8)

**Device verification partly done.** A local release APK has run on a phone. Checked there: Files, Home, the logo on all four tabs, the launcher icon, Reader page turns, double-tap zoom and Find, dark-mode chrome, and the bottom navigation in light and dark, English and Hindi. Still to do: Reader pinch zoom, the rest of the Task 16 matrix (every screen in English and Hindi, light and dark, 130% font size), TalkBack, Android back behaviour, and a Home to Edit to Save smoke test on a preview build.

### Added — version 1.1.0

- App version 1.1.0, versionCode 8. The redesign adds native modules (`react-native-gesture-handler`, `react-native-reanimated`, `react-native-worklets`, `expo-intent-launcher`). `runtimeVersion` follows the app version, so the bump keeps over-the-air JS updates for this code away from 1.0.x binaries that lack them.

### Fixed — EAS install

- `@react-native/metro-config` 0.85.3 is a direct dev dependency. `react-native-worklets` requires it as a peer, but npm 11 left it out of the lock file, so `npm ci` on EAS (npm 10) stopped with "package.json and package-lock.json are not in sync" and the 1.1.0 production build failed. Clean installs now pass with npm 10.9.4 and 11.19.1.

### Removed — "Both" language option

- Settings offers English and हिंदी only; the "Both" option (`English · हिंदी` on every label) is gone because the redesigned screens are single-language and the joined text overflowed tiles and tabs (ADR `0014-remove-both-language-option.md`). A saved `bilingual` choice becomes Hindi on load, and any unknown saved value falls back to English (tested). The unused `TOOLS` catalogue in `ToolShell.tsx`, which held the last "bilingual" wording, is deleted.

### Changed — native UI redesign

- Bottom navigation is 64dp tall (was 80dp). Idle tabs show outline icons; the active tab fills its icon, turns its label brand blue and grows a rounded 56x32dp pill with a spring (skipped when the system reduces motion). The old pill drew as a square on Android because of its 9999 radius. Checked on a device in light and dark, English and Hindi.
- The Reader reads like a book. Pages fill the screen one at a time, fitted below the bar, and a swipe left or right turns the page. Pinch zooms about the fingers (1x–4x), a double tap zooms to 2.5x at the tap or back out, and a drag moves around a zoomed page; the page turns only when unzoomed, and zoom resets on the next page (`ZoomablePage`, `fitPage`, `clampPan` and `zoomAround` tested). Find turns to the page of the selected match. Replaces the full-width vertical list, whose pages were too small to read on A4 documents, and its `readerPageLayout` and `currentPageAt` helpers. Checked on a device: page turns, double-tap zoom, drag while zoomed, and Find. Pinch is not driven by the device test tool and is unchecked.
- The blue band on Files, Tools, Settings and the tool screens collapses as you scroll. The search field and Files tabs slide up, shrink and fade out with the scroll, then the sheet slides up and squares its corners, leaving a plain bar. Scrolling back reverses it, and a scroll that stops part-way snaps to fully open or fully collapsed (`useBandCollapse`, `snapOffset` tested). Checked on a device on Files and Home.
- Home stays still: its band no longer collapses, and the page scrolls only when large text pushes it past the screen. Its bottom padding drops the 96dp nav clearance (the nav bar does not overlap the tab) and recent thumbnails are 92x130dp, so the page fits a 6.5-inch phone. Checked on a device.
- Every tab's band leads with the real app logo (the launcher icon's circle, `assets/app-mark.png`, cut from `assets/icon.png`) instead of a typed "हि" tile, which only Home had. Checked on a device on all four tabs.
- The Android launcher icon is no longer cropped. The adaptive foreground and monochrome layers held an 82% circle, past the 66/108dp safe zone, so launchers cut its edges; the circle now fills the safe zone (613px of 1024). Checked on a device (Oppo launcher).
- Dark mode: the Reader and editor bars and the floating editor toolbar are a raised grey (`#262A36`) over a `#14161F` backdrop, and the toolbar has a hairline outline. Before, they were near-black on near-black and hard to see. Category icons use lighter hues in dark mode. Checked on a device.
- Home tab rebuilt edge to edge with the brand band, search pill, six tool tiles and a recent-files strip; the greeting and "100% Offline" badge are gone.
- Files tab rebuilt edge to edge: the brand band holds a search field and source tabs (All, Downloads, WhatsApp, Documents, Starred), and the list is grouped into Today, This week and Earlier (`groupByRecency`, tested). Rows are 72dp with a thumbnail, size, page count, relative time, a star toggle and a ⋮ sheet (Open, Edit, Share, and Remove from list for opened files). Sort and more options open bottom sheets. Without storage access the sheet shows an "Allow access" state with a single-file picker. The Home search pill now focuses the Files search field. The file-details dialog and the Translate, Compress, Split and Merge shortcuts in the row menu are gone; those tools stay on Home and Tools. Scanning, permission, starring and thumbnail logic are unchanged. Without storage access the card sits above the app's own recent and starred files, which are still listed by date.
- Device-scan file times are now converted from epoch seconds to ms when mapped (they had been read as ms, so every scanned file dated to January 1970). Starred entries saved in seconds are normalised on load, and `addFile` records an `openedAt` time (epoch ms) used for dates when a file has no modified time.
- Tools tab rebuilt edge to edge: brand band with a ⋮ About action and four groups (Change text, Pages, File size, Reading) of two-column tiles, each with a short description. The old tool list and badges are gone. The band's 48dp icon button is now the shared `BandIconButton`.
- Settings tab rebuilt edge to edge: on-screen App language (English, हिंदी) and Theme (Light, Dark, System) switches, a Check for updates row (result in a dialog or snackbar), and Privacy policy, Rate on Play Store, Share the app and About rows. The About pop-up is now a bottom sheet with the app mark, version and the same links. The "100% Offline" badge and "Build" line are gone. All four tabs are now edge to edge.
- The ambient background circles behind tabs and tools are removed.
- New shared Saved screen (`ToolDoneScreen`) for file tools: a first-page preview with a green check, the file name, and `folder · pages · size · opens fine`, with Open and Share buttons and an optional Save a copy to a folder button. It is shown only after the output passes a parse-back check (`verifyPdfOutput`, tested: non-empty, re-parses with pdf-lib, expected page count). File sizes now share one formatter (`formatFileSize`, tested).
- Merge rebuilt on the tool layout (`ToolScaffold`): 76dp rows with a thumbnail, `pages · size`, a remove button and a drag handle. Hold the handle for 200ms and drag to reorder; the lifted row scales up with a shadow and the handle turns blue. Row offsets come from a key-to-slot map on the UI thread (`moveSlot`, tested), so the dropped row does not jump when the list reorders, and a cancelled or interrupted drag puts the rows back without reordering. TalkBack gets Move up, Move down and Remove actions (`moveItem`, tested). The Merge button stays disabled with "Add at least 2 files" until two files are added. After the merged file passes the parse-back check, the Saved screen opens; Open shows it in the Reader. Drag uses `react-native-gesture-handler` ~2.31.1 and `react-native-reanimated` 4.3.1 (+ `react-native-worklets` 0.8.3), the SDK 56 versions; the app root is wrapped in `GestureHandlerRootView`. These are native modules, so the dev client must be rebuilt. `react-native-draggable-flatlist` was rejected: last release May 2025 and open New Architecture flicker issues (#602, #621).
- Split rebuilt on the tool layout: a file row with Change, an All pages / Range / Pick pages switch, From and To fields with an inline hint for Range, and for Pick pages a 4-column page grid with check marks, a 3dp blue outline on chosen pages, a count and Select all. The button reads "Save k pages as a new PDF" and is disabled when no pages are chosen or the range is invalid. The Saved screen opens after the parse-back check.
- Compress rebuilt on the tool layout: a file row with Change, a "How small?" heading and three radio rows (Strong, Balanced, High quality, with what each means), and a note that pages are saved as pictures so text can't be selected. The levels keep their render scales (1.3, 1.8 and 2.5 px per pt). The Saved screen opens after the parse-back check and shows the size change ("4.8 MB → 1.2 MB · 75% smaller", `percentSmaller`, tested); if the new file is not smaller, it says so and suggests Strong or Balanced.
- Translate rebuilt on the tool layout: a file row, a Hindi to English / English to Hindi switch, and a note that the text found on the pages is sent online to be translated. While it runs, the screen shows the translate icon, "Translating", the current step (reading, finding text, translating lines, building the file) in the screen's language, a 6dp progress bar and Cancel. Cancel (or the close button or Android back) is checked after text detection and right before each online request, so no page text is sent after Cancel; the run stops and returns to the start screen with no file and no error. The Saved screen opens after the export's parse-back check.
- Reader rebuilt: pages run edge to edge with a 6dp gap under a dark bar (back, file name, Share, ⋮), still rendered at 2.5 px per pt. Full-size renders run one at a time for the current page and the page on each side, and start once the page has stayed put for 150 ms, so scrubbing past pages does not render them. Images more than two pages away are dropped to keep memory bounded. The current page now follows the scroll offset, not a 40% visibility rule, so it also updates on landscape tablets, where no page is ever 40% visible (`currentPageAt`, `nextPageToRender` and `keepNear`, tested). A "3 / 12" pill shows while scrolling and fades 1.5 s after it stops. A 56dp Edit button opens the editor. The bar and Edit button hide on scroll down, come back on scroll up and toggle on a tap on the page. A fast scroller on the right edge (16x56dp thumb) shows a preview bubble with a small page thumbnail and the page number while dragged, and jumps at most once per 50 ms (`createThrottle`, tested). The ⋮ menu has Go to page (a full-screen 3-column page grid with the current page outlined and a page-number box with an inline error), Translate, Reading theme (a Day / Sepia / Night sheet), Print and File info (name, pages, size, folder and modified date, each shown only when known), and Open with (see below). Page heights now come from `readerPageLayout` (tested), so jumps to a far page land on it. The old header, Scroll/Single switch, zoom buttons, fullscreen mode, Prev/Next pill and emoji buttons are gone; pages show at full width for now, and pinch-zoom is a follow-up.
- Reader gains Find in file (⋮ menu or the bar's search icon). The bar becomes a search field with Close and Clear, and a 330dp results panel docks at the bottom without blocking the pages. The PDF has no text layer, so Find reads each page with the same on-device OCR as the editor (rendered at 3 px per pt, image deleted once read), starting at the current page and working outward, one page at a time; only the line text and boxes are kept, in memory, for the open file. The panel says "Searching page i of n" until every page is read, then the match count, with previous and next buttons. Rows show `p. N` and the line with the match in brand colour; tapping one scrolls to that line and highlights every matched line in translucent brand colour (current match 35% with a 2dp underline, others 18%), so the text stays readable on every Android version. The selected match is kept by page, line and occurrence, so it stays put while results for earlier pages arrive, and the arrows step from it (`matchKeyAt`, `indexOfMatch`, `stepMatch`, tested). Matching ignores Latin case and Unicode composition, so a decomposed nukta matches a precomposed one (`findMatches`, `searchOrder`, tested). Pages that can't be read are counted under the header. Android back closes Find first; closing it stops the reading.
- The custom pop-up (`AppPopup`) is gone. Tool errors now open a dialog that says what failed and what to try next, with Try again and Close (`useErrorDialog`). Successful saves show a short snackbar ("Saved", or "PDF ready" after an edit export). Merge disables its button with a hint until two PDFs are added, and the Reader's go-to-page box shows an inline error. The old-font notice in the editor is now a bottom sheet that opens on legacy-font pages and reopens when a blocked page is tapped: Cover and retype or Just read for a known old font, and only OK when the font could not be checked. Choosing Cover and retype shows a snackbar, and while that mode is on an "Old font page" chip sits above the page; tapping it reopens the sheet. The font picker is a bottom sheet with radio rows, a Hindi sample per font and On phone or Download status.
- Reader ⋮ menu gains Open with (after Print): opens the PDF in another app through the system app picker (an `ACTION_VIEW` intent, so Android's resolver may open the default PDF app directly; `openWith`, using `expo-intent-launcher` ~56.0.4, the SDK 56 release, and the app's FileProvider for app-storage files; picked `content://` files pass straight through). If no app can open it, or the file can't be shared, an error dialog says so. `expo-intent-launcher` is a native module, so the dev client must be rebuilt. **Not verified:** device check pending (no device connected).
- Editor rebuilt on the dark editor chrome: a dark bar with Close, the file name, a 40dp Save pill and ⋮ (Add a blank page after this one). In Change text mode, detected lines get a brand-tint background, and a "Tap a line to change it" pill shows until the first edit. A floating dark toolbar (12dp from the sides, 24dp above the bottom inset) holds Change text, Add text and Cover old text (active mode in a brand circle), Undo and Redo (40% when unavailable, using the store's existing bounded history) and Show original, which hides every edit while it is held. Multi-page files get a dark `1 / n` pill with previous and next buttons. Close and Android back ask "Discard changes?" only when there are edits not yet saved (`hasUnsavedEdits`, tested). The "Old font page" chip now floats just under the bar and is announced as a button. Every tool now draws its own top bar, so the shell's old Back header is gone. The old "Change PDF", pager, mode tabs, Blank Page and Export buttons are gone.
- Editor line sheet: tapping a line (or a spot, in Add text mode) docks a sheet above the keyboard (`KeyboardAvoidingView`) with "Was:" and the original line, a multiline 18dp Devanagari input with a 2dp brand border, and chips for Font (the font sheet), size in pt (a − / value / + picker, 6–72 pt, the same unit as `TextEdit.fontSizePt`), colour (the line's sampled ink colour first, then five presets) and bold, then Done. The page shows the new text live with a brand underline and tint; page text boxes no longer take typing or touches themselves, so taps always reach the page. A two-finger pinch on the page while a line is open resizes its text. A new text box left empty is removed on Done. Android back closes the font sheet, then the line sheet, then asks to discard. The old white formatting card (`EditToolbar`) and the unused `AppButton` and `DropZone` are gone. User text still reaches the export only through `escapeHtml` in `htmlCompositor.ts` (unchanged).
- Editor Save opens a "Save as a new PDF" sheet: a green "Your original file is never changed." line, a File name field prefilled with `<name>-edited` (`.pdf` shown after it), how many lines on how many pages changed (`changeCounts`, tested), and Save to phone or Share. The typed name is cleaned (path separators and other unsafe characters become `-`, leading dots are dropped, `.pdf` is added once; `outputFileName`, tested). The export runs through the unchanged print pipeline with a "Saving page i of n" overlay, is copied into the app's `Edited` folder under that name (` (2)` is added rather than overwriting an earlier file), passes `verifyPdfOutput` on the copy, is added to Files, and only then opens the shared Saved screen (Open in the Reader, Share, Save a copy to a folder); Share also opens the share sheet. The old "PDF ready" snackbar and Share / Save to Folder buttons are gone. **Not verified:** nothing ran on a device (none connected), including the Devanagari shaping check on `fixtures/devanagari-fixture.pdf`; keyboard docking of the line sheet and the save sheet's name field also need a device check.
- Editor review fixes:
  - Reopening a line now takes its own undo step on its first change, and text and style changes made in one opening undo together (`createEditSession`, tested). Before, undo also removed later lines.
  - The line sheet has Restore original: it removes that line's text and its cover, and can be undone.
  - Tapping a detected line and pressing Done without changing anything, or leaving a new box empty, now leaves no edit, no history step and no "Discard changes?" prompt (`isUntouchedReplacement`, and `revertToCheckpoint` in the edit store, which keeps OCR lines found since; both tested).
  - File names are capped at 200 UTF-8 bytes without splitting a Devanagari cluster (`truncateUtf8`, tested).
  - A failed save deletes the temporary export and the unverified copy. The source file is never touched.
  - Save can't start twice, and Android back is ignored while saving.
  - The changed-lines count includes a line whose text was emptied.
  - Bottom sheets rise above the keyboard (`KeyboardAvoidingView` inside the Modal). **Not verified on a device.**

### Fixed — native UI redesign, whole-branch review

- A file saved from the editor gets its own Home thumbnail; Home cards were blank because the recents entry had none. A file opened in the editor is listed with its real size instead of 0 KB.
- Edited text now matches the original size and line. The size was the OCR box height × 1.08, which gave a 28pt word 33pt; it is now × 0.915 (`fontSizeForOcrLine`). The text box now starts 0.225 × font size below the OCR box top (`textTopForOcrLine`) instead of at it. Both are calibrated on a device against `fixtures/devanagari-fixture.pdf`: after the change, edited क्षेत्र and की land within 2px at 200dpi of the original and ज्ञान about 2pt low, with matching ink height. Translate uses the same size rule, so translated text is smaller too (not checked on a device).
- The editor's live preview no longer cuts off matras, bindu and reph. The text box has room above and below the line and moves up by the same amount, so the text stays where the export puts it.
- Changing a detected word no longer erases its neighbours. The cover box was forced to at least 72pt wide (the typing box's minimum), so a short word such as `और` hid the words next to it in the saved PDF. The cover box now comes from `ocrMaskRect` (tested): the OCR box plus a small side pad and the existing top pad for matras and reph. The typing box keeps its minimum width. This bug predates the redesign. Verified on a device by exporting `fixtures/devanagari-fixture.pdf` after editing seven words and rasterising it with `pdftoppm`: neighbours intact, and reph, conjuncts and matras shaped correctly.
- Tapping a word in the editor now picks the word under the finger. Edge-to-edge screens leave the status bar out of `measureInWindow`, so every tap landed one status bar (about 45dp) lower and picked the line below. `PdfPageViewer` now measures its origin with `measure()`, in the same space as touch `pageX`/`pageY`. Verified on a device (Oppo CPH2381, Android 14) with `fixtures/devanagari-fixture.pdf`.
- Leaving the editor by any route (Close, Android back, or the Saved screen's Open) now drops its document, undo history and page renders, which are deleted from the app cache (`pageImageUris` and `deletableRenderUris`, tested; never the source PDF). The Home and Files thumbnail for a file opened in the editor is now its own 0.5 px/pt render, like the other tools, so closing the editor no longer blanks it. A file still opening when the editor closes is dropped, and its renders are deleted, instead of refilling the store. Before, Saved → Open kept the last file in memory, and the next Edit tile skipped the picker and reopened it. **Not verified on a device:** Edit → Save → Open → back → Edit should show the picker.
- Merge, Split, Compress and Translate outputs no longer stay in the app cache, which Android may clear (ADR `0015-tool-outputs-in-app-storage.md`). After the tool builds its file, the shared `persistOutput` (tested) copies it into `Merged/`, `Split/`, `Compressed/` or `Translated/` in the app's own storage, adds ` (n)` instead of overwriting, checks the copy with `verifyPdfOutput`, then deletes the cache file. The editor's `Edited/` copy now uses the same module. If the copy fails, the error dialog opens instead of the Saved screen. Files lists the permanent copy. The name rules (`outputFileName`, `truncateUtf8`) moved to `src/lib/outputFileName.ts`. Translate cancelled during export no longer leaves its file behind.
- Close or Android back from Edit or Translate opened in the Reader now returns to the Reader with the same file, instead of the tabs (`toolSessionReducer`, tested). Only one level is remembered: back from that Reader goes to the tabs, and opening a tool any other way (a tab, the Saved screen's Open) forgets it. The Reader reopens at page 1. **Not verified on a device.**
- The Saved screen no longer says `Files · … · opens fine`. It shows `pages · size` and says the file is saved in this app and listed in Files, and that Share or the Reader's Open with put it in another app. The editor's "Save to phone" button is now "Save in this app", because the file goes to the app's private storage, not a folder other apps can see.
- Bottom sheets are at most 90% of the window height, and taller content scrolls, so the title stays below the status bar with the keyboard up. **Not verified on a device.**
- Split's page grid gap is 12dp (was 10dp, off the spacing scale).
- Removed unused code: `ScreenHeader.tsx`, `src/ui/Chip.tsx` and the Files tab's `onOpenTool` prop.

## [Unreleased] — Mobile Web Parity & Architecture Overhaul

### Security — dependency updates before 1.0.1

- `npm audit fix` (non-breaking) moved Expo to its latest SDK 56 patches (`expo` 56.0.23, `expo-modules-core` 56.0.28, `expo-updates` 56.0.27, `expo-file-system` 56.0.11) and patched transitive tooling such as `shell-quote`, `nanoid` and `@xmldom/xmldom`. Production audit findings went from 36 (1 critical) to 17 (0 critical). The remaining 17 are in Expo CLI and Metro build tooling, and clearing them needs a major Expo upgrade.
- `npx expo install --fix` aligned six packages with SDK 56. `expo-linear-gradient` had been declared as `^57.0.1`, an SDK 57 release, and is now `~56.0.4`.
- **Verified:** typecheck, lint and 173 Jest tests pass, and a local release build with R8 succeeds. **Not verified:** these native patch updates have not run on a device yet.

### Fixed — Android app stability (Play Console, 1.0.0 / versionCode 6)

- **The release build could hang in R8.** With the template's 2 GB Gradle heap, `minifyReleaseWithR8` ran out of memory and Gradle hung until CI timed out. `app.config.ts` now sets `org.gradle.jvmargs=-Xmx6g` through a small config plugin, so EAS builds get it too. The CI smoke test then passed: the `:pdfrender` helper started for Files-tab thumbnails, the app survived a SIGSEGV of the helper, and the app process logged no fatal errors.
- **Release workflow** (`.github/workflows/android-release.yml`, run by hand). It builds a release APK, then runs `scripts/android-smoke-test.sh` on an Android 14 emulator. The test launches the app and opens the Files tab with valid, truncated and garbage PDFs. It kills the `:pdfrender` helper with SIGSEGV and checks the app survives, and it fails on fatal errors from the app process. With `release` ticked and a green smoke test, the workflow builds on EAS and submits to Play as a draft. That needs an `EXPO_TOKEN` secret. It uses a `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` secret when present, and otherwise the key stored in Expo (`production-eas-key` submit profile).
- **Version 1.0.1 (versionCode 7).** The native module changed shape (render results now carry `widthPt`/`heightPt`). `runtimeVersion` follows the app version, so the bump keeps over-the-air JS updates for this code away from 1.0.0 binaries.
- **Verified in the session that made these changes:** lint, typecheck, 173 Jest tests and Prettier pass. The `pdf-page-image` Kotlin compiles without warnings against the Android 14 framework classes (Robolectric `android-all`), with Expo API stubs. `expo prebuild` emits `android:screenOrientation="unspecified"` and versionCode 7, and autolinking resolves `expo-screen-orientation`. **Not verified:** nothing ran on a device or emulator (no Android SDK in that environment). Check before release: open a damaged PDF from the Files tab; edit and export a multi-page Hindi PDF; rotate on a tablet or foldable.
- **Native crashes in the system PDF engine** (`libpdfium.so` SIGSEGVs in `CPDF_Document::CPDF_Document` and `CPDF_Page::~CPDF_Page`). All PdfRenderer calls now run in a separate `:pdfrender` process (ADR `0011-pdfium-in-a-separate-process.md`). A damaged or half-downloaded PDF now makes that call fail with "the file may be damaged or unsupported" instead of closing the app. Page bitmaps are capped at 16M px, and the renderer returns each page's size in points so capped pages keep correct geometry. Needs checking on a device: no Android SDK or device was available when this was written.
- **Opening a PDF in the editor started text recognition on every page at once.** Each page runs two ML Kit passes that each decode the full 3× page image (~18 MB for A4), so a 20-page file could need about 700 MB. That risks an out-of-memory crash, and garbage-collection stalls that can lead to ANRs. Pages are now recognised one at a time, in page order.
- **Colour sampling decoded the whole page image to read one small box.** `sampleAverageColor` and `sampleTextColor` now decode only the needed rectangle with `BitmapRegionDecoder`, and read it with one `getPixels` call instead of a `getPixel` call per pixel. For A4 that is a few hundred KB instead of ~18 MB per tap. This is Play's bitmap-optimisation recommendation. The sampling maths is unchanged.
- **Viewer: the next or previous page could stay on its loading state forever.** Each finished render re-ran the render effect, which discarded the results of pages still rendering but left them marked as in flight. Results are now kept while the same file is open, and a page that fails to render is not retried in a loop.
- **Large screens** (Play recommendation): the manifest no longer locks the app to portrait, so tablets and foldables rotate. Phones stay portrait through a runtime lock, because the fixed home screen doesn't fit a landscape phone (ADR `0012-portrait-phones-rotating-large-screens.md`). The tab pager and the viewer now follow width changes, and the pager no longer reopens on Home while the nav bar shows another tab after a tool closes. The top inset comes from safe-area insets alone, not the legacy `StatusBar.currentHeight`.
- **The Files tab re-rendered failing thumbnails on every list update.** A PDF whose thumbnail fails (damaged, encrypted, still downloading) is now remembered for the session and shows the placeholder icon. Unopened device files over 50 MB no longer get a rendered thumbnail.

### Fixed — Website tools

- **Named author**: all 13 articles now carry a visible byline ("By Manish" / "लेखक: Manish") and a Person JSON-LD author: Software Engineer at Pruning Labs, with LinkedIn `sameAs`, replacing "Hindi PDF Editor Team". The About pages describe him and link the Person to the Organization as founder. The article generator template uses the same author.
- **Translate read Kruti Dev PDFs as English.** Legacy fonts store Hindi as Latin letters, so direction detection took their embedded text for English. Legacy-font pages now count as Hindi, and a failed font check yields no guess (fail closed). Checked with the new `mobile-app/fixtures/legacy-krutidev-fixture.pdf`. The same file also confirmed that the web editor blocks editing on legacy-font pages, with the warning in English and Hindi.
- **Hindi pages had English progress messages and an English crash screen.** Translate's progress, errors and cancel message now come in Hindi too, and so does the error-recovery screen (`RecoveryScreen.tsx`).
- **Removed an internal setup note shown publicly on `/support/`** (the Cloudflare Email Routing reminder).
- **Added `/about/` and `/hi/about/`**: who makes the tool, how it works, what data leaves the device, and what it must not be used for. The Organization JSON-LD now carries `legalName` and the GitHub `sameAs`.
- **Edit, Translate, Split and Compress failed to open any PDF on browsers without `Map.prototype.getOrInsertComputed`** (for example Chromium 141), with "getOrInsertComputed is not a function". pdf.js 5.7's modern build calls that very new API. The app now imports pdf.js's legacy build, which polyfills it in both the main thread and the worker. Verified in Chromium 141 with no polyfill: Hindi edit and export, split, compress, and translate language detection.
- **Compress no longer hands back a bigger file.** Text-based PDFs can grow when every page becomes a JPEG (for example 36.1 KB → 41.2 KB). The tool now downloads nothing in that case and says why.
- **An explicit `?lang=` link now wins over a saved language preference**, and becomes the new saved choice. Before, a saved Hindi preference sent a `?lang=en` link to the Hindi page after a second redirect.

### Changed — Website SEO: crawlable pages

- **Prerendered website pages (ADR `0010-prerendered-web-pages-and-path-urls.md`)**: the home page and each tool are now static HTML at build time, in English and Hindi. There is one URL per tool and language (`/merge-pdf/`, `/hi/merge-pdf/`, …), with per-page titles, canonicals, reciprocal hreflang and JSON-LD.
- `/` is now the canonical home (previously a 302 to `/edit/`). `/edit/` returns a 301 to `/`, and old `?tool=`/`?lang=` links forward to the new paths.
- Each tool page has a visible H1, intro, how-to steps and FAQ that describe only what the tool does.
- The hero no longer starts invisible until JavaScript loads.
- The internal SEO playbook is no longer published with the site.
- **hreflang fixed site-wide**:
  - The English legal pages now link reciprocally with their `/hi/` versions.
  - Articles no longer declare false alternates: they had pointed `en`/`hi` at themselves or at unrelated articles. The article generator no longer emits them either.
  - The build (`scripts/check-seo.mjs`) now fails if a page's canonical is not its own URL, or if an hreflang set is not reciprocal.
- **Real 404 page**: `web-app/404.html` is a bilingual, `noindex` page linking to the tools. Without a top-level `404.html`, Cloudflare Pages treated the site as a single-page app and answered unknown URLs with a 200. Checked with `wrangler pages dev`: unknown paths now return 404.
- **Claims match the product**:
  - Removed "vector PDF", "100% local / zero uploads", "HarfBuzz", "Mangal" and "convert Kruti Dev to Unicode" from the site, articles and `llms*.txt`. Web export is page images, and AI OCR and translation send data after the user consents.
  - The comparison table no longer makes unsourced claims about named competitors.
- **Removed forgery-adjacent guides**: three articles told readers to change names, roll numbers, exam dates and plot details on issued admit cards and land records. They were deleted and 301-redirected to the affidavit and Bhulekh guides. Those two guides were rewritten around the legitimate process: a notarised affidavit, or a correction application to the issuing office.
- `web-app/DEPLOYMENT.md` has a checklist for Cloudflare's AI-crawler settings, which can block answer-engine bots before `robots.txt` applies. It also covers Bing Webmaster Tools.
- **Search Console follow-up**: `/edit/` earned about 275 of roughly 330 clicks, mostly for "hindi pdf editor" searches.
  - A Pages Function (`web-app/functions/edit/index.js`) now 301s `/edit/` and `/edit/?tool=…` straight to `/` or the matching tool page. `_redirects` cannot match query strings.
  - The home title and H1 now lead with "Hindi PDF Editor" and target "online free" and "Hindi font".
  - The edit page targets "edit Hindi text in PDF" and has a new FAQ on which Hindi font is used.
- **IndexNow**: the key file is hosted at the site root, and `web-app/scripts/indexnow.mjs` submits all sitemap URLs to Bing and the other IndexNow engines.
- **Article rewrites**, driven by Search Console impressions:
  - The Parimarjan Plus guide went from about 150 to 850 words. It covers the two application types, documents, the self-declaration, why applications get reverted, and status and helpline.
  - The name-mismatch affidavit guide went from about 300 to 800 words. It covers the correction window, what the affidavit must say, the process, and when an affidavit is not enough.
  - Both have new titles for click-through, visible FAQs that match their JSON-LD, an Article image, and no emoji.
  - Three more rewrites:
    - "Fix broken Hindi fonts" is now a guide to four different failure modes: scattered matras, empty boxes, copy-paste gibberish, and legacy fonts.
    - "हिंदी पीडीएफ कैसे एडिट करें" now covers Gboard Hindi and Hinglish setup, the editing steps, and what not to edit.
    - The English Kruti Dev guide explains why the text shows as gibberish, and gives three routes: convert, rebuild, or overlay.
  - The remaining eight articles were rewritten, all researched and with new titles:
    - The 100KB guide covers scan settings and step-wise compression, plus photo and signature KB limits for SSC, UPSSSC and UPSC.
    - The e-District self-declaration guide is corrected: no notary is needed, and the IPC reference is gone.
    - The e-stamp guide explains how to measure your own certificate instead of trusting a fixed 4.5-inch margin.
    - The UP Bhulekh guide now follows the Section 38 UP Revenue Code 2006 process.
    - The translate guide covers four approaches.
    - The merge guide covers document order and staying under size limits.
    - The compress-scanned guide covers legibility checks.
    - The Kruti Dev guide now has a Hindi version.
  - Removed claims about features that do not exist: "Portal Safe (100KB)" and "e-Stamp" presets, and the translate tool's supposed manual choice of direction.
  - Article pages no longer scroll sideways on phones.
- **Hindi tool UI**: on `/hi/` pages, every tool's labels, steps, buttons, popups, hints and warnings are now in Hindi, through a small `useTx(en, hi)` helper in `lib/i18n.tsx`. Pipeline progress messages and the error-recovery screen stay English for now.
- **Legacy-font copy corrected**: the articles and FAQs had described the Android app's replacement mode as a web feature. The web editor blocks editing on legacy-font pages.
- **Headers and sitemap**:
  - Unhashed `/assets/*` now revalidate daily instead of being cached immutably for a year.
  - HSTS is added.
  - The daily article bot is paused.
  - The build syncs each article's `dateModified` into the sitemap `lastmod`.

### Added — Unified Design System & Vector Icon Infrastructure

- **Unified Design System (`design-system.md` & ADR `0009-unified-design-system-and-ui-tokens.md`)**:
  - Saved `design-system.md` across repo root, `mobile-app/`, and `web-app/`.
  - Added strict, non-negotiable design system rules in `AGENTS.md` governing color tokens, category accent chips, Devanagari equal typographic weight, component geometries, spacing scales, and zero-emoji UI standards.
  - Aligned `mobile-app/src/theme.ts` with design system tokens (`brand.primary` `#1843DD`, `brand.primaryDeep` `#3226B8`, `brand.primaryTint` `#EEF2FF`, category chips, neutral text/surfaces, and 12px squircle chips).
- **Vector Icons Migration**:
  - Installed `@expo/vector-icons` and `react-native-vector-icons` with full TypeScript support.
  - Completely replaced all emojis across every screen and component (`BottomNavBar.tsx`, `HomeScreen.tsx`, `FilesScreen.tsx`, `ToolsScreen.tsx`, `ToolShell.tsx`, `DropZone.tsx`, `AppStatus.tsx`, `EditPdfTool.tsx`, `ViewPdfTool.tsx`, `MergePdfTool.tsx`, `SplitPdfTool.tsx`, `CompressPdfTool.tsx`, `TranslatePdfTool.tsx`, `ProfileScreen.tsx`) with crisp vector icons.
- **Top Safe Area & Status Bar Resolution**:
  - Dynamically resolved `topInset` on Android using `Math.max(insets.top, Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 0)` in `ToolShell.tsx`.
  - Configured status bar transparency in `App.tsx` preventing camera punch-hole / notch clipping on modern Android devices.

- **Mockup Design Screens Implementation**:
  - **Screen 1: Home Dashboard (`src/screens/HomeScreen.tsx`)**: Matches `hindi_pdf_editor_home_dashboard.png` with brand header (`ह Hindi PDF Editor`), `नमस्ते!` hero greeting, 6-tool grid (`Edit PDF`, `Translate`, `Merge`, `Split`, `Compress`, `PDF Viewer`), and recent documents list with thumbnail previews.
  - **Screen 2: Files Manager (`src/screens/FilesScreen.tsx`)**: Matches `hindi_pdf_editor_home_dashboard (1).png` with search bar (`Search files / फाइलें खोजें`), category filter tabs (`All Files`, `Downloads`, `Starred`), document cards with bilingual Hindi/English titles, file size & date, context menu (`Star`, `Share`, `Remove`), and floating `+` action button (FAB).
  - **Screen 3: Split PDF Workspace (`src/tools/SplitPdfTool.tsx`)**: Matches `hindi_pdf_editor_home_dashboard (2).png` with 4-column visual PDF thumbnail grid, active blue checkmark selection overlays, page number pills, `Extract all pages` vs `Split by range` options, and full-width CTA.
  - **Screen 4: Merge PDF Workspace (`src/tools/MergePdfTool.tsx`)**: Matches `hindi_pdf_editor_home_dashboard (3).png` with reorderable file cards, page thumbnails, `≡` drag handles, `+ Add More Files / और फ़ाइलें जोड़ें` button, and full-width CTA.
  - **Screen 5: Multi-Step DropZone (`src/components/DropZone.tsx`)**: Matches `pdf_file_selection_screen.png` with 3-step progress indicator (`(1) Select PDF` → `(2) Edit` → `(3) Download`), dashed card with cloud upload icon, and privacy trust badges.
  - **4-Tab Bilingual Bottom Navigation (`src/components/BottomNavBar.tsx`)**: 4 main tabs (`Home / होम`, `Files / फाइलें`, `Tools / उपकरण`, `Profile / प्रोफ़ाइल`).
  - **Dynamic Core Integration & Zero Dummy Items**:
    - Removed all static/mock data across Home, Files, Split, and Merge screens.
    - Added local persistence via `FileSystem.documentDirectory` in `recentFilesStore.ts` to retain recent, downloaded, and starred PDFs across restarts.
    - Dynamic thumbnail generation for all imported, edited, translated, merged, split, and compressed PDFs using native `renderPage`.
    - Real-time search query filtering and category tab switching (All Files, Downloads, Starred) on Files screen.
    - Integrated document picker, native sharing, and folder saving across all tool workspaces.
    - **Comprehensive Device PDF Discovery & File Management in Files Screen (`src/screens/FilesScreen.tsx`)**:
      - Enhanced Android MediaStore ContentResolver queries (`scanDevicePdfFiles` in `PdfPageImageModule.kt`) to scan `MediaStore.Files`, `MediaStore.Downloads`, public storage directories (Download, Documents, DCIM, CamScanner, Adobe Acrobat, Bluetooth), WhatsApp Documents, and Telegram Documents.
      - Extracts folder names, exact byte sizes, and last modified timestamps.
      - Added horizontal scrollable Folder Chips filter row (e.g., `All Folders`, `Download`, `WhatsApp Documents`, `Documents`, `CamScanner`) with per-folder document counters.
      - Added multi-criteria Sort Modal supporting Date (Newest/Oldest), Name (A-Z/Z-A), and File Size (Largest/Smallest).
      - Added 5 category tabs (`All Files`, `Downloads`, `WhatsApp`, `Documents`, `Starred`).
      - Added rich Context Menu Action Sheet (✏️ Edit Hindi, 🌐 Translate, 🗜️ Compress, ✂️ Split, 📑 Merge, ⭐ Star, 📤 Share, ℹ️ File Details, 🗑️ Remove).
      - Added File Details & Properties modal showing file name, Hindi transliteration, folder location, exact byte size, page count, modified timestamp, and URI path.
      - Added lazy background thumbnail generation and page counting with in-memory caching.
      - Virtualized `FlatList` with `RefreshControl` pull-to-refresh for smooth 60fps/120fps scrolling across hundreds of device files.

- **Multi-Tool Shell (`src/components/ToolShell.tsx`)**: Unified mobile tool shell featuring frosted floating header, `ह` brand badge, horizontal tool switcher pills (Reader, Edit, Translate, Merge, Split, Compress), and animated 3-step progress nodes.
- **Dedicated Tool Screens**:
  - `src/tools/ViewPdfTool.tsx`: Dedicated PDF Reader & Viewer separate from the Editor with continuous vertical scroll and single-page flip modes, 3 reading themes (Day Light, Warm Sepia, Night Dark Mode), zoom in/out/fit controls, fullscreen distraction-free reading mode, floating page indicator with jump-to-page dialog, native printing, sharing, and 1-tap seamless handoff to Edit or Translate.
  - `src/tools/EditPdfTool.tsx`: WYSIWYG editor with 3-mode selector (✏️ Edit with OCR hit testing, ➕ Add Text, 🧼 Erase drag-to-mask), page navigator, undo/redo checkpoints, font picker modal, and Plan A export.
  - `src/tools/TranslatePdfTool.tsx`: Dedicated bilingual translation tool with direction selector (`Hindi → English`, `English → Hindi`), on-device OCR, backend Gemini translation, automatic text replacement masks, and Plan A export.
  - `src/tools/MergePdfTool.tsx`: Multi-PDF combiner supporting file selection, visual ordering controls, removal, and local native merging.
  - `src/tools/SplitPdfTool.tsx`: Page range extractor supporting custom start/end page boundaries with validation.
  - `src/tools/CompressPdfTool.tsx`: Local scan optimizer supporting Balanced, Strong, and High-Res compression presets via native rasterization.
- **Native PDF Operations (`src/lib/pdfOps.ts`)**: Pure client-side PDF manipulation routines (`mergePdfFiles`, `splitPdfFile`, `compressPdfFile`) with unit test coverage (`src/lib/pdfOps.test.ts`).
- **Web-Aligned UI Component Suite**:
  - `src/components/AppButton.tsx`: Full pill standard (`radius.full`), rich variants (`primary`, `secondary`, `danger`, `ghost`, `success`, `subtle`), loading state, and tactile press scaling.
  - `src/components/AppPopup.tsx` & `src/components/appPopupContext.ts`: Promise-based modal dialog provider with tone icons (Info, Success, Warning, Error) replacing native `Alert.alert` calls.
  - `src/components/DropZone.tsx`: Mobile file picker card with dashed accent border, -3° rotated squircle icon badge, and security trust badges.
  - `src/components/AppStatus.tsx`: Clean status banners for spinners and alerts.

### Changed — Design Tokens & Monolith Deconstruction

- **Design System (`src/theme.ts`)**: Upgraded theme to match web app's warm cream palette (`#FBF8F1`), midnight navy (`#050839`), electric brand blue (`#1843DD`), tool category colors (Emerald, Lavender, Amber, Coral), shadows, and radii.
- **`App.tsx` Refactor**: Deconstructed the ~2,300-line monolithic file into a clean root component (~60 lines) wrapping providers, `ToolShell`, and modular tool views.
- **`EditToolbar.tsx`**: Redesigned floating toolbar with typography chips, numeric font size stepper (`A-`/`A+`), double-ring color swatches including pure White preset, and pill buttons.
- **`ToolShell.tsx` & `App.tsx` Navigation Overhaul**: Added a fixed 5-tool bottom navigation bar with icons on the home tool hub. When any tool is selected, the bottom bar is completely hidden and the workspace expands to full-screen mode with an intuitive "‹ All Tools" back navigation header. Removed the About button from the header for a clean, distraction-free interface.
- **Contrast-Aware OCR Text Color Detection (`PdfPageImageModule.kt` & `imageColor.ts`)**: Upgraded `sampleTextColor` from luminance-only percentile (which incorrectly sampled dark/colored backgrounds on light text) to a contrast-distance clustering algorithm that accurately detects white and light text on colored/dark PDF backgrounds.

## [Unreleased] — Pre-Phase 0

### Changed — unified web brand experience

- Rebuilt every browser tool around the homepage visual language: floating glass navigation,
  one-tap tool switching, soft branded color systems, connected progress steps, compact in-work
  headers, private-file upload cards, responsive work panels, and a shared legal/support footer.
- Removed the repeated promotional summary banner from Edit, Translate, Merge, Split, and Compress
  while preserving each tool's connected Select PDF, action, and Download progress steps.
- Centered the visible progress-step sequence on the same horizontal axis as the tool tab switcher.
- Standardized buttons, selected-file summaries, settings, security checks, loaders, feedback
  banners, recovery UI, text-format controls, legacy-font warnings, and PDF editing states across
  Edit, Translate, Merge, Split, and Compress. Mobile layouts use swipeable tool/progress rails and
  full-width actions without creating page-level horizontal overflow.

### Removed — homepage Android and privacy sections

- Removed the Play Store screenshot carousel, the homepage privacy feature block, and their header
  navigation anchors. The dedicated Privacy Policy remains linked from the footer, while the Play
  Store assets remain available for social-sharing and search metadata.

### Added — Android app marketing previews

- Added the current Play Store phone and tablet creatives to the web marketing page as a
  lazy-loaded Android showcase, with descriptive image text, large social preview metadata, and
  SoftwareApplication screenshot data for search engines.

### Changed — local AI development configuration

- Made the web AI API endpoint configurable through the documented public
  `VITE_AI_API_BASE_URL` variable. Local Worker origins and hostnames now live in the ignored
  `.dev.vars` workflow instead of weakening production CORS or Turnstile allowlists.

### Fixed — web editor text replacement and translation

- Replaced native browser alert windows and the editor's translation/security dialogs with one
  accessible, queued, website-themed popup system. The shared modal traps/restores focus, supports
  Escape and backdrop dismissal, adapts to mobile screens, and uses distinct branded states for
  success, warning, information, and errors; lint now prevents native alert APIs from returning.
- Preserved the source region's median local background color for manual edits and translated
  masks, including light-grey and colored surfaces instead of forcing every light background to
  white.
- Split same-baseline text across real column gaps and horizontal reading-order resets, omitted
  private-use icon glyphs from editable text, prioritized exact small/large-box hits before padded
  neighbors, and show a text-edit cursor over detected and active text boxes.
- Restored editing of existing replacement overlays by keeping textarea gestures out of PDF-page
  pointer capture and hit-testing; an existing edit now stays focused when clicked again.
- Made Turnstile action validation environment-specific and still exact: production requires
  `hindipdfeditor.com`/`ai-session`, while local development explicitly expects Cloudflare's fixed
  `example.com` response with no action from the dummy validation key.
- Fixed the blur-before-click race that could dismiss one editor and select the next detected line
  with the same mouse/touch gesture. Pointer intent is captured before blur, synthetic touch clicks
  stay dismiss-only, and Escape/outside actions invalidate delayed color-sampling work before it can
  create a stale mask or text edit.
- Corrected embedded PDF line geometry by treating PDF.js widths as already device-scaled, using
  font ascent for the top edge, and joining split glyph runs only across real geometric gaps. Invalid
  text-map control bytes are stripped and marked as degraded: their accurate boxes remain available
  for manual editing, while translation refreshes those pages with consented Gemini OCR instead of
  translating incomplete Devanagari strings.
- Unified live and exported text layout around browser-native font metrics, content-box outlines,
  and auto-height editors. Devanagari upper/lower marks and wrapped text no longer hide behind a
  one-em textarea; long translated lines are measured and shrunk toward a 6pt floor before wrapping.
- Added neighboring full-page context before translation batching and hardened the Gemini request
  with a trusted system instruction, inert document-data boundary, medium reasoning, closed result
  schema, exact result counts, and allowed line IDs. Failed lines remain available for retry.
- Added focused extraction, geometry, typography, translation-context, prompt-boundary, and
  pointer/async-race coverage across the web editor and AI API.

### Fixed — production readiness audit

- Added honest page-by-page progress while opening and exporting long PDFs. Export progress only
  advances after each isolated page passes the existing parse-back validation, and the UI explains
  when the final merge/validation step is running instead of appearing frozen.
- Preserved the picker-provided document filename rather than showing an opaque Android cache name,
  added a one-tap fit-width zoom reset, and made text size/color/weight changes consistently
  checkpointed so each formatting action can be undone.
- Kept a successful export available when Share/Open or File Manager saving fails or is unavailable;
  both follow-up actions now prevent duplicate taps, catch platform errors, and present a retryable
  alert instead of replacing the valid export with an error state.
- Locked navigation, replacement gestures, export, and document replacement while asynchronous
  text-region color sampling is completing, preventing a delayed replacement from being applied to
  a different page or newly opened document.
- Improved accessibility state for selected editing modes and busy actions, enlarged formatting
  targets, labeled font-size controls, added live progress/error announcements, and made whole-PDF
  translation explicitly report when some lines were applied before a later service failure.
- Raised Android `versionCode` to `5` for the next EAS/Play production bundle.

- Restored the documented lazy per-page OCR policy. Opening a long PDF now starts the two bundled
  ML Kit recognizers only for the visible page instead of launching both recognizers for every
  page concurrently; navigation and whole-document translation request later pages as needed.
- Added unsaved-change protection when replacing the current document, invalidated stale export
  success UI after any later edit/undo/redo, and blocked editing, navigation, export, and document
  replacement while AI OCR or translation owns a document snapshot.
- Hardened the production AI client against empty/non-JSON error bodies and now validates session,
  translation, and OCR responses (version, request ID, text limits, and normalized bounding boxes)
  before any remote result can become an edit.
- Reworked native text-color sampling to fixed-size histograms instead of retaining one boxed
  object per sampled pixel, preventing unusually large OCR boxes from creating an avoidable OOM.
  Page rasterization now always recycles its bitmap, checks JPEG compression success, and removes
  partial output files on failure.
- Added explicit font-load failure UI, scroll-safe legal/font/translation dialogs, accessible
  button roles and states, larger touch targets, descriptive labels for symbol-only controls, and
  an unsaved-state indicator in the editor header.
- Added the SDK-matched first-party `expo-system-ui` config plugin so Android actually honors the
  app's light interface style instead of allowing dark device chrome to clash with light surfaces.
- Updated all Expo SDK 56 packages to their required compatible patch levels, resolved the two
  high-severity dependency advisories, and added repeatable `typecheck`/`check` scripts. Fresh Expo
  Doctor and full npm audit runs report clean.
- Updated Worker and web-editor lockfiles past the vulnerable Wrangler/Miniflare/sharp toolchain.
  The web editor now lazy-loads each PDF tool, reducing its initial JavaScript from about 2.1 MB to
  about 393 KB, splits the export engine into cacheable vendor chunks, and defers that engine until
  an editing tool is opened.
- Raised Android `versionCode` to `4` because EAS production bundles already exist for codes 1–3.
  Removed the unused VIBRATE permission, explicitly disabled Android app backup, and retained only
  the normal network permissions required by Expo while blocking overlay, broad storage, camera,
  microphone, and vibration permissions.

### Added — Phase 4.8 production translation foundation

- Deployed the production AI API Worker on the `localcode.ai@gmail.com` Cloudflare account with D1
  (`hindipdfeditor-ai`), Turnstile, HMAC session secrets, observability logs, and custom domain
  `api.hindipdfeditor.com`. Live smoke tests confirmed Hindi → English and English → Hindi.
- Added **Translate** inside the web Edit PDF tool (page or whole document, both directions) behind
  the same Turnstile + Gemini proxy path used by `/edit/?tool=translate`.
- Auto-detects Hindi vs English source text and enables only the matching translation direction.
  Clicking outside an active edit line dismisses it without selecting a nearby line.
- Replaced Android's bring-your-own-key flow with anonymous signed sessions to the production AI
  API. Removed `expo-secure-store`, the API-key prompt/storage modules, and every direct Gemini
  request from the app bundle.
- Added consent-gated proxy OCR plus Hindi → English and English → Hindi translation for either
  the current page or the whole document. Long OCR pages batch at the shared line limit and results
  remain tied to stable line IDs before becoming mask + Unicode overlays in Render & Print.
- Replaced the web editor's API-key modal and in-browser Opus-MT download with the same secured API,
  added Cloudflare Turnstile session verification, and exposed both translation directions. Removed
  the unused Transformers.js dependency and its large runtime model path.
- Updated in-app, website, privacy, terms, data-safety, store-listing, and machine-readable product
  copy to disclose transient proxy/Gemini processing and anonymous quota metadata. ADR 0008 records
  the credential, abuse-control, privacy, and Render & Print boundaries.
- Upgraded web jsPDF to the patched 4.2.1 line, removed the vulnerable in-browser model dependency
  tree, and scoped Expo's build-time `xcode` package to a patched UUID implementation. Production
  dependency audits for the Worker, web editor, and Android app now report zero vulnerabilities.
- Added the production Cloudflare Worker API for anonymous Android/web sessions, both translation
  directions, consent-gated AI OCR, strict CORS, HMAC session tokens, per-minute rate limiting,
  D1 daily document/page quotas, kill switches, content-free metrics, and structured public errors.
- Kept the Gemini credential exclusively in a Worker secret and set Gemini interactions to
  `store: false`. Translation output is matched by stable line ID, protected document fragments are
  restored byte-for-byte, target-script output is validated, and malformed output fails closed.
- Verified the Worker with 19 unit/integration tests, strict TypeScript, a local D1 migration, a
  Wrangler production bundle dry-run, and a production-dependency audit with zero vulnerabilities.
- Added a dependency-free `@hindipdfeditor/translation-contract` package shared by Android, web,
  and the planned Cloudflare Worker. Runtime validation now defines the two directions, stable line
  IDs, request/response limits, result states, capabilities, OCR boxes, and public error codes in
  one place.
- Added a deterministic twelve-case semantic translation corpus plus a two-page bilingual PDF
  fixture covering formal Hindi/English, tables, proper names, identifiers, dates, amounts, URLs,
  conjuncts, and a reph. The PDF was generated through headless Chrome, parsed as a two-page Letter
  document, text-extracted with Poppler, and visually inspected from independent PNG renders.
- Added Android and web resolution/validation tests for the shared contract. Hardware verification
  remains explicitly deferred at the user's request; no device-only behavior is marked passed.

### Changed — Phase 4.7 reliable export and complete authoring flow

- Raised Android `versionCode` to `3` after confirming production build `2` already finished on EAS; kept dynamic Expo config and checked-in Gradle metadata aligned.
- Kept Export and editor commands clear of Android system navigation using real safe-area insets and wrapping command rows; added Redo with branch-aware history.
- Rebuilt export around exact PDF-point page canvases and one isolated native print per page. Each print is checked for page count/size, merged with `@cantoo/pdf-lib` page copying, and the final output is parsed back. This removes alternating blank sheets without drawing Devanagari through a PDF library.
- Changed the native page rasterizer to 3× scale, `PdfRenderer` print mode, and JPEG quality 97. HTML uses a base64 `<img>` content layer, while masks/text stay in resolution-independent CSS points.
- Forced exported edit text to horizontal writing mode with normal Devanagari word breaking, preventing narrow OCR boxes from stacking shaped clusters vertically.
- Added Android File Manager folder selection and a validated persistent copy; Share/Open remains separate, and the source PDF is never moved or overwritten.
- Added insertion of blank pages and direct typing on confirmed-empty pages. New pages are reindexed together with edit and legacy-warning state.
- Kept unknown font inspection blocked. Positively identified legacy-font pages can now enter explicit raster-only Unicode replacement after warning/confirmation; the app does not decode or reinterpret legacy bytes.
- Added a curated font picker. Noto Sans remains bundled; Mukta downloads from a pinned official Google Fonts commit and must match its expected size/OpenType signature before it is loaded or embedded. Export records the file's real weight shape (`100 900` for variable Noto Sans, `400` for static Mukta) and embeds only fonts used on each isolated page. The fixture caught that mixing an unused variable face with the static face can render black transparency regions in Cairo-based viewers even when Poppler's other renderer looks correct.
- Added focused tests for export page isolation/mixed sizes, save validation, redo branching, blank pages, legacy policy, font validation, HTML escaping, and horizontal export CSS. Desktop Chromium plus independent Poppler renderers visually verified the real Devanagari compositor fixture; physical Android verification remains required for the native raster/print, safe-area, font-download, and Storage Access Framework paths.
- Recorded the architectural amendment and rejected font candidates in ADR 0007; Phase 5 remains deferred.

### Changed — Phase 4.6 stable editor viewport and asset-led UI

- Reworked the home screen to follow the supplied app graphics: a concise Hindi greeting, a high-contrast "open PDF" entry card, and three tappable Edit, Translate, and OCR tool cards. Each tool opens the system PDF picker and leads into the existing editor, rather than advertising unsupported actions with static placeholders.
- Raised Android `versionCode` to `2` for the next production App Bundle.
- Rebuilt the mobile landing/editor layout from the supplied phone and tablet references: branded header, feature cards, blue active tools, soft-gray document workspace, compact page/undo/zoom controls, top-level export, and a wide-screen text-properties panel. Existing Edit, OCR, AI OCR, Translate, paging, undo, legacy-font blocking, and validated export features remain accessible.
- Fixed the keyboard covering/disorienting the editor by removing the page-length outer editor scroll. The page now stays in a fixed viewport, nonessential chrome collapses while typing, and the selected edit is revealed above the resized Android keyboard without re-running on each keystroke.
- Fixed zoomed horizontal navigation by composing horizontal and vertical native scroll surfaces around the same zoomed page; pinch anchoring now clamps against actual page and viewport dimensions.
- Fixed the per-letter jump toward the top-right by assigning every new/replacement `TextInput` a stable PDF-point width, disabling internal input scrolling/font scaling, and setting both Android page scroll surfaces to `scrollsChildToFocus={false}`. The app performs one explicit focus reveal; native transformed-caret requests can no longer move the page on each controlled text update.
- Clamped OCR/mask-derived preferred text widths to the existing 72pt minimum. Tiny OCR word fragments no longer bypass the minimum and wrap normal edits one character per line.
- Increased OCR-derived replacement size from the older undersized ratio to `1.08 ×` the visible OCR box height (6pt floor), with pure unit coverage in `textEditGeometry.test.ts`.
- Added a focused **Move** handle for text overlays. Its persistent capture-first responder blocks the surrounding native page scrollers, previews locally, stays inside page bounds, creates one undo checkpoint, and commits canonical PDF-point coordinates only at gesture end.
- Physical-device verification completed on a Nothing A142 running Android 16: the keyboard kept the selected box visible; an 8-second recording stayed fixed while typing `a`, `b`, `c`; a measured 185×132px handle drag moved the input by the same delta; and forced 200% debug zoom (test hook removed afterward) panned independently on both axes.
- Selected the canonical fixture's OCR-detected `धर्म`, which opened as a device-derived 33pt overlay that visually matched the source line height with correct reph shaping. Export created a separate 98,465-byte, one-page 612×792pt PDF; `pdfinfo`, `pdftotext`, and a 150-DPI `pdftoppm` render all passed, while the source copy's SHA-256 remained identical to the repository fixture.

### Changed — Official brand logo

- Adopted the official ह / blue-circle mark across web (`app-icon.png`, nav/footer/tool shell), Android (`icon.png`, adaptive icons, splash `#1843DD`), and Play Store listing icon + feature graphic.

### Added — Translate Hindi PDF to English

- Mobile: **Translate to EN** applies mask + English overlays for every detected Devanagari line (Gemini translation with the user’s API key), then export via the existing Render & Print pipeline.
- Web: **Translate** at `/edit/?tool=translate` uses free in-browser Helsinki-NLP Opus-MT (no API key). Detects Hindi, translates locally, downloads a new English PDF. Source is never overwritten. First run caches the model from Hugging Face.

### Fixed — EAS dependency install

- Pinned `@react-native/jest-preset` to `0.85.3`, matching `react-native@0.85.3` and satisfying `jest-expo@56.0.5`'s `^0.85.0` peer dependency so production EAS builds can complete `npm ci --include=dev`.

### Added — Play Store website

- Added a Cloudflare Pages-ready static public website in `web-app/` for `hindipdfeditor.com`, including the homepage, privacy policy, support page, terms, data safety summary, sitemap, redirects, and security headers.
- Updated Play Store release documentation and app config to use `https://hindipdfeditor.com/privacy/` and `https://hindipdfeditor.com/support/` instead of the GitHub-hosted policy draft.
- Aligned the Expo slug and Android package identity for the first Play Store AAB: `hindipdfeditor` / `com.hindipdfeditor.app`.
- Updated the EAS production profile to use the explicit `android.versionCode` from `app.config.ts`, since EAS `autoIncrement` is not supported with this dynamic config.
- Added an inactive shared GA4 loader for the website and `docs/GOOGLE_PLAY_AND_WEB_SETUP.md` with Play Console field values, Google Cloud Console guidance, Google Analytics setup, and Search Console DNS verification steps.
- Added `web-app/DEPLOYMENT.md` with target-account deployment steps for `localcode.ai@gmail.com`, after verifying local Wrangler was logged in as a different Cloudflare account.

### Docs

- Wrote `hindi-pdf-editor-spec.md`: architecture ("Render & Print" via WebView/Chromium print pipeline), data model, module specs, and phased build plan (Phase 0–5).
- Wrote `AGENTS.md`: non-negotiable architecture rules, code quality bar, security/safety checks, performance constraints, testing approach, and this documentation practice itself.
- Finalized and version-pinned the tech stack (spec Section 4): Expo SDK 56, `react-native-pdf` 7.0.4, `expo-print`, `@cantoo/pdf-lib` 2.7.1, `zustand` 5.0.14, plus supporting first-party Expo modules. See `docs/decisions/` for the reasoning behind the non-obvious swaps.

### Chore — initial project scaffold

- Fixed a broken local Homebrew `watchman` install (stale `libfmt` dylib link).
- Scaffolded the Expo project (TypeScript template), pinned down from the default SDK 57 to **SDK 56** per ADR 0002.
- Installed the full pinned dependency set from spec Section 4.1; corrected `app.json`'s Android package identity (was auto-generated as `com.medikle.hpescaffold`, later finalized as `com.hindipdfeditor.app` for Play Store release).
- Set up ESLint (flat config, `eslint-config-expo`), Prettier, and Jest (`jest-expo`) — had to pin `eslint` to `^9.18.0` (the `eslint-config-expo`-bundled `eslint-plugin-react` isn't compatible with ESLint 10's removal of the deprecated `context.getFilename()` API) and add the `@react-native/jest-preset` peer dependency `jest-expo` now requires separately.
- Ran `expo prebuild -p android` to generate the native Android project; confirmed `newArchEnabled=true` (New Architecture is mandatory on this SDK, matching ADR 0002).
- Downloaded Noto Sans/Serif Devanagari fonts — first attempt from `notofonts/devanagari`'s assumed raw path silently downloaded HTML error pages instead of font binaries (caught by checking `file` output, not by trusting the download succeeded). Switched to the `google/fonts` repo, which ships these two families as **variable fonts** (`wght`/`wdth` axes) rather than separate static Regular/Bold files — spec Section 4.1/6 updated to match.

### Known issue found during scaffolding, and its resolution

- **`react-native-pdf-page-image@0.2.1` failed to build** (`./gradlew assembleDebug`) — its own `android/build.gradle` pins an isolated, ancient Android Gradle Plugin (3.5.4, ~2019/2020) whose bundled HTTP client can't complete a TLS handshake against Maven Central under the current Gradle 9.x/JDK 17 toolchain. Confirmed not a network fluke (`curl` reaches the same URL instantly). This is the exact risk spec Section 4.2 flagged before any code was written — now confirmed rather than theoretical.
- **Resolved (ADR 0004):** built `modules/pdf-page-image`, an in-house local Expo Module (Kotlin) wrapping `android.graphics.pdf.PdfRenderer` directly, instead of patching the broken dependency. Removed `react-native-pdf-page-image` from `package.json` entirely.
- **Found and fixed a real linking gap** while validating the above: the module's source existed with no `package.json`, so npm and Expo's autolinking could never actually resolve it — it was unreferenced code, not a working module. Added `modules/pdf-page-image/package.json` and wired it into the root `package.json` as `"pdf-page-image": "file:./modules/pdf-page-image"` (Expo's documented local-module convention), then re-ran `expo prebuild -p android`.
- **Verified in this session:** `npx expo-modules-autolinking resolve -p android` now lists `pdf-page-image`; a clean (non-cached) `./gradlew :pdf-page-image:assembleDebug` and `:app:assembleDebug` both report `BUILD SUCCESSFUL`. This is the first time the full app has actually compiled end-to-end.
- **Corroborated by a second, fully-clean rebuild** after freeing local disk space: `./gradlew assembleDebug` from a cold state (517 actionable tasks, 327 actually executed — not just cache hits, including all four ABIs' CMake/C++ compilation) completed with `BUILD SUCCESSFUL` in ~15 minutes, producing `android/app/build/outputs/apk/debug/app-debug.apk` (~186MB). Same conclusion as the scoped check above, now confirmed from a true cold cache rather than a partially-warm one.
- **Not yet verified:** whether the module correctly rasterizes a real PDF page at runtime — no Android emulator or physical device was available in this environment. Build success proves compilation and linking, not runtime correctness. This remains an open Phase 0 checklist item (spec Section 10) and gates the start of Phase 1.

### Added — Phase 0 spike code

- `src/lib/fontAsset.ts`: loads a bundled Devanagari variable font via `expo-asset` + `expo-file-system` and returns it base64-encoded, memoized per session (spec Section 8).
- `App.tsx`: the actual Phase 0 spike screen — hardcoded Devanagari HTML (same sentences as `fixtures/devanagari-fixture.html`: conjuncts क्ष/ज्ञ/त्र/द्य, a reph, matras above and below baseline), base64 `@font-face` embedding, `Print.printToFileAsync` export, and `expo-sharing` to hand the result to an external viewer.
- Verified in this session: `tsc --noEmit`, `eslint .`, and `prettier --check` all pass; `npx expo export --platform android` bundles cleanly (592 modules, both font assets included at their expected sizes) — confirms Metro resolves every import, including the local `pdf-page-image` module's JS side and the `.ttf` asset `require()`s.
- **Not yet verified:** whether running this on a device actually produces a correctly-shaped Devanagari PDF, and whether the exported file opens correctly in two independent PDF viewers — no Android emulator or physical device was available in this environment. This is the actual point of Phase 0 and is unfinished until someone runs it on real hardware and records the result per spec Section 10.

### Added — `coordinateMath.ts` (pure, device-independent groundwork done ahead of Phase 1)

- Implemented `dpToPt`, `ptToDp`, `ptToImagePx` exactly per spec Section 8: three linear scale conversions between dp/pt/px, top-left origin throughout, single width-derived scale applied to both axes.
- Added 11 unit tests covering identity cases, the dp↔pt round trip, the spec's own A4-at-2x worked example, and that both axes scale uniformly (no accidental Y-flip or independent axis scaling) — this is the module AGENTS.md flags as having "no excuse" to ship untested, since a sign/scale error here silently misplaces every edit without a compile error.
- **Fixed a pre-existing gap found while adding the first test file in this repo:** `@types/jest` was installed but never actually loaded by `tsc` (`describe`/`it`/`expect` resolved as unknown globals despite the package being present) — root `tsconfig.json` had no `types` array, and this project's `moduleResolution: "bundler"` setup wasn't implicitly picking up ambient `@types/*` packages the way a default `node`-style resolution would. Added `"types": ["jest"]` to `tsconfig.json`. Confirmed fix with a full-project `tsc --noEmit`, `eslint .`, and `jest` run, all clean.
- This work does not touch anything requiring a device and does not start Phase 1 — it's pure-function groundwork the Phase 1 checklist items (`EditableTextOverlay.tsx`, `htmlCompositor.ts`) will import once Phase 0's device-verification gate (see above) is cleared.

### Added — `editStore.ts` (zustand, spec Section 7/8 data model + store)

- Implemented `DocumentState`/`PageState`/`TextEdit`/`MaskEdit` exactly per spec Section 7, plus a `zustand` store (`createEditStore()` factory + `useEditStore` app-wide singleton) with `loadDocument`, `closeDocument`, `addTextEdit`, `addMaskEdit`, `updateTextEdit`, `updateMaskEdit`, `removeEdit`, `setLegacyFontWarnings`.
- Id generation is injectable (defaults to `expo-crypto`'s `randomUUID`), which matters in practice, not just in theory: `expo-crypto` is a native module and its jest auto-mock returns `undefined` from `randomUUID()` with no error, which would have made every edit collide on the same `id`. Making it injectable let the test suite catch this in the first run instead of shipping a store where `removeEdit` silently deletes every edit on a page.
- 15 unit tests: load/close, add/update/remove for both edit types, out-of-range-page and wrong-edit-type error paths, and that two `createEditStore()` instances never share state (so tests can't leak into each other, and so this store could later be scoped per-document instead of being a single app-wide singleton without a rewrite).
- Like `coordinateMath.ts` above, this is pure-logic groundwork with no device dependency — it does not start Phase 1's UI work (`EditableTextOverlay.tsx`, `PdfPageViewer.tsx`) and remains unused by any screen until Phase 0's device-verification gate clears.

### Added — `legacyFontDetector.ts` (Phase 4 module, built early — no device dependency, pure `@cantoo/pdf-lib` parsing)

- Implemented per spec Section 9: `detectLegacyFonts(pdfBytes)` loads a PDF read-only via `@cantoo/pdf-lib`, walks every page's font resources, and flags any font name matching the known legacy Devanagari prefixes (KrutiDev, Shivaji, Chanakya, DevLys, Walkman-Chanakya, Agra, Amar).
- Real-world font-structure finding while building this: our own `devanagari-fixture.pdf` (produced by `expo-print`/Chromium) embeds every font as **Type3**, and the PDF's `BaseFont` key is absent on most of them — the true font name only shows up in `FontDescriptor.FontName`. A naive `BaseFont`-only check would have silently detected nothing on our own fixture. `readFontName()` checks `BaseFont`, then `FontDescriptor.FontName`, then recurses into `DescendantFonts` for Type0/CID fonts, so it works across the font structures actually seen in the wild, not just the simplest case.
- 22 unit tests: the full legacy-prefix list, case-insensitivity, prefix-vs-substring correctness (`Amar` must not false-positive on an unrelated name that merely contains it), a real negative-path check against `fixtures/devanagari-fixture.pdf` (confirms zero false positives on our actual Unicode fixture), and a positive-path check against a real PDF built with `@cantoo/pdf-lib` whose embedded font was renamed to a legacy pattern.
- This is nominally Phase 4 scope, built ahead of order because it needs no device and no other unbuilt module — same rationale as `coordinateMath.ts`/`editStore.ts`. `LegacyFontWarning.tsx` (the UI banner that surfaces this) is not built yet.
- Also fixed a related tsconfig gap this surfaced: the previous `"types": ["jest"]` (added when `coordinateMath.test.ts` was written) excluded `@types/node`'s ambient globals, so a Node-based test file (`fs`, `path`, `__dirname`) failed to typecheck. Added `@types/node` as an explicit devDependency (previously only present transitively) and `"node"` to `tsconfig.json`'s `types` array; confirmed no ambient-type conflicts with the RN/DOM globals already in use via a full `tsc --noEmit`.

### Added — `htmlCompositor.ts`, `exportPdf.ts` (remaining device-independent groundwork)

- **`htmlCompositor.ts`**: `escapeHtml`, `pageHtml`, `documentHtml` exactly per spec Section 8. Masks are always partitioned to render before text in DOM order regardless of `editStore` insertion order (not relied on by convention), and every `TextEdit.text` is passed through `escapeHtml` before interpolation, per AGENTS.md's HTML-injection rule. 13 unit tests, including one that fires a real `onerror`-image-injection string through the full `pageHtml` output (not just `escapeHtml` in isolation) and asserts it's neutralized.
- **`exportPdf.ts`**: thin wrapper calling `Print.printToFileAsync` with the source PDF's _real_ page size in points (via `@cantoo/pdf-lib`'s `getSize()` — the spec explicitly warns against hardcoding A4/Letter). Implements both non-negotiable safety checks from AGENTS.md: never touches `sourceUri` as an output path (always trusts `expo-print`'s own fresh temp file), and validates the exported file is non-empty and re-parses as a real PDF (via `@cantoo/pdf-lib`) before returning success — a silently corrupt export is treated as a thrown error, not a false "it worked." 5 tests using `jest.mock` for the two native-module boundaries (`expo-file-system`, `expo-print`) while using the _real_ `@cantoo/pdf-lib` to generate valid fixture PDF bytes — covers the not-hardcoded-page-size case, the never-mutate-source case, and both silent-corruption guards (missing/empty file, unparseable file).
- **Discovered and resolved mid-session:** while writing these, a parallel Cursor session had independently built and pushed its own `legacyFontDetector.ts` (a more thorough implementation than a first draft written locally in this session, correctly handling Type3/CID font structures found in `expo-print`'s own output — see the entry above). Pulled and kept that version; discarded the local duplicate rather than overwriting better, already-tested work. Worth noting as a real instance of "verify against git state before trusting local assumptions," not just a hypothetical risk.
- Deliberately **not** built yet, and staying off the list until Phase 0's device gate clears: `PdfPageViewer.tsx`, `EditableTextOverlay.tsx`, `MaskOverlay.tsx`, `LegacyFontWarning.tsx`. These are real Phase 1 UI screens whose correctness depends on the still-unverified rendering pipeline (native `TextInput` shaping, WebView print output) — writing them now would mean building UI on top of an assumption nobody has looked at yet, the exact mistake `react-native-pdf-page-image` already demonstrated the cost of.
- Full project state after this entry: `tsc --noEmit`, `eslint .`, `prettier --check`, and `jest` (66/66 tests, 5 suites) all clean.

### Fixed — real bug found only by running on a physical device

- **`expo-file-system`'s top-level `readAsStringAsync`/`getInfoAsync`/etc. throw unconditionally** in the SDK version actually installed (`node_modules/expo-file-system/src/legacyWarnings.ts`) — they are not "deprecated but working," they are hard-broken stubs whose sole job is to `console.warn` a migration message and then throw an `Error` with that same message text. Every unit test written so far mocked this boundary directly (both `exportPdf.test.ts`'s hand-written mock and Jest's auto-mock elsewhere), so this was invisible until code ran for real. Caught immediately on the very first tap of the Phase 0 spike's "Run spike" button on a real device: `getFontBase64()` failed with the deprecation text as its error message instead of returning font bytes.
- **Fixed** by importing from the `expo-file-system/legacy` subpath (confirmed present and fully functional in `node_modules`) instead of the package root, in both `src/lib/fontAsset.ts` and `src/lib/exportPdf.ts`. Updated `exportPdf.test.ts`'s `jest.mock()` target to match. Re-ran the full suite (`tsc`, `eslint`, `jest` — still 66/66) and re-tested on-device: the spike now succeeds end-to-end.
- Recorded as a standing risk in spec Section 12 with a grep-before-adding-new-code reminder, since nothing about this failure mode is visible from reading the import line itself — it looks identical to a normal, working import.

### Verified — Phase 0 passed on a real physical Android device (spec Section 10)

This is the actual point of Phase 0, and the reason it gated everything else. Both previously-open checklist items are now closed, on a real adb-connected device, not an emulator:

- **Devanagari shaping through the print pipeline: PASS.** Ran the spike, pulled the exported PDF directly off the device (`adb exec-out run-as <pkg> cat <cache-path>` — no dependency on which viewer apps happen to be installed on the test device), and verified it two independent ways: `pdftotext` extracted the exact original Unicode Devanagari string (not garbled, confirming real selectable text, not a flattened image), and `pdftoppm` produced a visual render confirming क्ष/ज्ञ/द्य conjuncts, reph (धर्म/सूर्य), and matras above/below baseline (गुरुजी/रोशनी) all render as correctly joined single glyphs, not disconnected pieces.
- **`pdf-page-image` native module runtime rasterization: PASS.** Pushed `fixtures/devanagari-fixture.pdf` into the app's own sandboxed cache directory via `adb push` + `run-as cp`, exercised `getPageCount()` (returned `1`, correct) and `renderPage(uri, 0, 2)` (returned `pxWidth=1224 pxHeight=1584`, exactly 2× the fixture's 612×792pt page) through a temporary, uncommitted test button in `App.tsx` (reverted before committing — never part of the shipped app), then pulled the resulting PNG off-device and visually confirmed it's an undistorted, correct rasterization matching the source PDF's actual content.
- Both results, plus the bug fix above, recorded in `hindi-pdf-editor-spec.md` Section 10's Phase 0 checklist and Section 12's risk list — Phase 0 is marked passed, and Phase 1 is unblocked.

## [Phase 1] — MVP: single-page edit and export

### Changed — `exportPdf.ts` single-source-of-truth for page size

- Removed the second, independent read of the source PDF's page size via `@cantoo/pdf-lib`'s `getSize()`. `exportPdf` now reuses `doc.pages[0].widthPt/heightPt`, already computed once when the page was rasterized (`pdfToImages.ts`) — one source of truth for page dimensions, not two reads that could theoretically disagree by rounding. Updated `exportPdf.test.ts` to match.

### Added — Phase 1 UI

- `src/components/PdfPageViewer.tsx`: displays a page's rasterized background image scaled to the view's width, converts tap coordinates to PDF points via `coordinateMath.ts`, and accepts a `renderOverlays` render-prop so callers can layer live edit components on top without this component knowing what an "edit" is.
- `src/components/EditableTextOverlay.tsx`: an absolutely-positioned, live `TextInput` bound to a `TextEdit`, using `ptToDp` for position/size and `expo-font`-loaded Devanagari fonts so the live view matches the exported PDF (WYSIWYG).
- `App.tsx` rewritten from the Phase 0 spike into the real Phase 1 editor: `expo-document-picker` to open a PDF, `pdfToImages.ts` to rasterize page 1, tap-to-add-text-edit, live editing via the components above, and save/export/share via `exportPdf.ts` + `expo-sharing`.

### Fixed — real bugs found only by running Phase 1 on a physical device

- **Background image never appeared in the exported PDF.** `expo-print`'s WebView does not reliably resolve a local `file://` URL used as a CSS `background-image` (silently renders blank) — the same class of failure the font already had to work around in Phase 0, just not caught until an actual exported PDF was inspected rather than just the HTML string. Fixed by having `exportPdf.ts` read and base64-encode each page's background image and inline it as a `data:` URI, same as the font. `htmlCompositor.ts`'s `pageHtml`/`documentHtml` now take a ready-made data URL per page instead of a raw path.
- **Export hung indefinitely (not just slow — multiple minutes with no completion) when a real Devanagari text edit was present together with the 2x-scale background image.** Reproduced and isolated on-device: background image alone (no text edits) exported in ~18s; ASCII text with the custom font and background exported in ~20s; Devanagari text with the custom font and background never completed. All three factors together were required to reproduce it - no pair alone did. Root-caused to the background image's _encoding_, not its pixel dimensions: switching the native rasterizer's output from PNG to JPEG (quality 92) in `PdfPageImageModule.kt` fixed the hang while keeping the full 2x raster scale — confirmed by re-running the same Devanagari export at full scale after the fix, completing in a few seconds. The bitmap has no meaningful alpha channel (already flattened to opaque white for transparent PDF regions before encoding), so JPEG loses nothing here. `pdfToImages.ts`, `exportPdf.ts`, `htmlCompositor.ts`, and all affected tests updated to reflect JPEG rather than PNG as the background format.

### Verified — Phase 1 passed on a real physical Android device (spec Section 10)

- Opened `fixtures/devanagari-fixture.pdf` via the document picker; page rendered correctly at full 2x scale.
- Tapped the page to add a text edit; typed via Gboard's Hindi transliteration keyboard; the live `EditableTextOverlay` showed "धर्म" with correct reph shaping in real time.
- Tapped Save; export completed in a few seconds (previously hung indefinitely at this same scale before the JPEG fix above).
- Pulled the exported PDF off-device (`adb exec-out run-as <pkg> cat <cache-path>`) and rendered it with `pdftoppm` at both 150dpi and 300dpi: the background page (full quality, no visible JPEG artifacts even on the fixture's smallest annotation text under magnification) and the "धर्म" overlay both render correctly, with the overlay positioned exactly where it was tapped and shaped correctly.
- Full suite clean after all changes: `tsc --noEmit`, `eslint .`, `jest` (67/67 tests, 5 suites).

## [Phase 2] — Multi-page support

### Added

- `fixtures/multipage-fixture.html`/`.pdf`: a new, separate 3-page test fixture, each page carrying distinct identifying text, used only for this phase's page-navigation/persistence/export verification. Kept separate from the canonical `devanagari-fixture.pdf` since AGENTS.md requires that one to stay fixed across every Phase 0/1/3 pass.

### Changed — `App.tsx`

- `openPdf` now rasterizes every page of the document up front (looping `getPageCount()`'s result through `renderPage`), not just page 0, and stores them all in `DocumentState.pages`.
- Added `currentPageIndex` state, a `goToPage` handler, and Prev/Next buttons (shown only when the document has more than one page) with a "Page X of N" label.
- All edit actions (`handleTap`, `handleBlur`, `updateTextEdit`) now target `currentPageIndex` instead of a hardcoded `0`.
- `PdfPageViewer` is now keyed on `page.pageIndex` so it remounts cleanly on page change instead of a single instance silently switching the image it displays underneath any transient gesture state.

### Notes

- `editStore.ts` and `exportPdf.ts`/`htmlCompositor.ts` needed **no changes** for this phase - both already modeled `DocumentState.pages` as a full per-page array and already looped over every page at export time (built ahead of order during Phase 1, since neither needed a device to write or test). The only real gap was `App.tsx` only ever using page 0.
- **Scope clarification surfaced this phase, not a code change**: confirmed with the user that Phase 1/2's "tap to add text" is intentionally an _add new text_ feature, not an _edit existing text_ feature - it cannot change what's already printed on a page, since the Render & Print architecture treats each page as a flattened image. Replacing existing text is Phase 3 (mask + overlay), not built yet. Recorded in spec Section 10/Status to avoid re-litigating this later.

### Verified — Phase 2 passed on a real physical Android device (spec Section 10)

- Opened `fixtures/multipage-fixture.pdf` (3 pages); all 3 rasterized correctly at full 2x scale.
- Added a distinct text edit on each page; navigated 1→2→3→1 and confirmed each page showed exactly its own edit, with no leakage from or loss between pages.
- Exported; pulled the resulting PDF off-device and confirmed with `pdftoppm` that all 3 pages have the correct background and the correct edit text, each in the position it was added.
- Full suite clean: `tsc --noEmit`, `eslint .`, `jest` (67/67 tests, 5 suites) - no test changes were needed since the underlying store/export logic didn't change.

## [Phase 3] — Masking / replace-existing-text

### Added — `coordinateMath.ts` size conversions

- `dpSizeToPt`, `ptSizeToDp`, `ptSizeToImagePx`: convert a drawn selection's _size_ (width/height, no origin) between dp/pt/px, mirroring the existing position converters but kept as separately-named functions rather than reused at call sites, since a size and a position share the same scale factor but AGENTS.md flags position-vs-size unit confusion as this codebase's likeliest bug class. 6 new unit tests, including an exact-inverse round-trip check between `dpSizeToPt`/`ptSizeToDp`.

### Added — native `sampleAverageColor` (`pdf-page-image` module)

- New `AsyncFunction` on the existing in-house `pdf-page-image` Expo Module: decodes a page's already-rasterized background JPEG and averages the pixel colors in a band around (but excluding) a given rectangle, returning a `#rrggbb` hex string. Used to pick a mask fill color that matches the real page background instead of a hardcoded white/gray.
- Fails closed to `#ffffff` in the degenerate case where the rectangle leaves no surrounding band to sample (e.g. it fills the whole page), rather than dividing by zero or crashing. Decode failures throw a new `ColorSampleFailedException`, caught by the JS caller (see below).
- Wrapped by `pdfToImages.ts`'s `sampleAverageColor`, taking the same background-image-px coordinate space as `PageState.imagePxWidth/Height` (converted from a `MaskEdit`'s stored PDF points via `ptToImagePx`/`ptSizeToImagePx`).

### Added — Phase 3 UI

- `src/components/MaskOverlay.tsx`: renders committed `MaskEdit`s as filled rectangles, and — in a dedicated "replace mode" — lets the user drag out a new rectangle via `PanResponder` over existing burned-in text. Reports the drawn rectangle in PDF points on release (filtering out drags shorter than a 12dp `minDragDp` threshold, so accidental taps don't trigger a mask); doesn't itself touch `editStore` or the native color-sampling call, keeping it a pure drawing/reporting component.
- `App.tsx`: added a "Switch to replace text mode" toggle button (chosen over the spec's alternative long-press trigger — see spec Section 10 for why) and `handleMaskDrawn`, which converts the drawn rectangle to background-image px, calls `sampleAverageColor` (falling back to `#ffffff` on any error), commits a `MaskEdit` via `addMaskEdit`, then immediately commits and auto-focuses a fresh, empty `TextEdit` in the same spot for the replacement text.

### Notes

- `htmlCompositor.ts` needed **no changes** for this phase — its `maskLayerHtml`/`pageHtml` (built ahead of schedule during Phase 1) already rendered masks before text at the same coordinate.
- New native function required a real (non-incremental-stale) `:pdf-page-image:compileDebugKotlin` + `:app:assembleDebug` rebuild and device reinstall, not just a JS bundle reload, before it could be exercised on-device.

### Verified — Phase 3 passed on a real physical Android device (spec Section 10)

- Opened the canonical `fixtures/devanagari-fixture.pdf` (same fixture used for every Phase 0/1/3 pass, per AGENTS.md); enabled replace mode; dragged a rectangle over the fixture's first burned-in word ("धर्म").
- Confirmed the mask filled with a color visually indistinguishable from the page's white background (real color sampling, not the `#ffffff` fallback), and that a text input auto-focused in the same spot.
- Typed a replacement via Gboard's Hindi transliteration keyboard; the live preview showed it rendered on top of the mask with correct reph shaping.
- Exported; pulled the resulting PDF off-device and rendered it with `pdftoppm`: the exported page matches the live preview exactly in that region — masked-and-replaced text, not merely text overlaid on top of the original.
- Full suite clean after all changes: `tsc --noEmit`, `eslint .`, `jest` (72/72 tests, 5 suites).

## [Phase 4] — Legacy font detection

### Changed — `legacyFontDetector.ts`

- Widened `detectLegacyFonts`'s parameter type from `Uint8Array` to `Uint8Array | string` (base64), matching `@cantoo/pdf-lib`'s own `PDFDocument.load` flexibility - `App.tsx` reads a picked document as base64 (the same pattern `exportPdf.ts` already used for its own re-parse check) and now passes it straight through with no separate decode step. Added a test covering that exact input shape.

### Added — Phase 4 UI

- `src/components/LegacyFontWarning.tsx`: banner shown above the page viewer when the current page's embedded font matches a known pre-Unicode Devanagari pattern, or when detection itself couldn't verify the encoding at all (two distinct messages for the two cases). Renders no way to dismiss or bypass the block - there's no safe fallback if the detector's match is correct.
- `App.tsx`: runs `detectLegacyFonts` once per document open (after rasterizing pages), storing the result in `DocumentState.legacyFontWarnings`. **Fails closed** per AGENTS.md's font/encoding rule: if the read or parse throws, every page is marked unknown-encoding instead of defaulting to "assume Unicode, proceed." A derived per-page `editingBlocked` flag gates both edit paths - `handleTap` returns early, and `MaskOverlay`'s `active` prop (plus the mode-toggle button itself) is forced off - so a blocked page can't be tapped _or_ dragged into an edit.

### Verified — Phase 4 passed on a real physical Android device (spec Section 10)

- Opened the canonical `devanagari-fixture.pdf`: no warning shown, both edit modes (tap-to-add, replace-text) remain enabled - confirms no false positive on the real Unicode fixture.
- Built a synthetic fixture with `@cantoo/pdf-lib` (plain text, `BaseFont` renamed to `ABCDEF+KrutiDev010`, mirroring `legacyFontDetector.test.ts`'s own positive-path test), pushed it to the device, and opened it: the banner rendered with the exact detected font name, the replace-mode button was visibly disabled, and tapping the page added no text edit.
- Full suite clean after all changes: `tsc --noEmit`, `eslint .`, `jest` (73/73 tests, 5 suites).

### Notes

- This is the last of the five build phases in spec Section 10 that were in scope for this build (Phase 5, direct glyph injection, remains explicitly deferred per AGENTS.md and was not started).

## [Post-Phase 4] — Mask fill blending fix (Phase 3 quality issue found in real use)

### Fixed — mask fill visibly mismatched non-white page backgrounds

- Real-world use (not the canonical all-white `devanagari-fixture.pdf`) surfaced Phase 3's mask as a visibly distinct box against pages with an off-white/cream/textured background, rather than blending in as intended. Two compounding root causes, both fixed:
  1. **`App.tsx`**: added a `MASK_EXPAND_PT` (3pt) safety margin, growing a user-drawn mask rectangle on all sides (clamped to the page) before it's stored or sampled. A box drawn exactly to the visible glyph edges still leaves their anti-aliased/JPEG-ringing pixels just outside it unmasked - a thin sliver of the original text bleeding through, which read as "the box is visible." The paired replacement `TextEdit` stays anchored at the original, un-expanded drag point.
  2. **`PdfPageImageModule.kt`**: `sampleAverageColor` switched from a per-channel _mean_ to a per-channel _median_ (via a 256-bucket histogram - O(1) extra space regardless of sampled band size, not a stored pixel list). A mean is skewed by even a minority of outlier pixels right at the text/background boundary (exactly what margin (1) doesn't fully eliminate); a median isn't, as long as most of the sampled band is genuine background.
- **Verified on-device**: generated a synthetic off-white "aged paper" test PDF on the fly (`@cantoo/pdf-lib`, solid off-white background + burned-in text; not committed to the repo - the canonical `devanagari-fixture.pdf` remains the one reused fixture per AGENTS.md), masked over its text, and confirmed in both the live preview and the pulled exported PDF (`pdftoppm` + a pixel-level scan for color-value jumps along a line through the masked region) that the fill is indistinguishable from the surrounding background - zero detected jumps, not just "visually close."
- Native rebuild required (`:pdf-page-image:compileDebugKotlin` + `:app:assembleDebug`), same as the original Phase 3 native addition.

## [Phase 4.5] — OCR-assisted tap-to-edit (inline editing for scanned documents)

Driven by real use on a scanned bilingual form: Phase 3's drag-to-mask works but feels like patching, not editing. This phase makes a tap on existing scanned text open a pre-filled, editable input in its exact place — on-device OCR supplies the rectangle and starting text the user previously provided by hand. Still Plan A end to end: a tap produces the same `MaskEdit` + `TextEdit` pair as Phase 3, and nothing new ever _draws_ Devanagari (ML Kit only reads pixels).

### Added

- `modules/text-recognition`: second in-house Expo Module (same pattern/rationale as `pdf-page-image`, ADR 0004) wrapping Google ML Kit Text Recognition v2 with the **bundled** Latin + Devanagari models (`com.google.mlkit:text-recognition{,-devanagari}:16.0.1`, versions verified current against ML Kit's release notes) — OCR is fully offline from first launch, free, and never sends the document off-device. `recognizeText(uri, script)` returns per-line text + boxes in the input image's own px space; cached long-lived recognizer clients per script.
- `src/lib/mergeOcrLines.ts` (pure, 12 unit tests): merges the concurrent Devanagari + Latin passes — Hindi-bearing lines always win their region, the dedicated Latin model wins pure-Latin regions, overlap = intersection > 0.5 of the smaller box; output in reading order.
- `src/lib/ocr.ts`: the only file importing the native module (same isolation rule as `pdfToImages.ts`); runs both passes concurrently, merges, converts to PDF points, returns `OcrLine[]`.
- `src/lib/coordinateMath.ts`: `imagePxToPt`/`imagePxSizeToPt` inverse conversions (unit-tested round-trip against the existing forward functions).
- `src/state/editStore.ts`: `OcrLine` type, `PageState.ocrLines`, `setOcrLines` action (+ tests).
- `src/lib/ocrHitTest.ts` (pure, unit-tested): `findOcrLineAt` — smallest containing box wins, 3pt finger tolerance; kept in its own pt-only module (vs `mergeOcrLines`' px-only) per AGENTS.md's one-unit-system-per-file concern.
- `src/components/OcrHighlightLayer.tsx`: purely visual tappable-text markers (`pointerEvents="none"`); the tap itself stays on `PdfPageViewer`'s single existing tap pipeline.
- `App.tsx`: lazy per-page OCR trigger (event-driven on document open / page navigation — not an effect; skipped on legacy-font-blocked pages; failure fails open to manual editing but is surfaced in the hint text), and tap-on-detected-line → consume line → shared `maskAndReplaceRegion` → auto-focused input pre-filled with the OCR text at `0.75 ×` box height.

### Changed

- `TextEdit` gained optional `widthPt`; `EditableTextOverlay.tsx` and `htmlCompositor.ts` both honor it (fixed-width wrapping box vs. the original unwrapped single line), so the live `TextInput` and the exported HTML span break lines at the same point. OCR replacements set it to `1.25 ×` the detected line width.
- `handleMaskDrawn`'s mask+sample+edit body extracted into `maskAndReplaceRegion`, now shared by the manual Phase 3 path and the OCR path (no behavior change for manual masks).

### Fixed (found on-device during verification, not by reading code)

- Live pre-filled text wrapped at a different point than export would — the `widthPt` mechanism above.
- ML Kit's Devanagari line boxes hug the shirorekha band, so the mask cut through tall upper matras (ॉ) leaving a sliver of original ink above the mask. Fixed with asymmetric upward-only padding (`OCR_MASK_PAD_TOP_RATIO`, 0.35 × line height); symmetric padding was tried first and visibly swallowed the top of the next line on the real form.

### Verified end-to-end on a real device

- Real scanned bilingual government leave form (2 pages, Hindi + English, no text layer): highlights on both scripts; tapped the Hindi title "छुट्टी की अर्जी का फॉर्म" → original scanned ink masked seamlessly, pre-filled editable input in its exact place with correct live shaping; appended "2026" via keyboard; exported; pulled the PDF — parse-back check passed (2 pages, 612×792, 446KB) and `pdftoppm` shows the edited title cleanly shaped in place with no leftover slivers.
- Native rebuild required (new module: `:text-recognition:assembleDebug` + `:app:assembleDebug`, then reinstall); `npx expo-modules-autolinking resolve -p android` confirmed the module resolves. All 100 Jest tests, `tsc --noEmit`, `eslint .`, and `prettier --check` pass.

### Added — opt-in "Enhance with AI" cloud OCR (Gemini free tier)

- `src/lib/geminiOcr.ts`: sends one page image to the Gemini API (`gemini-3-flash-preview` — the strongest model with an API free tier as of July 2026, verified against ai.google.dev) prompting for line-level OCR with `box_2d` boxes in the model's native [ymin,xmin,ymax,xmax] 0-1000 format. The response parser is a separate pure function (9 unit tests: per-axis descaling, markdown-fence tolerance, multi-part joins, and fail-closed throws on malformed/non-JSON/API-error payloads — a wrong-but-plausible OCR box silently corrupts what the user sees, an error doesn't). Returns the same px-space `RecognizedLine[]` contract as the native module, so `ocr.ts`'s shared px→pt funnel (`toOcrLines`, extracted this change) keeps every downstream consumer engine-agnostic.
- `src/lib/apiKeyStore.ts`: the user's own Gemini key (free, no credit card) in Android Keystore-backed encrypted storage via `expo-secure-store` (first-party, SDK-pinned `~56.0.4`, native rebuild required and done).
- `App.tsx`: "Enhance with AI (sends this page to Google)" button — the explicit label and the one-time key prompt's privacy note exist because this is the single code path where document content leaves the device; it never runs automatically. On success the page's `ocrLines` are replaced with the cloud result. An "API key not valid" rejection auto-clears the stored key so the next press re-prompts instead of failing forever.
- **Verified on-device (error path)**: fake key entered → real endpoint returned "API key not valid" → surfaced in an alert, key auto-cleared, next press re-prompted. **Success path not verified — requires the user's own API key**; stated per AGENTS.md rather than assumed. All 109 Jest tests, `tsc`, `eslint`, `prettier` pass.

<!--
Template for each future phase, add above this line as phases complete:

## [Phase N] — <short phase name from spec Section 10>

### Added
-

### Changed
-

### Fixed
-
-->

## Web release record

See web-app/CHANGELOG.md for the verified web implementation.

### Concurrent web release merge — 1 October 2026

- Preserved remote native renderer, rotation and release changes. Web route ownership now follows the shared manifest, with redirects for ADR 0010 paths; its historical ADR is superseded and the companion-web spec is aligned. No native rendering behavior was changed during this merge.
