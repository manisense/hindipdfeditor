/**
 * Edit previews that match the export: the export deletes the original glyphs under a replaced
 * line from the page's content stream (see pdfTextRemoval.ts), so the preview shows the page
 * redrawn without those glyphs. Wiping ink from the page image instead also wiped the parts of
 * neighbouring lines that reached into the mask, so tightly set paragraphs looked cut in half
 * while the exported file was fine.
 */
import { PDFDocument } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

import type { Matrix, UserRect } from './contentStreamText';
import { invertMatrix, toUserRect, type EditorRect } from './editorUserSpace';
import { loadOutputDocument } from './outputDocument';
import { pdfjsDocumentParams } from './pdfjsParams';
import { removePageText } from './pdfTextRemoval';
import { sharedPdfDocument } from './sharedPdfDocument';

/**
 * A one-page document holding page `pageIndex` of `source` with the glyphs whose centre lies in
 * `rect` removed, as the export removes them. `source` is not changed.
 *
 * @param source Loaded source document.
 * @param pageIndex Zero-based page index in `source`.
 * @param rect Rectangle in PDF user space, in pt.
 * @returns The page's bytes, and whether any glyph was removed with none left unreachable (text in
 *   form XObjects is not reached; the export cleans such areas from the page image instead).
 */
export async function pageWithoutTextIn(
  source: PDFDocument,
  pageIndex: number,
  rect: UserRect,
): Promise<{ bytes: Uint8Array; removed: boolean }> {
  const single = await PDFDocument.create();
  const [page] = await single.copyPages(source, [pageIndex]);
  single.addPage(page);
  const { removedPerRect, unresolvedRects } = removePageText(single, 0, [rect]);
  return { bytes: await single.save(), removed: removedPerRect[0] > 0 && !unresolvedRects.has(0) };
}

let loaded: { bytes: Uint8Array; document: Promise<PDFDocument | null> } | null = null;

/** One pdf-lib copy of the opened file, reused across previews. */
function editableCopy(bytes: Uint8Array): Promise<PDFDocument | null> {
  if (loaded?.bytes !== bytes) loaded = { bytes, document: loadOutputDocument(bytes) };
  return loaded.document;
}

/**
 * The region `rect` of a page redrawn without the original glyphs in it, as a PNG data URL, or
 * null when the region has no removable text (scans, text in form XObjects, unreadable files):
 * callers then clean the page image instead.
 *
 * @param sourceBytes Bytes of the opened PDF (never changed).
 * @param pageIndex Zero-based page index in the opened PDF.
 * @param rect Region in editor space, in pt.
 * @param pxPerPt Scale of the page background image, in px per pt.
 */
export async function removedTextPreview(
  sourceBytes: Uint8Array,
  pageIndex: number,
  rect: EditorRect,
  pxPerPt: number,
): Promise<string | null> {
  const source = await editableCopy(sourceBytes);
  if (!source) return null;
  const original = await (await sharedPdfDocument(sourceBytes)).getPage(pageIndex + 1);
  const editorToUser = invertMatrix(original.getViewport({ scale: 1 }).transform as Matrix);
  const { bytes, removed } = await pageWithoutTextIn(source, pageIndex, toUserRect(editorToUser, rect));
  if (!removed) return null;

  const doc = await pdfjs.getDocument(pdfjsDocumentParams(bytes)).promise;
  try {
    const page = await doc.getPage(1);
    const viewport = page.getViewport({
      scale: pxPerPt,
      offsetX: -rect.xPt * pxPerPt,
      offsetY: -rect.yPt * pxPerPt,
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(rect.wPt * pxPerPt));
    canvas.height = Math.max(1, Math.round(rect.hPt * pxPerPt));
    const context = canvas.getContext('2d');
    if (!context) return null;
    await page.render({ canvasContext: context, viewport, canvas }).promise;
    return canvas.toDataURL('image/png');
  } finally {
    await doc.destroy();
  }
}
