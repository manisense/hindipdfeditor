/**
 * Blank cells of a page's ruled tables, offered in the editor as fields to type into, the way a
 * fillable form offers its boxes: a tap in one opens a text box fitted to the cell.
 */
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

/** How far inside a cell's borders it is looked at for ink, in pt, so the borders are left out. */
const INK_INSET_PT = 3;
/** A pixel this dark (0–255 luminance) is ink. */
const INK_LUMINANCE = 160;
/** A cell with ink on more than this share of its inside holds something (text, a stamp, a tick). */
const MAX_BLANK_INK = 0.005;

/**
 * Cells of ruled tables a person can write in: big enough, and not boxes for a photo.
 *
 * @param tables The page's ruled tables (see `pageTables`), in pt.
 * @returns The cells' boxes, in pt (top-left origin).
 */
export function writableCells(tables: readonly DetectedTable[]): PtBox[] {
  return tables
    .filter((table) => table.ruled)
    .flatMap((table) => table.cells)
    .filter((cell) => cell.wPt >= MIN_CELL_W_PT && cell.hPt >= MIN_CELL_H_PT && cell.hPt <= MAX_CELL_H_PT)
    .map(({ xPt, yPt, wPt, hPt }) => ({ xPt, yPt, wPt, hPt }));
}

/**
 * Whether a cell is blank on the page render: next to no ink inside its borders. Judged from the
 * picture, not from detected lines, which miss short marks ("1.") and run one line across a row.
 *
 * @param rgba The page render's pixels, RGBA.
 * @param widthPx The render's width, in px.
 * @param heightPx The render's height, in px.
 * @param pxPerPt The render's scale, in px per pt.
 * @param cell The cell, in pt.
 */
export function isBlankCell(rgba: ArrayLike<number>, widthPx: number, heightPx: number, pxPerPt: number, cell: PtBox): boolean {
  const x0 = Math.max(0, Math.round((cell.xPt + INK_INSET_PT) * pxPerPt));
  const y0 = Math.max(0, Math.round((cell.yPt + INK_INSET_PT) * pxPerPt));
  const x1 = Math.min(widthPx, Math.round((cell.xPt + cell.wPt - INK_INSET_PT) * pxPerPt));
  const y1 = Math.min(heightPx, Math.round((cell.yPt + cell.hPt - INK_INSET_PT) * pxPerPt));
  if (x1 <= x0 || y1 <= y0) return false;
  let ink = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * widthPx + x) * 4;
      if (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2] < INK_LUMINANCE) ink++;
    }
  }
  return ink <= MAX_BLANK_INK * (x1 - x0) * (y1 - y0);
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
 * Cells nothing has been typed or placed into yet: no text box or picture (a signature) starts
 * inside them.
 *
 * @param cells Cells, in pt.
 * @param edits The page's text and image edits; origins in pt.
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
