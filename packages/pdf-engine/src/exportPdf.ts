import {
  concatTransformationMatrix,
  drawObject,
  BlendMode,
  fill,
  PDFDocument,
  PDFName,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setFillingRgbColor,
  type PDFImage,
  type PDFPage,
} from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pdfjsDocumentParams } from './pdfjsParams';

import type { Matrix } from './contentStreamText';
import { invertMatrix, multiplyMatrices, toUserRect, type EditorRect } from './editorUserSpace';
import { loadOutputDocument } from './outputDocument';
import { applyChangedSpans } from './changedSpan';
import { baselineOffsetRatio, loadFontFor, measureTextWidthPt } from './fontAsset';
import { levelled, shiftAt } from './pageTilt';
import { cleanedRegionCanvas, pxLineBand } from './regionCleaner';
import { isHighlight, isWhiteout, patchesBackground, removesTextUnder } from './maskKinds';
import { removePageText } from './pdfTextRemoval';
import { measureTextEditLayouts, rasteriseMeasuredLayouts, rasteriseTextEdits } from './textRaster';
import { isVectorTextEnabled } from './vectorTextFlag';
import { inkColumns, nearestGap } from './wordGaps';
import type { DocumentState, MaskEdit, PageState, TextEdit } from './model';

/** Raster scale (px per pt) for cleaned patches over scans or text the remover could not reach. */
const PATCH_PX_PER_PT = 3;

function hexToRgb(color: string): [number, number, number] {
  const hex = color.replace('#', '');
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex.slice(0, 6);
  const value = Number.parseInt(full, 16);
  if (!Number.isFinite(value)) return [1, 1, 1];
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function dataUrlBytes(dataUrl: string): Uint8Array {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}

async function canvasPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return dataUrlBytes(canvas.toDataURL('image/png'));
}

let imageCounter = 0;

/** Draws an image so it fills `rect` (editor space) on `page`. */
function drawImageInEditorSpace(page: PDFPage, editorToUser: Matrix, image: PDFImage, rect: EditorRect) {
  const name = `HpeImg${(imageCounter += 1)}`;
  page.node.setXObject(PDFName.of(name), image.ref);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(...editorToUser),
    concatTransformationMatrix(rect.wPt, 0, 0, -rect.hPt, rect.xPt, rect.yPt + rect.hPt),
    drawObject(name),
    popGraphicsState(),
  );
}

function fillInEditorSpace(page: PDFPage, editorToUser: Matrix, rect: EditorRect, color: string) {
  const [r, g, b] = hexToRgb(color);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(...editorToUser),
    setFillingRgbColor(r, g, b),
    rectangle(rect.xPt, rect.yPt, rect.wPt, rect.hPt),
    fill(),
    popGraphicsState(),
  );
}

/** Embeds a PNG or JPEG data URL; JPEG stays JPEG, so photos keep their size. */
async function embedDataUrlImage(out: PDFDocument, uri: string): Promise<PDFImage> {
  const bytes = dataUrlBytes(uri);
  return uri.startsWith('data:image/jpeg') ? out.embedJpg(bytes) : out.embedPng(bytes);
}

/** Paints a highlight over `rect` with a multiply blend, so the marked content stays readable. */
function highlightInEditorSpace(page: PDFPage, editorToUser: Matrix, rect: EditorRect, color: string) {
  const [r, g, b] = hexToRgb(color);
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...editorToUser));
  page.drawRectangle({
    x: rect.xPt,
    y: rect.yPt,
    width: rect.wPt,
    height: rect.hPt,
    color: rgb(r, g, b),
    blendMode: BlendMode.Multiply,
  });
  page.pushOperators(popGraphicsState());
}

/** Renders one page at `PATCH_PX_PER_PT` and returns cleaned PNG patches for `rects`. */
async function cleanedPatches(
  pdfBytes: Uint8Array,
  pageIndex: number,
  rects: PatchRect[],
): Promise<Patch[]> {
  const doc = await pdfjs.getDocument(pdfjsDocumentParams(pdfBytes.slice())).promise;
  try {
    const page = await doc.getPage(pageIndex + 1);
    const viewport = page.getViewport({ scale: PATCH_PX_PER_PT });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D context unavailable');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport, canvas }).promise;
    return await cleanedCuts(canvas, rects, PATCH_PX_PER_PT);
  } finally {
    await doc.destroy();
  }
}

/** A cleaned region as PNG, and the area its pixels cover, in pt: the region asked for, rounded to whole pixels. */
type Patch = { png: Uint8Array; rect: EditorRect };

/** Region to clean, in pt, with the edited lines' place on a scan when known. */
type PatchRect = EditorRect & Pick<MaskEdit, 'lineBand'>;

/** Top-left corner of a rect's patch on the page picture, in px, as `cleanedRegionCanvas` rounds it. */
const patchOrigin = (rect: PatchRect, pxPerPt: number): [number, number] => [
  Math.max(0, Math.round(rect.xPt * pxPerPt)),
  Math.max(0, Math.round(rect.yPt * pxPerPt)),
];

/**
 * The cleaned regions as PNGs, cut from a copy of the page picture with every one of them cleaned:
 * regions that overlap then agree, and are opaque (PDF viewers can draw dark edges around
 * transparent pixels).
 */
async function cleanedCuts(source: HTMLCanvasElement, rects: PatchRect[], pxPerPt: number): Promise<Patch[]> {
  const page = document.createElement('canvas');
  page.width = source.width;
  page.height = source.height;
  const context = page.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable');
  context.drawImage(source, 0, 0);
  const patches = rects.map((rect) => cleanRegion(source, rect, pxPerPt));
  patches.forEach((patch, i) => context.drawImage(patch, ...patchOrigin(rects[i], pxPerPt)));
  return Promise.all(
    patches.map(async (patch, i) => {
      const cut = document.createElement('canvas');
      cut.width = patch.width;
      cut.height = patch.height;
      const cutContext = cut.getContext('2d');
      if (!cutContext) throw new Error('Canvas 2D context unavailable');
      const [x, y] = patchOrigin(rects[i], pxPerPt);
      cutContext.drawImage(page, x, y, cut.width, cut.height, 0, 0, cut.width, cut.height);
      return {
        png: await canvasPng(cut),
        rect: { xPt: x / pxPerPt, yPt: y / pxPerPt, wPt: cut.width / pxPerPt, hPt: cut.height / pxPerPt },
      };
    }),
  );
}

function cleanRegion(source: HTMLCanvasElement, rect: PatchRect, pxPerPt: number): HTMLCanvasElement {
  return cleanedRegionCanvas(
    source,
    { widthPx: source.width, heightPx: source.height },
    { x: rect.xPt * pxPerPt, y: rect.yPt * pxPerPt, w: rect.wPt * pxPerPt, h: rect.hPt * pxPerPt },
    rect.lineBand && pxLineBand(rect.lineBand, pxPerPt),
  );
}

/** Editor rects (pt, top-left) of text that pdf.js still finds inside each rect after removal. */
async function rectsWithRemainingText(
  pdfBytes: Uint8Array,
  pageIndex: number,
  rects: EditorRect[],
): Promise<Set<number>> {
  const doc = await pdfjs.getDocument(pdfjsDocumentParams(pdfBytes.slice())).promise;
  try {
    const page = await doc.getPage(pageIndex + 1);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const remaining = new Set<number>();
    for (const item of content.items) {
      if (!('str' in item) || item.str.trim().length === 0) continue;
      const [x, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
      const cx = x + item.width / 2;
      const cy = baseline - item.height * 0.35;
      rects.forEach((r, i) => {
        if (cx >= r.xPt && cx <= r.xPt + r.wPt && cy >= r.yPt && cy <= r.yPt + r.hPt) remaining.add(i);
      });
    }
    return remaining;
  } finally {
    await doc.destroy();
  }
}

/** Renders a page that was never shown (pages are rendered lazily) as a JPEG data URL. */
async function renderMissingBackground(source: pdfjs.PDFDocumentProxy, page: PageState): Promise<string> {
  const pdfPage = await source.getPage(page.pageIndex + 1);
  const viewport = pdfPage.getViewport({ scale: page.imagePxWidth / page.widthPt });
  const canvas = document.createElement('canvas');
  canvas.width = page.imagePxWidth;
  canvas.height = page.imagePxHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable');
  await pdfPage.render({ canvasContext: context, viewport, canvas }).promise;
  pdfPage.cleanup();
  return canvas.toDataURL('image/jpeg', 0.92);
}

/** Builds a new document from the page backgrounds when the source cannot be modified. */
async function rasterOutputDocument(doc: DocumentState, sourcePdfBytes: Uint8Array): Promise<PDFDocument> {
  const out = await PDFDocument.create();
  let source: pdfjs.PDFDocumentProxy | undefined;
  try {
    for (const page of doc.pages) {
      const pdfPage = out.addPage([page.widthPt, page.heightPt]);
      source ??= page.backgroundImageUri
        ? undefined
        : await pdfjs.getDocument(pdfjsDocumentParams(sourcePdfBytes.slice())).promise;
      const uri = page.backgroundImageUri || (await renderMissingBackground(source!, page));
      const image = await out.embedJpg(dataUrlBytes(uri));
      pdfPage.drawImage(image, { x: 0, y: 0, width: page.widthPt, height: page.heightPt });
    }
  } finally {
    await source?.destroy();
  }
  return out;
}

async function backgroundCanvas(page: PageState): Promise<HTMLCanvasElement> {
  const image = new Image();
  image.src = page.backgroundImageUri;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = page.imagePxWidth;
  canvas.height = page.imagePxHeight;
  canvas.getContext('2d')?.drawImage(image, 0, 0);
  return canvas;
}

/** The rows a mask covers, in pt; on a page scanned askew, at the middle of its line, without the room for its climb. */
function levelRows(mask: MaskEdit): { yPt: number; hPt: number } {
  const tilt = mask.lineBand?.tilt;
  if (!tilt) return { yPt: mask.yPt, hPt: mask.hPt };
  const { topPt, bottomPt, lineHeightPt } = mask.lineBand!;
  return { yPt: topPt - STRIP_PAD_LINES * lineHeightPt, hPt: bottomPt - topPt + 2 * STRIP_PAD_LINES * lineHeightPt };
}

/** Room above and below a sloping line in its strip, in line heights. */
const STRIP_PAD_LINES = 0.2;

/** The page picture in a mask's rows from column `x0` on, levelled when the page was scanned askew. */
function maskStrip(context: CanvasRenderingContext2D, mask: MaskEdit, x0: number, width: number, pxPerPt: number) {
  const { yPt, hPt } = levelRows(mask);
  const y0 = Math.max(0, Math.round(yPt * pxPerPt));
  const heightPx = Math.min(context.canvas.height - y0, Math.round(hPt * pxPerPt));
  if (heightPx < 2) return null;
  const band = mask.lineBand && pxLineBand(mask.lineBand, pxPerPt);
  if (!band?.tilt) return { data: context.getImageData(x0, y0, width, heightPx).data, heightPx };
  const tilt = { slope: band.tilt.slope, xPx: band.tilt.xPx - x0 };
  const climb = Math.max(Math.abs(shiftAt(tilt, 0)), Math.abs(shiftAt(tilt, width)));
  const top = Math.max(0, y0 - climb);
  const tall = Math.min(context.canvas.height, y0 + heightPx + climb) - top;
  const level = levelled(context.getImageData(x0, top, width, tall).data, width, tall, tilt);
  return { data: level.subarray((y0 - top) * width * 4, (y0 - top + heightPx) * width * 4), heightPx };
}

/** Finds blank word gaps on a page's background near a point, within a mask's text band. */
function gapFinder(page: PageState, canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d');
  const pxPerPt = page.imagePxWidth / page.widthPt;
  return (mask: MaskEdit, xPt: number): { startPt: number; endPt: number } | null => {
    if (!context) return null;
    const radiusPx = levelRows(mask).hPt * pxPerPt;
    const x0 = Math.max(0, Math.round(xPt * pxPerPt - radiusPx));
    const width = Math.min(canvas.width - x0, Math.round(2 * radiusPx));
    const strip = width < 2 ? null : maskStrip(context, mask, x0, width, pxPerPt);
    if (!strip) return null;
    const columns = inkColumns(strip.data, width, strip.heightPx);
    const gap = nearestGap(columns, xPt * pxPerPt - x0, radiusPx, Math.max(2, 0.1 * strip.heightPx));
    return gap ? { startPt: (x0 + gap.start) / pxPerPt, endPt: (x0 + gap.end) / pxPerPt } : null;
  };
}

/** Blank space kept before the next word when new text runs past its line, as a fraction of the band height. */
const NEXT_INK_CLEARANCE = 0.25;

/**
 * Finds where the page stops being blank to the right of a point in a mask's band: the next ink,
 * or the right edge of the page's text column, whichever comes first.
 */
function freeSpaceFinder(page: PageState, canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d');
  const pxPerPt = page.imagePxWidth / page.widthPt;
  const lineEnds = page.ocrLines.map((line) => line.xPt + line.wPt);
  const columnRightPt = lineEnds.length > 0 ? Math.max(...lineEnds) : page.widthPt * 0.95;
  return (mask: MaskEdit, fromPt: number): number => {
    if (!context || fromPt >= columnRightPt) return fromPt;
    const x0 = Math.max(0, Math.round(fromPt * pxPerPt));
    const width = Math.min(canvas.width, Math.round(columnRightPt * pxPerPt)) - x0;
    const strip = width < 1 ? null : maskStrip(context, mask, x0, width, pxPerPt);
    if (!strip) return fromPt;
    const firstInk = inkColumns(strip.data, width, strip.heightPx).indexOf(1);
    if (firstInk < 0) return columnRightPt;
    return Math.max(fromPt, (x0 + firstInk) / pxPerPt - NEXT_INK_CLEARANCE * levelRows(mask).hPt);
  };
}

async function backgroundPatches(page: PageState, rects: PatchRect[]): Promise<Patch[]> {
  const canvas = await backgroundCanvas(page);
  const pxPerPt = page.imagePxWidth / page.widthPt;
  return cleanedCuts(canvas, rects, pxPerPt);
}

export type ExportPdfOptions = {
  /**
   * Enables the web-only Plan B trial (HarfBuzz WASM shaping + CID/Identity-H subset embedding
   * with ToUnicode and /ActualText). Defaults to `isVectorTextEnabled()` (off by default); any
   * edit Plan B cannot embed cleanly falls back to the Plan A raster image path.
   */
  vectorText?: boolean;
};

/**
 * Exports the edited document as a new PDF built from the original file. Unedited pages are
 * copied unchanged, so their text stays selectable and searchable and their links, forms and
 * bookmarks survive. On edited pages: replaced text is deleted from the page content (or, on
 * scans and wherever deletion cannot reach, cleaned from a raster patch that keeps ruled lines);
 * whiteouts delete the text under them and are filled vector rectangles; highlights are
 * multiply-blended rectangles over everything; inserted images and signatures are embedded as
 * they are (JPEG or PNG with transparency); new text is rendered by Plan A (browser-shaped
 * transparent PNG) by default, or Plan B (HarfBuzz WASM + CID/Identity-H subset + ToUnicode +
 * /ActualText) when the trial switch is enabled, keeping Plan A as fallback. Never overwrites the
 * source file.
 *
 * @param source Full in-memory document state; positions are in PDF points.
 * @param sourcePdfBytes Bytes of the opened PDF (read, never modified).
 * @param options Optional export flags (Plan B trial switch).
 * @returns A `Blob` of the exported PDF.
 */
export async function exportPdf(
  source: DocumentState,
  sourcePdfBytes: Uint8Array,
  options?: ExportPdfOptions,
): Promise<Blob> {
  if (source.pages.length === 0) throw new Error('exportPdf: document has no pages');

  // Redraw only the words that changed; an unchanged replacement leaves its line untouched.
  const allTextEdits = source.pages.flatMap((page) =>
    page.edits.filter((e): e is TextEdit => e.type === 'text'),
  );
  await Promise.all(
    allTextEdits.map((e) =>
      loadFontFor(`${e.text}${e.original?.text ?? ''}`, e.fontFamily, e.fontWeight ?? 'normal', e.fontStyle),
    ),
  );
  const baselineRatios = new Map<string, number | undefined>();
  for (const edit of allTextEdits.filter((e) => e.original)) {
    baselineRatios.set(
      edit.id,
      await baselineOffsetRatio(edit.fontFamily, edit.fontWeight ?? 'normal', edit.fontStyle, edit.text),
    );
  }
  const narrowedPages: PageState[] = [];
  for (const page of source.pages) {
    const narrows = page.edits.some((e) => e.type === 'text' && e.original);
    const canvas = narrows ? await backgroundCanvas(page) : undefined;
    narrowedPages.push({
      ...page,
      edits: applyChangedSpans(
        page.edits,
        (edit, text) =>
          measureTextWidthPt(text, edit.fontFamily, edit.fontWeight ?? 'normal', edit.fontSizePt) * (edit.scaleX ?? 1),
        canvas && gapFinder(page, canvas),
        (edit) => baselineRatios.get(edit.id),
        canvas && freeSpaceFinder(page, canvas),
      ),
    });
  }
  const doc: DocumentState = { ...source, pages: narrowedPages };

  const loaded = await loadOutputDocument(sourcePdfBytes);
  const out = loaded ?? (await rasterOutputDocument(doc, sourcePdfBytes));
  const editedPages = doc.pages.filter((page) => page.edits.length > 0);

  const transforms = new Map<number, Matrix>();
  if (loaded) {
    const source = await pdfjs.getDocument(pdfjsDocumentParams(sourcePdfBytes.slice())).promise;
    try {
      for (const page of editedPages) {
        const viewport = (await source.getPage(page.pageIndex + 1)).getViewport({ scale: 1 });
        transforms.set(page.pageIndex, invertMatrix(viewport.transform as Matrix));
      }
    } finally {
      await source.destroy();
    }
  }
  const editorToUser = (page: PageState): Matrix =>
    transforms.get(page.pageIndex) ?? [1, 0, 0, -1, 0, page.heightPt];

  // Text is deleted under replacements and whiteouts; only replacements get a cleaned patch where
  // deletion could not reach, since a whiteout is painted over anyway.
  const removalMasks = new Map<number, MaskEdit[]>();
  const removedFontsByMaskId = new Map<string, { pageIndex: number; fonts: Map<string, number> }>();
  const needsPatch = new Map<number, Set<number>>();
  for (const page of editedPages) {
    const masks = page.edits.filter((e): e is MaskEdit => e.type === 'mask' && removesTextUnder(e));
    removalMasks.set(page.pageIndex, masks);
    const patchable = masks.map((_, i) => i).filter((i) => patchesBackground(masks[i]));
    if (!loaded) {
      needsPatch.set(page.pageIndex, new Set(patchable));
      continue;
    }
    const userRects = masks.map((rect) => toUserRect(editorToUser(page), rect));
    const { removedPerRect, removedFontsPerRect, unresolvedRects } = removePageText(out, page.pageIndex, userRects);
    for (let i = 0; i < masks.length; i++) {
      if (removedFontsPerRect[i].size > 0) {
        removedFontsByMaskId.set(masks[i].id, { pageIndex: page.pageIndex, fonts: removedFontsPerRect[i] });
      }
    }
    needsPatch.set(
      page.pageIndex,
      new Set(patchable.filter((i) => removedPerRect[i] === 0 || unresolvedRects.has(i))),
    );
  }

  let afterRemoval: Uint8Array | null = null;
  if (loaded && editedPages.length > 0) {
    afterRemoval = await out.save();
    for (const page of editedPages) {
      const masks = removalMasks.get(page.pageIndex) ?? [];
      const patchable = masks.map((_, i) => i).filter((i) => patchesBackground(masks[i]));
      if (patchable.length === 0) continue;
      const remaining = await rectsWithRemainingText(
        afterRemoval,
        page.pageIndex,
        patchable.map((i) => masks[i]),
      );
      for (const k of remaining) needsPatch.get(page.pageIndex)?.add(patchable[k]);
    }
  }

  const textEdits = editedPages.flatMap((page) =>
    page.edits.filter((e): e is TextEdit => e.type === 'text'),
  );
  const useVectorText = options?.vectorText ?? isVectorTextEnabled();
  let vectorPlan: Awaited<ReturnType<typeof import('./pdfVectorText').prepareVectorTextPlan>> | null = null;
  let renderedText: Map<string, import('./textRaster').RasterisedText>;

  if (useVectorText && textEdits.length > 0) {
    const layouts = await measureTextEditLayouts(textEdits);
    try {
      const [{ prepareVectorTextPlan }, { extractEmbeddedFontCandidate }] = await Promise.all([
        import('./pdfVectorText'),
        import('./ownFont'),
      ]);
      const candidatesForEdit = (edit: TextEdit) => {
        if (!loaded || !edit.maskId) return undefined;
        const removed = removedFontsByMaskId.get(edit.maskId);
        if (!removed || removed.fonts.size === 0) return undefined;
        const pdfPage = out.getPage(removed.pageIndex);
        const orderedNames = [...removed.fonts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([name]) => name);
        const candidates = [];
        const seenRefs = new Set<string>();
        for (const name of orderedNames) {
          const candidate = extractEmbeddedFontCandidate(out, pdfPage, name);
          if (!candidate) continue;
          const refKey = candidate.fontFileRef.toString();
          if (seenRefs.has(refKey)) continue;
          seenRefs.add(refKey);
          candidates.push(candidate);
        }
        return candidates.length > 0 ? candidates : undefined;
      };
      vectorPlan = await prepareVectorTextPlan(
        out,
        [...layouts.values()].map((layout) => ({
          id: layout.edit.id,
          fontFamily: layout.edit.fontFamily,
          fontWeight: layout.edit.fontWeight,
          fontStyle: layout.edit.fontStyle,
          fontSizePt: layout.edit.fontSizePt,
          color: layout.color,
          scaleX: layout.edit.scaleX,
          strokeEm: layout.edit.strokeEm,
          ownFontCandidates: candidatesForEdit(layout.edit),
          lines: layout.editorLines,
        })),
      );
    } catch (error) {
      console.warn('Plan B vector text export unavailable; falling back to Plan A image path', error);
      vectorPlan = null;
    }
    const fallbackLayouts = [...layouts.values()].filter((l) => !vectorPlan?.handledIds.has(l.edit.id));
    renderedText = rasteriseMeasuredLayouts(fallbackLayouts);
  } else {
    renderedText = await rasteriseTextEdits(textEdits);
  }

  for (const page of editedPages) {
    const pdfPage = out.getPage(page.pageIndex);
    const toUser = editorToUser(page);
    const rects = removalMasks.get(page.pageIndex) ?? [];
    const patchIndexes = [...(needsPatch.get(page.pageIndex) ?? [])];
    if (patchIndexes.length > 0) {
      const patchRects = patchIndexes.map((i) => rects[i]);
      const patches = afterRemoval
        ? await cleanedPatches(afterRemoval, page.pageIndex, patchRects)
        : await backgroundPatches(page, patchRects);
      for (const { png, rect } of patches) drawImageInEditorSpace(pdfPage, toUser, await out.embedPng(png), rect);
    }
    for (const mask of page.edits) {
      if (mask.type === 'mask' && isWhiteout(mask)) fillInEditorSpace(pdfPage, toUser, mask, mask.color);
    }
    // New text and inserted images are drawn in the order they were added.
    for (const edit of page.edits) {
      if (edit.type === 'image') {
        drawImageInEditorSpace(pdfPage, toUser, await embedDataUrlImage(out, edit.uri), edit);
        continue;
      }
      if (edit.type === 'text' && vectorPlan?.handledIds.has(edit.id)) {
        // Text on a slope is sheared about the left edge of its box, as the editor shows it.
        const slope = edit.slope ?? 0;
        vectorPlan.drawEditOnPage(pdfPage, multiplyMatrices(toUser, [1, slope, 0, 1, 0, -slope * edit.xPt]), edit.id);
        continue;
      }
      const text = edit.type === 'text' ? renderedText.get(edit.id) : undefined;
      if (text) drawImageInEditorSpace(pdfPage, toUser, await out.embedPng(text.png), text);
    }
    for (const mask of page.edits) {
      if (mask.type === 'mask' && isHighlight(mask)) highlightInEditorSpace(pdfPage, toUser, mask, mask.color);
    }
  }

  const bytes = await out.save();
  await assertNonEmptyAndReopenable(bytes, doc.pageCount);
  return new Blob([bytes.slice().buffer], { type: 'application/pdf' });
}

async function assertNonEmptyAndReopenable(bytes: Uint8Array, expectedPages: number): Promise<void> {
  if (bytes.length === 0) {
    throw new Error('exportPdf: output is empty');
  }
  let reopened: PDFDocument;
  try {
    reopened = await PDFDocument.load(bytes);
  } catch (cause) {
    throw new Error('exportPdf: output could not be re-parsed as a PDF', { cause });
  }
  if (reopened.getPageCount() !== expectedPages) {
    throw new Error(`exportPdf: expected ${expectedPages} pages, got ${reopened.getPageCount()}`);
  }
}

/** Triggers a browser download of the exported PDF blob. */
export function downloadPdfBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
