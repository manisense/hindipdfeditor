# 0026 — The installed app works offline, from a versioned copy

Date: 4 December 2026

## Decision

The installed web app (ADR 0020) keeps the files it needs to run without a network. A website visitor gets no offline copy.

- **Build:** `scripts/offline-manifest.mjs` runs last in `prepare-publish.mjs`. It lists every file the app may keep with a 12-character SHA-256 of its content (the home pages `/` and `/hi/`, `/share/`, every tool page, all of `/edit/` and `/assets/`, the manifest) and the subset kept on first launch: the pages, everything under `/edit/` except the two Tesseract cores, and the `/assets/` files the pages and their style sheets load. The list and a version (hash of the list) are written into `dist/sw.js`, so every deploy that changes a file also changes the worker. Today: 319 files, about 16 MB, kept on first launch; 355 known.
- **Who gets a copy:** the page posts `keep-offline` to the worker only when it runs as an installed app (`display-mode: standalone`), on every launch and again when a new worker takes over. The worker creates its cache (`hpe-offline`) only then; on the website it never creates it and keeps nothing.
- **Requests:** for listed same-origin GETs without a Range header, the worker always tries the network first and uses the kept copy only when the fetch fails, so an online launch runs the current deploy. A successful answer is also kept, in the installed app only, so files used once (the Tesseract core this device needs, article images) work offline later.
- **Updates:** each kept file carries its revision in an `X-Offline-Revision` header. `keep-offline` downloads only the files that are missing or whose revision changed, then deletes kept files the new build changed or no longer has. A deploy that changes one file downloads one file.
- `/edit/index.html` is not kept: it redirects to a tool page.

## Checked

- Gate case `offlineAppCase`: keeps 319 files, a second launch downloads 0; with the network off, the home page and Edit PDF open, an edit on the Devanagari fixture exports a PDF that opens with every page, and no request to the site fails.
- A simulated deploy (one dictionary file changed, site rebuilt): the new worker took over and downloaded exactly 1 file.
- Not checked on a real phone; Android may evict the cache under storage pressure, which the app asks it not to (`navigator.storage.persist()`).

## Rejected

- Precaching for every visitor: 16 MB on a website visit costs people on mobile data for nothing.
- Cache-first for pages: an installed app could keep running an old build after a deploy (the reason ADR 0020 cached nothing).
- One cache per deploy: every deploy would download the whole 16 MB again.
- Keeping the work in the worker's `activate` step: fetches wait until activation ends, so a 16 MB download there would stall the app.
- Workbox: a build plugin and runtime for about 100 lines of worker code we can read and test.
