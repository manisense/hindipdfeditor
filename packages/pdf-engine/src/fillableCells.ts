/**
 * Empty cells of a page's ruled tables, offered in the editor as fields to type into, the way a
 * fillable form offers its boxes: a tap in one opens a text box fitted to the cell.
 */
import type { OcrLine } from './model';
import type { PtBox } from './pdfImageRects';
import type { DetectedTable } from './tableDetect';

/** A cell smaller than this (pt) is too small to write in. */
const MIN_CELL_W_PT = 14;
const MIN_CELL_H_PT = 8;
/** A cell taller than this (pt) is a box for a photo or a signature, not a field. */
const MAX_CELL_H_PT = 80;
/** Text in a cell is at most this share of the cell's height, and no larger than body text. */
const CELL_TEXT_SHARE = 0.6;
const MAX_FILL_SIZE_PT = 12;
const MIN_FILL_SIZE_PT = 6;
/** Room between a cell's left border and its text, in pt. */
const CELL_PADDING_PT = 3;
/**
 * How far below a text box's top its letters' middle sits, as a share of the font size (Noto Sans
 * Devanagari at `line-height: normal`, measured in the editor).
 */
const LETTERS_MIDDLE_SHARE = 0.5;

/**
 * Cells of ruled tables with no text in them (no line's centre inside), of a size to write in.
 *
 * @param tables The page's ruled tables (see `detectTables`), in pt.
 * @param lines The page's detected lines, in pt.
 * @returns The empty cells' boxes, in pt (top-left origin).
 */
export function fillableCells(tables: readonly DetectedTable[], lines: readonly OcrLine[]): PtBox[] {
  const centres = lines.filter((line) => line.text.trim()).map((line) => ({ x: line.xPt + line.wPt / 2, y: line.yPt + line.hPt / 2 }));
  return tables
    .filter((table) => table.ruled !== false)
    .flatMap((table) => table.cells)
    .filter((cell) => cell.wPt >= MIN_CELL_W_PT && cell.hPt >= MIN_CELL_H_PT && cell.hPt <= MAX_CELL_H_PT)
    .filter((cell) => !centres.some(({ x, y }) => x >= cell.xPt && x <= cell.xPt + cell.wPt && y >= cell.yPt && y <= cell.yPt + cell.hPt))
    .map(({ xPt, yPt, wPt, hPt }) => ({ xPt, yPt, wPt, hPt }));
}

/**
 * The cell holding a point, if any.
 *
 * @param cells Cells, in pt.
 * @param xPt Point, in pt.
 * @param yPt Point, in pt.
 */
export function cellAt(cells: readonly PtBox[], xPt: number, yPt: number): PtBox | undefined {
  return cells.find((cell) => xPt >= cell.xPt && xPt <= cell.xPt + cell.wPt && yPt >= cell.yPt && yPt <= cell.yPt + cell.hPt);
}

/**
 * Where text typed into a cell starts and its size: inside the left border, its letters centred
 * on the cell's height, sized to the cell but never above body text.
 *
 * @param cell Cell box, in pt.
 * @returns Text box origin (top-left), font size and wrapping width (padded on both sides), all in pt.
 */
export function cellTextPlacement(cell: PtBox): { xPt: number; yPt: number; fontSizePt: number; widthPt: number } {
  const fontSizePt = Math.max(MIN_FILL_SIZE_PT, Math.min(MAX_FILL_SIZE_PT, Math.round(cell.hPt * CELL_TEXT_SHARE * 2) / 2));
  return {
    xPt: cell.xPt + CELL_PADDING_PT,
    yPt: cell.yPt + Math.max(0, cell.hPt / 2 - LETTERS_MIDDLE_SHARE * fontSizePt),
    fontSizePt,
    widthPt: Math.max(1, cell.wPt - 2 * CELL_PADDING_PT),
  };
}

/**
 * Cells nothing has been typed into yet: no text box starts inside them.
 *
 * @param cells Cells, in pt.
 * @param edits The page's text edits; origins in pt.
 */
export function untypedCells(cells: readonly PtBox[], edits: readonly { xPt: number; yPt: number }[]): PtBox[] {
  return cells.filter((cell) => !edits.some((edit) => cellAt([cell], edit.xPt, edit.yPt)));
}

/**
 * The empty cell a tap opens, if any: the cell under the tap, unless the tap is on the box of the
 * line it also hit. A line's hit area reaches past its box, so a tap in the cell under a heading
 * row must not open the heading.
 *
 * @param cells Empty cells, in pt.
 * @param line The line the tap hit (see `findTapTarget`), box in pt, or null.
 * @param xPt Tap, in pt.
 * @param yPt Tap, in pt.
 */
export function tappedCell(cells: readonly PtBox[], line: PtBox | null, xPt: number, yPt: number): PtBox | undefined {
  if (line && cellAt([line], xPt, yPt)) return undefined;
  return cellAt(cells, xPt, yPt);
}
