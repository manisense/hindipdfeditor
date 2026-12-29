# 0017 — Open PDFs that other apps send

**Status:** Accepted. Native change; ships with 1.2.0. Not verified on a device.

## Context

Most PDFs reach people in WhatsApp or Gmail. The app was not listed under "Open with" or "Share" there, so people had to save the file, open the app and find it again.

## Decision

- The manifest accepts `VIEW` for `content://` PDFs (`intentFilters` in `app.config.ts`) and `SEND` for PDFs (the `expo-sharing` config plugin, already a dependency).
- Both arrive as a link. `src/lib/incomingPdf.ts` turns the link into a `content://` URI and copies the file into the cache, because the other app's read permission ends when this app closes. The file name comes from `getDisplayName`, a small addition to `pdf-page-image`.
- `IncomingPdfHandler` opens the copy in the Reader. If a tool is open it asks first, because unsaved edits would be lost.
- Only `content://` is accepted, so another app can't point this one at its own private files with `file://`.
- The version goes to 1.2.0 because `runtimeVersion` follows it: this JavaScript must not reach a 1.1.0 app over the air.

## Rejected

- Keeping the original URI: it stops working after a restart.
- `SEND_MULTIPLE`: several files could go to Merge, but nobody has asked for it.
- A third-party share-intent package: `expo-sharing` already does this.
