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
import { ownFontFallback, type DevanagariFontFamily, type MatchedFontFamily, type OwnFontFamily } from './fontAsset';
import { loadOutputDocument } from './outputDocument';
import { embeddedFontProgram, pageFontNames, registerOwnFont } from './ownFontFace';
import { pdfjsDocumentParams } from './pdfjsParams';
import { spillPixels } from './previewSpill';
import { removePageText } from './pdfTextRemoval';
import { sharedPdfDocument } from './sharedPdfDocument';

/**
 * A one-page document holding page `pageIndex` of `source` with the glyphs whose centre lies in
 * `rect` removed, as the export removes them. `source` is not changed.
 *
 * @param source Loaded source document.
 * @param pageIndex Zero-based page index in `source`.
 * @param rect Rectangle in PDF user space, in pt.
 * @returns The page's bytes, whether any glyph was removed with none left unreachable (text in
 *   form XObjects is not reached; the export cleans such areas from the page image instead), and
 *   the font resource that drew most of the removed glyphs.
 */
export async function pageWithoutTextIn(
  source: PDFDocument,
  pageIndex: number,
  rect: UserRect,
): Promise<{ bytes: Uint8Array; removed: boolean; mainFont: string | null }> {
  const single = await PDFDocument.create();
  const [page] = await single.copyPages(source, [pageIndex]);
  single.addPage(page);
  const { removedPerRect, removedFontsPerRect, unresolvedRects } = removePageText(single, 0, [rect]);
  const mainFont = [...removedFontsPerRect[0]].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return { bytes: await single.save(), removed: removedPerRect[0] > 0 && !unresolvedRects.has(0), mainFont };
}

let loaded: { bytes: Uint8Array; document: Promise<PDFDocument | null> } | null = null;

/** One pdf-lib copy of the opened file, reused across previews. */
function editableCopy(bytes: Uint8Array): Promise<PDFDocument | null> {
  if (loaded?.bytes !== bytes) loaded = { bytes, document: loadOutputDocument(bytes) };
  return loaded.document;
}

/** How far around the mask the removed glyphs' ink is looked for, in lines (the mask's height). */
const SPILL_REACH_Y = 0.6;
const SPILL_REACH_X = 0.3;

/** Image (PNG data URL) placed at a rectangle in editor space, in pt. */
export type PlacedPreview = { uri: string; xPt: number; yPt: number; wPt: number; hPt: number };

/** Renders the area `rect` (pt, editor space) of `page` at `pxPerPt` into a new canvas. */
async function renderArea(page: pdfjs.PDFPageProxy, rect: EditorRect, pxPerPt: number): Promise<HTMLCanvasElement | null> {
  const viewport = page.getViewport({ scale: pxPerPt, offsetX: -rect.xPt * pxPerPt, offsetY: -rect.yPt * pxPerPt });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(rect.wPt * pxPerPt));
  canvas.height = Math.max(1, Math.round(rect.hPt * pxPerPt));
  const context = canvas.getContext('2d');
  if (!context) return null;
  await page.render({ canvasContext: context, viewport, canvas }).promise;
  return canvas;
}

/**
 * The region `rect` of a page redrawn without the original glyphs in it, as a PNG data URL, with
 * the font resource that drew most of those glyphs; or null when the region has no removable text
 * (scans, text in form XObjects, unreadable files): callers then clean the page image instead.
 * `spill` covers the removed glyphs' ink outside `rect` (a matra hanging below the line), which
 * the export removes too; it is transparent wherever the page did not change.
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
): Promise<{ uri: string; mainFont: string | null; spill: PlacedPreview | null } | null> {
  const source = await editableCopy(sourceBytes);
  if (!source) return null;
  const original = await (await sharedPdfDocument(sourceBytes)).getPage(pageIndex + 1);
  const editorToUser = invertMatrix(original.getViewport({ scale: 1 }).transform as Matrix);
  const { bytes, removed, mainFont } = await pageWithoutTextIn(source, pageIndex, toUserRect(editorToUser, rect));
  if (!removed) return null;

  const doc = await pdfjs.getDocument(pdfjsDocumentParams(bytes)).promise;
  try {
    const page = await doc.getPage(1);
    const patch = await renderArea(page, rect, pxPerPt);
    if (!patch) return null;
    return { uri: patch.toDataURL('image/png'), mainFont, spill: await spillAround(original, page, rect, pxPerPt) };
  } finally {
    await doc.destroy();
  }
}

/** See {@link removedTextPreview}: `original` and `without` are the page before and after removal. */
async function spillAround(
  original: pdfjs.PDFPageProxy,
  without: pdfjs.PDFPageProxy,
  rect: EditorRect,
  pxPerPt: number,
): Promise<PlacedPreview | null> {
  const { width: pageWidthPt, height: pageHeightPt } = original.getViewport({ scale: 1 });
  const reachX = rect.hPt * SPILL_REACH_X;
  const reachY = rect.hPt * SPILL_REACH_Y;
  const xPt = Math.max(0, rect.xPt - reachX);
  const yPt = Math.max(0, rect.yPt - reachY);
  const area = {
    xPt,
    yPt,
    wPt: Math.min(pageWidthPt, rect.xPt + rect.wPt + reachX) - xPt,
    hPt: Math.min(pageHeightPt, rect.yPt + rect.hPt + reachY) - yPt,
  };
  const [before, after] = await Promise.all([renderArea(original, area, pxPerPt), renderArea(without, area, pxPerPt)]);
  const beforeContext = before?.getContext('2d');
  const afterContext = after?.getContext('2d');
  if (!before || !after || !beforeContext || !afterContext) return null;
  const { width, height } = before;
  const pixels = spillPixels(
    beforeContext.getImageData(0, 0, width, height).data,
    afterContext.getImageData(0, 0, width, height).data,
    width,
    height,
    { x: (rect.xPt - xPt) * pxPerPt, y: (rect.yPt - yPt) * pxPerPt, w: rect.wPt * pxPerPt, h: rect.hPt * pxPerPt },
  );
  if (!pixels) return null;
  afterContext.putImageData(new ImageData(pixels, width, height), 0, 0);
  return { uri: after.toDataURL('image/png'), ...area };
}

/**
 * The opened PDF's own font for a page's font resource, registered with the browser, or null when
 * it cannot be used (see ownFontFace.ts).
 *
 * @param sourceBytes Bytes of the opened PDF (never changed).
 * @param pageIndex Zero-based page index.
 * @param resourceName Font resource name on that page, without the slash.
 * @param fallback Bundled family for characters the embedded font lacks.
 */
export async function ownFontFor(
  sourceBytes: Uint8Array,
  pageIndex: number,
  resourceName: string,
  fallback: DevanagariFontFamily | MatchedFontFamily,
): Promise<OwnFontFamily | null> {
  const source = await editableCopy(sourceBytes);
  const program = source ? embeddedFontProgram(source, pageIndex, resourceName) : null;
  return program ? registerOwnFont(program, fallback) : null;
}

/**
 * Registers again the PDF's own fonts that restored edits use (a kept draft stores only their
 * names). Fonts that cannot be found leave those edits in their bundled fallback family.
 *
 * @param sourceBytes Bytes of the opened PDF (never changed).
 * @param used Zero-based page index and font family of each restored edit.
 */
export async function restoreOwnFonts(
  sourceBytes: Uint8Array,
  used: readonly { pageIndex: number; family: string }[],
): Promise<void> {
  const wanted = used.filter((edit) => ownFontFallback(edit.family));
  if (wanted.length === 0) return;
  const source = await editableCopy(sourceBytes);
  if (!source) return;
  const missing = new Set(wanted.map((edit) => edit.family));
  for (const pageIndex of new Set(wanted.map((edit) => edit.pageIndex))) {
    for (const name of pageFontNames(source, pageIndex)) {
      const program = embeddedFontProgram(source, pageIndex, name);
      if (!program) continue;
      for (const family of [...missing]) {
        if ((await registerOwnFont(program, ownFontFallback(family)!)) === family) missing.delete(family);
      }
      if (missing.size === 0) return;
    }
  }
}
