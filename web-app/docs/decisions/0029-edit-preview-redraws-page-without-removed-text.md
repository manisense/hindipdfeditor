# 0029 — The edit preview redraws the page without the removed text

Date: 15 December 2026

## Decision

When a line of a page with real PDF text is replaced, the editor previews the cleared area by
redrawing that page without the glyphs the export will delete, instead of wiping ink from the
page image.

- `removalPreview.ts` copies the page into a one-page document (`copyPages`), runs the export's own
  `removePageText` on the mask, renders only the mask's area with pdf.js at the page image's scale,
  and returns it as a PNG data URL for the mask.
- It falls back to the old ink-erasing preview (`cleanedRegionPreview`) when nothing removable is
  there (scans, text inside form XObjects, files pdf-lib cannot open), as the export falls back to a
  cleaned raster patch in those cases.
- A mask that grows as a line flows into its paragraph gets a new preview; before, the old image was
  stretched over the larger area.

## Why

The export deletes glyphs from the content stream; the preview wiped every dark pixel in a padded
rectangle. Where lines are tightly set, parts of the neighbouring lines fall inside that rectangle,
so the preview showed them cut in half although the file kept them (once masks were clamped to the
neighbouring lines, see the 15 December changelog). A preview that differs from the export is the
failure this editor must not have. This is the way Sejda's editor appears to work: lines stay whole
because the original glyphs are removed, not painted over.

## Rejected

- Only shrinking the mask: on scans that is all there is, but on text pages any mask tall enough for
  matras still overlaps descenders of the line above in tight leading.
- Re-saving the whole document for each preview: seconds for a 10 MB file; one copied page renders in
  well under a second.

## Checked

On the Power Grid declaration (11 pt text, 12.9 pt leading) the line above an edited line now stays
whole in the editor and in the exported file. Devanagari fixture: rewriting the legend line keeps the
line above (with its dotted-circle ु) whole in the preview and export, and the new Hindi line shapes
reph, क्ष + े, ि and ज्ञा correctly. 641 unit tests, lint, and the edit-quality gate (all checks) pass.
