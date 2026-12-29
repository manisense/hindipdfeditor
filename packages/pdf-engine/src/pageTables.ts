/** Ruled tables on a page: from the lines a digital page draws, or found in a scan's image (browser only). */
import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';

import { isBlankCell, writableCells } from './fillableCells';
import { isPureScanImageLayout } from './invisibleOcrLayer';
import { pageContentOperators, type PtBox } from './pdfImageRects';
import { rulingsFromOperators, rulingsInViewport, type Ruling } from './pdfRulings';
import { renderPageCanvas } from './pdfToImages';
import { rulingsFromImage } from './rasterRulings';
import { rotateCanvas, type OcrRotation } from './rotatedScanOcr';
import { sharedPdfDocument } from './sharedPdfDocument';
import type { PagePixels } from './scanGraphics';
import { detectBoxes, detectTables, type DetectedTable } from './tableDetect';

/** Render scale for finding a scan's table lines, in px per pt. */
const SCAN_RULING_PX_PER_PT = 2;

/**
 * Ruled tables found in the page image (for scans, which have no drawn lines to read).
 *
 * @param pageIndex Zero-based page number.
 * @returns Tables in pt (top-left origin).
 */
async function scannedTables(pageIndex: number): Promise<DetectedTable[]> {
  return (await scannedPage(pageIndex))?.tables ?? [];
}

/** What a scan's image shows besides words: its pixels, ruled lines, tables and empty-sided boxes. */
export type ScannedPage = { pixels: PagePixels; rulings: Ruling[]; tables: DetectedTable[]; boxes: DetectedTable[] };

/**
 * Reads a scan's image for its ruled lines and what they form; undefined when it cannot be drawn.
 *
 * @param pageIndex Zero-based page number.
 * @param rotation How the page is turned upright, for sideways scans.
 * @returns Boxes in pt (top-left origin), in the upright page's space when turned.
 */
export async function scannedPage(pageIndex: number, rotation?: OcrRotation): Promise<ScannedPage | undefined> {
  const rendered = await renderPageCanvas(pageIndex, SCAN_RULING_PX_PER_PT);
  const canvas = rotation ? rotateCanvas(rendered, rotation) : rendered;
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const rulings = rulingsFromImage(data, canvas.width, canvas.height, SCAN_RULING_PX_PER_PT);
  return {
    pixels: { data, widthPx: canvas.width, heightPx: canvas.height, pxPerPt: SCAN_RULING_PX_PER_PT },
    rulings,
    tables: detectTables(rulings),
    boxes: detectBoxes(rulings),
  };
}

/**
 * A page's ruled tables: from the lines the page draws, or, on a scan, from its image.
 *
 * @param pdfBytes The PDF.
 * @param pageIndex Zero-based page number.
 * @returns Tables in pt (top-left origin).
 */
export async function pageTables(pdfBytes: Uint8Array, pageIndex: number): Promise<DetectedTable[]> {
  const page = await (await sharedPdfDocument(pdfBytes)).getPage(pageIndex + 1);
  const viewport = page.getViewport({ scale: 1 });
  const operators = await page.getOperatorList();
  if (isPureScanImageLayout(operators.fnArray, operators.argsArray, viewport, OPS)) return scannedTables(pageIndex);
  const drawn = pageContentOperators(operators.fnArray, operators.argsArray, OPS);
  return detectTables(rulingsInViewport(rulingsFromOperators(drawn.fnArray, drawn.argsArray, OPS), viewport));
}

/** Render scale for telling blank cells, in px per pt. */
const BLANK_CELL_PX_PER_PT = 2;

/**
 * The blank cells of a page's ruled tables, to offer as fields (see fillableCells.ts).
 *
 * @param pdfBytes The PDF.
 * @param pageIndex Zero-based page number.
 * @returns The cells, in pt (top-left origin).
 */
export async function blankTableCells(pdfBytes: Uint8Array, pageIndex: number): Promise<PtBox[]> {
  const cells = writableCells(await pageTables(pdfBytes, pageIndex));
  if (cells.length === 0) return [];
  const canvas = await renderPageCanvas(pageIndex, BLANK_CELL_PX_PER_PT);
  const context = canvas.getContext('2d');
  if (!context) return [];
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  return cells.filter((cell) => isBlankCell(data, canvas.width, canvas.height, BLANK_CELL_PX_PER_PT, cell));
}
