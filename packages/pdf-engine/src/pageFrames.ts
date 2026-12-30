/**
 * Frames drawn around a whole page. Letterheads and order forms often box the page, with lines
 * between the letterhead, the body and the footer. Taken as a table, the page's text would all sit
 * in one cell, so the page would not flow, edit or break like text.
 */
import type { OcrLine } from './model';
import { tableRows, type DetectedTable, type TableCell } from './tableDetect';

/** A cell this share of the page tall, across the whole table, holds the page's body. */
const BODY_HEIGHT_SHARE = 0.3;
/** A frame is at least this share of the page wide. */
const FRAME_WIDTH_SHARE = 0.6;
/** A frame's first or last row with this many lines is a letterhead or a footer, not a table row. */
const LETTERHEAD_LINES = 2;

/**
 * The page's tables with page frames taken apart: the rows above and below the body stay a table
 * when they still have cells side by side or stacked, and everything else becomes page text. A
 * heading whose stems and underline were taken for a small table is text too.
 *
 * @param tables Ruled tables, in pt.
 * @param lines The page's lines, in pt.
 * @param pageWidthPt Page width, in pt.
 * @param pageHeightPt Page height, in pt.
 */
export function withoutPageFrames(
  tables: readonly DetectedTable[],
  lines: readonly OcrLine[],
  pageWidthPt: number,
  pageHeightPt: number,
): DetectedTable[] {
  return tables.filter((table) => !lines.some((line) => isUnderlinedText(table, line))).flatMap((table) => {
    if (table.wPt < FRAME_WIDTH_SHARE * pageWidthPt) return [table];
    const nCols = table.columns.length - 1;
    const nRows = table.rows.length - 1;
    const isWide = (cell: TableCell) => cell.colSpan === nCols;
    const bodies = table.cells.filter((cell) => isWide(cell) && cell.hPt >= BODY_HEIGHT_SHARE * pageHeightPt);
    if (bodies.length === 0) return [table];
    const isLetterhead = (row: number) => {
      const cell = table.cells.find((c) => c.row === row && c.rowSpan === 1 && isWide(c));
      return cell !== undefined && lines.filter((line) => line.text.trim() && holds(cell, line)).length >= LETTERHEAD_LINES;
    };
    const first = isLetterhead(0) ? 1 : 0;
    const last = nRows > 1 && isLetterhead(nRows - 1) ? nRows - 1 : nRows;
    const starts = [first, ...bodies.map((cell) => cell.row + cell.rowSpan)];
    const ends = [...bodies.map((cell) => cell.row), last];
    return starts.flatMap((start, i) => {
      const part = ends[i] > start ? tableRows(table, start, ends[i]) : undefined;
      return part && part.cells.length >= 2 && lines.some((line) => part.cells.some((cell) => holds(cell, line))) ? [part] : [];
    });
  });
}

/** How far past a line of text its underline lies, in line heights. */
const UNDERLINE_REACH = 0.35;

/** Whether a table is only the letters of a line and the rule under them: a real one is taller than its text. */
function isUnderlinedText(table: DetectedTable, line: OcrLine): boolean {
  // On a page scanned askew the rule climbs or falls along the line.
  const reach = UNDERLINE_REACH * line.hPt + Math.abs(line.slope ?? 0) * (line.wPt / 2);
  return (
    table.hPt <= line.hPt &&
    table.yPt >= line.yPt - reach &&
    table.yPt + table.hPt <= line.yPt + line.hPt + reach &&
    table.xPt < line.xPt + line.wPt &&
    table.xPt + table.wPt > line.xPt
  );
}

function holds(cell: TableCell, line: OcrLine): boolean {
  const x = line.xPt + line.wPt / 2;
  const y = line.yPt + line.hPt / 2;
  return x >= cell.xPt && x <= cell.xPt + cell.wPt && y >= cell.yPt && y <= cell.yPt + cell.hPt;
}
