/** A Tesseract bounding box in background-image px. */
export type PxBBox = { x0: number; y0: number; x1: number; y1: number };

function median(values: number[]): number {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}

/**
 * The vertical text band of an OCR line: median word top and median word height, keeping the
 * line's horizontal extent. Tesseract line boxes run about 1.25× the font size and stretch to
 * twice that when a row number or table border joins the line; the median word is unaffected,
 * so replacement text sized from it matches the original. Falls back to the line box when the
 * line has no words.
 *
 * @param line Line box, in background-image px.
 * @param words Word boxes on that line, in background-image px.
 */
export function textBandOfLine(line: PxBBox, words: readonly PxBBox[]): PxBBox {
  if (words.length === 0) return line;
  const y0 = median(words.map((word) => word.y0));
  const height = median(words.map((word) => word.y1 - word.y0));
  return { x0: line.x0, y0, x1: line.x1, y1: y0 + height };
}

/**
 * Font size per row height: on scans of known text, Tesseract's row height is about 1.18 times the
 * font size (12 pt Hindi body text: 14–15 pt rows; 13 pt and 9 pt lines: 15 pt and 10.5 pt rows).
 */
const SIZE_PER_ROW_HEIGHT = 0.85;

/**
 * A line's font size from the OCR engine's row height (x-height plus ascender and descender room).
 *
 * @param rowHeightPt Row height, in pt.
 * @returns Font size, in pt.
 */
export function fontSizeOfRowHeight(rowHeightPt: number): number {
  return rowHeightPt * SIZE_PER_ROW_HEIGHT;
}

/**
 * Font size per row height in a table cell read on its own: Tesseract's rows there run about a
 * tenth shorter than on the full page (cells of 12, 10 and 9 pt text on three scans read 11.3,
 * 9 and 7.5 pt with the page's factor).
 */
const SIZE_PER_CELL_ROW_HEIGHT = SIZE_PER_ROW_HEIGHT * 1.1;

/**
 * A table cell's font size from the OCR engine's row height in the cell's own crop.
 *
 * @param rowHeightPt Row height, in pt.
 * @returns Font size, in pt.
 */
export function fontSizeOfCellRowHeight(rowHeightPt: number): number {
  return rowHeightPt * SIZE_PER_CELL_ROW_HEIGHT;
}

/** A line box as a map key. */
export function bboxKey(box: PxBBox): string {
  return `${box.x0},${box.y0},${box.x1},${box.y1}`;
}

/** What Tesseract's hOCR tells of a line: its row height and baseline, in image px. */
export type HocrLine = { rowHeight: number; baseline?: number };

/**
 * Each line's row height (x_size) and baseline from Tesseract's hOCR, by the line's box (see
 * {@link bboxKey}). The baseline is taken at the line's middle: hOCR gives it as a slope and an
 * offset from the box's bottom left corner.
 *
 * @param hocr hOCR markup.
 * @returns Lines by box, in image px.
 */
export function hocrLines(hocr: string): Map<string, HocrLine> {
  const lines = new Map<string, HocrLine>();
  for (const [, title] of hocr.matchAll(/class=['"]ocr_(?:line|header|caption|textfloat)['"][^>]*?title=['"]([^'"]*)['"]/gu)) {
    const box = /bbox (\d+) (\d+) (\d+) (\d+)/u.exec(title);
    const size = /x_size ([\d.]+)/u.exec(title);
    if (!box || !size) continue;
    const [x0, y0, x1, y1] = box.slice(1).map(Number);
    const slope = /baseline (-?[\d.]+) (-?[\d.]+)/u.exec(title);
    lines.set(bboxKey({ x0, y0, x1, y1 }), {
      rowHeight: Number(size[1]),
      // "baseline <slope> <offset>", from the bottom left corner.
      ...(slope ? { baseline: y1 + Number(slope[2]) + Number(slope[1]) * ((x1 - x0) / 2) } : {}),
    });
  }
  return lines;
}

/** A cell's size this far (share) from its table's median is a misreading of a short cell. */
const CELL_SIZE_SPREAD = 0.1;

/**
 * Font sizes for a scan's table cells: each cell's own size (from its OCR rows) when it is near
 * its table's median, else the median. Text in a table is mostly one size, and a short cell (a
 * single digit) gives OCR few letters to judge its row by.
 *
 * @param sizes Each cell's font size, in pt, or undefined when OCR found no rows.
 * @param tableOf Each cell's table, as an index.
 * @returns Each cell's font size, in pt, or undefined when its table has none.
 */
export function tableCellSizes(sizes: readonly (number | undefined)[], tableOf: readonly number[]): (number | undefined)[] {
  const medians = new Map<number, number>();
  for (const table of new Set(tableOf)) {
    const known = sizes.filter((size, i): size is number => tableOf[i] === table && size !== undefined);
    if (known.length > 0) medians.set(table, median(known));
  }
  return sizes.map((size, i) => {
    const typical = medians.get(tableOf[i]);
    if (typical === undefined) return undefined;
    return size !== undefined && Math.abs(size - typical) <= CELL_SIZE_SPREAD * typical ? size : typical;
  });
}

/** A line's other readings must both be this many times its row-height size to overrule it. */
const UNDERSIZED = 1.2;
/** Lines with at least this many letters (grapheme clusters) set the page's letter width. */
const BODY_LETTERS = 10;

const letterCount = (text: string) => [...new Intl.Segmenter('hi', { granularity: 'grapheme' }).segment(text.replace(/\s+/gu, ''))].length;

/**
 * Scanned lines with font sizes that heading lines keep: Tesseract's row height undercounts a
 * short, large line among smaller ones (a 17 pt "सूचना" over 12 pt text read as 13 pt). Such a line
 * is taller than its size (its text band) and its letters are wider than the page's letters at
 * that size; when both say so, it takes the smaller of the two sizes they give.
 *
 * @param lines A page's lines; boxes in pt, `hPt` the line's text band (see `textBandOfLine`).
 * @returns The lines, with `fontSizePt` raised on undersized OCR lines.
 */
export function withHeadingSizes<T extends { text: string; wPt: number; hPt: number; fontSizePt?: number; source?: string }>(
  lines: readonly T[],
): T[] {
  const sized = lines.filter((line) => line.source === 'ocr' && line.fontSizePt !== undefined && line.text.trim());
  const widths = sized
    .map((line) => ({ letters: letterCount(line.text), line }))
    .filter(({ letters }) => letters >= BODY_LETTERS)
    .map(({ letters, line }) => line.wPt / letters / (line.fontSizePt ?? 1));
  if (widths.length === 0) return [...lines];
  const letterWidth = median(widths);
  return lines.map((line) => {
    const size = line.fontSizePt;
    if (line.source !== 'ocr' || size === undefined || !line.text.trim()) return line;
    const byWidth = line.wPt / letterCount(line.text) / letterWidth;
    if (line.hPt < UNDERSIZED * size || byWidth < UNDERSIZED * size) return line;
    return { ...line, fontSizePt: Math.min(line.hPt, byWidth) };
  });
}
