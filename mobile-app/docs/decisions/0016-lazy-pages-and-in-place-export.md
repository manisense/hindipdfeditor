# 0016 — Render pages when needed and swap only edited pages into the source

**Status:** Accepted. Keeps Plan A (ADR 0001). Not verified on a device.

## Context

The editor drew every page at 3 px per point before showing anything, and the export printed every page over its picture. A 135-page notice therefore took minutes and hundreds of MB to open, and changing one word turned all 135 pages into pictures: blurrier, larger and no longer searchable.

## Decision

- **Pages are rendered when needed.** The editor opens after page 1. `usePagePreparation` renders the page on screen and the next one, one at a time, and then finds their text. A page without a render has an empty `backgroundImageUri`. `pageKey` names a page, not its image. Undo and redo keep renders, as they keep detected text.
- **Only edited and added pages are printed.** `composeEditedPdf` loads a copy of the source and puts each printed page under the old page's own object reference, so bookmarks and links still work.
- **Old content really goes.** Form fields on replaced pages, the accessibility tree (it can repeat the old words) and every object nothing refers to any more are deleted. Covered text on an edited page still exists as pixels under the cover, as before.
- **Fallback.** If the source can't be parsed, every page is printed and merged, as before.

`@cantoo/pdf-lib` only moves finished pages. It draws no text.

## Consequences

- A PDF locked against changes is saved without the lock, as it was before.
- Edited pages are still pictures with real text on top. Only their new text is searchable.
- Any change invalidates a digital signature in the file.

## Rejected

- Copying the unedited pages into a new PDF: it loses bookmarks, form data and document details.
- Removing old pages without deleting their objects: the replaced text could be read back out of the file.
- Drawing edits straight onto source pages: that is Plan B, which stays deferred.
