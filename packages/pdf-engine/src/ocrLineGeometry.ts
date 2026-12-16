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

/** A line box as a map key. */
export function bboxKey(box: PxBBox): string {
  return `${box.x0},${box.y0},${box.x1},${box.y1}`;
}

/**
 * Each line's row height (x_size) from Tesseract's hOCR, by the line's box (see {@link bboxKey}).
 *
 * @param hocr hOCR markup.
 * @returns Row heights, in image px.
 */
export function rowHeightsOfHocr(hocr: string): Map<string, number> {
  const heights = new Map<string, number>();
  for (const [, title] of hocr.matchAll(/class=['"]ocr_(?:line|header|caption|textfloat)['"][^>]*?title=['"]([^'"]*)['"]/gu)) {
    const box = /bbox (\d+) (\d+) (\d+) (\d+)/u.exec(title);
    const size = /x_size ([\d.]+)/u.exec(title);
    if (!box || !size) continue;
    const [x0, y0, x1, y1] = box.slice(1).map(Number);
    heights.set(bboxKey({ x0, y0, x1, y1 }), Number(size[1]));
  }
  return heights;
}
