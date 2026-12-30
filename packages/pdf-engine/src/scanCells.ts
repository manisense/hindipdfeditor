/** Text of a scan's ruled tables, read cell by cell: page OCR runs a row across its cells or passes over them. */
import { tidySerialHeading } from './cellReading';
import { cellPieces } from './cellRows';
import type { OcrLine, PageState } from './model';
import { readAreas } from './ocr';
import { tableCellSizes } from './ocrLineGeometry';
import { withoutPageFrames } from './pageFrames';
import { scannedPage } from './pageTables';
import type { PtBox } from './pdfImageRects';
import type { OcrRotation } from './rotatedScanOcr';
import type { PagePixels } from './scanGraphics';
import type { DetectedTable } from './tableDetect';

/** How far inside its borders a cell is read, in pt, so border pixels are not read as text. */
const CELL_INSET_PT = 3;

/**
 * Rows found by their ink are kept when read this surely (0–100): the ink is known to be a row of
 * text's height, so an unsure reading beats losing the row.
 */
export const MIN_ROW_CONFIDENCE = 40;

/**
 * The page's lines with every line inside a table replaced by its cell's own reading: full-page
 * OCR runs a table row across its cells, while each cell read alone keeps its text in place. A
 * piece of a cell that reads as nothing on its own keeps the page's reading of it.
 */
export async function withCellText(
  pageIndex: number,
  pixels: PagePixels,
  lines: readonly OcrLine[],
  tables: readonly DetectedTable[],
  rotation?: OcrRotation,
): Promise<OcrLine[]> {
  const inside = (line: OcrLine) => {
    const x = line.xPt + line.wPt / 2;
    const y = line.yPt + line.hPt / 2;
    return tables.some((t) => x >= t.xPt && x <= t.xPt + t.wPt && y >= t.yPt && y <= t.yPt + t.hPt);
  };
  // Each row of a cell is read on its own; blank cells are not read at all.
  const pieces = tables.flatMap((table, tableIndex) =>
    table.cells.flatMap((cell) => {
      const area = {
        xPt: cell.xPt + CELL_INSET_PT,
        yPt: cell.yPt + CELL_INSET_PT,
        wPt: Math.max(1, cell.wPt - 2 * CELL_INSET_PT),
        hPt: Math.max(1, cell.hPt - 2 * CELL_INSET_PT),
      };
      return cellPieces(pixels, area).map((ink) => ({ ink, tableIndex }));
    }),
  );
  const readSizes: (number | undefined)[] = [];
  const texts = await readAreas(
    pageIndex,
    pieces.map(({ ink }) => ink),
    rotation,
    readSizes,
    { english: readsEnglish(lines), tight: true, slope: slopeOfPage(lines), minConfidence: MIN_ROW_CONFIDENCE },
  );
  // Font sizes from each piece's own OCR rows, as body text gets them (see tableCellSizes).
  const sizes = tableCellSizes(pieces.map((_, i) => readSizes[i]), pieces.map(({ tableIndex }) => tableIndex));
  const cellLines = pieces.flatMap(({ ink }, i): OcrLine[] => {
    const read = texts[i]?.trim();
    if (!read) return [];
    const { xPt, yPt, wPt, hPt } = ink;
    const fontSizePt = sizes[i];
    return [
      {
        id: crypto.randomUUID(),
        text: tidySerialHeading(read),
        xPt,
        yPt,
        wPt,
        hPt,
        ...(fontSizePt !== undefined ? { fontSizePt } : {}),
        source: 'ocr',
      },
    ];
  });
  const unread = pieces.flatMap(({ ink }, i) => (texts[i]?.trim() ? [] : [ink]));
  return [...lines.filter((line) => !inside(line) || unread.some((ink) => readsPiece(line, ink))), ...cellLines];
}

/** Lowest confidence (0–100) at which the page's reading stands in for a cell that read as nothing. */
const MIN_STAND_IN_CONFIDENCE = 60;
/** Such a line is at most this many times the width of the cell's ink: wider ones ran across cells. */
const STAND_IN_WIDTH = 1.25;

/** Whether a line of the page's OCR is a sure reading of one piece of a cell, and of nothing else. */
export function readsPiece(line: OcrLine, ink: PtBox): boolean {
  const middle = { x: line.xPt + line.wPt / 2, y: line.yPt + line.hPt / 2 };
  return (
    (line.confidence ?? 0) >= MIN_STAND_IN_CONFIDENCE &&
    line.wPt <= STAND_IN_WIDTH * ink.wPt &&
    middle.x > ink.xPt &&
    middle.x < ink.xPt + ink.wPt &&
    middle.y > ink.yPt &&
    middle.y < ink.yPt + ink.hPt
  );
}

/** A page with this many lines read and no Hindi among them is English. */
const ENGLISH_PAGE_LINES = 8;

export const readsEnglish = (lines: readonly OcrLine[]) =>
  lines.length >= ENGLISH_PAGE_LINES && !lines.some((line) => /[\u0904-\u0939]/u.test(line.text));

/** The tilt of the page these lines were read from (rise over run), when it has one. */
export const slopeOfPage = (lines: readonly OcrLine[]) => lines.find((line) => line.slope !== undefined)?.slope;

/**
 * A scanned page's lines with its ruled tables read cell by cell; the lines given when it has no
 * such table, has text of its own or was read turned.
 *
 * @param page The page, upright.
 * @param lines Its lines, in pt.
 */
export async function withTablesRead(page: PageState, lines: readonly OcrLine[]): Promise<readonly OcrLine[]> {
  if (lines.length === 0 || lines.some((line) => line.source !== 'ocr' || line.rotation !== undefined)) return lines;
  const scan = await scannedPage(page.pageIndex);
  const tables = scan ? withoutPageFrames(scan.tables, lines, page.widthPt, page.heightPt) : [];
  if (!scan || tables.length === 0) return lines;
  const slope = slopeOfPage(lines);
  const read = await withCellText(page.pageIndex, scan.pixels, lines, tables);
  return slope === undefined ? read : read.map((line) => ({ ...line, slope }));
}
