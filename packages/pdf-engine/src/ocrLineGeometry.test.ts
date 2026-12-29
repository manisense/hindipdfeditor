import { describe, expect, it } from "vitest";

import { bboxKey, fontSizeOfRowHeight, hocrLines, linePieces, tableCellSizes, textBandOfLine, withHeadingSizes } from "./ocrLineGeometry";

it("ignores a tall row number when finding a line's text band", () => {
  // Bank of Baroda row 1: an 18 pt line box (36 px at 2×) around 7.5 pt words.
  const line = { x0: 100, y0: 300, x1: 1190, y1: 336 };
  const words = [
    { x0: 100, y0: 300, x1: 112, y1: 336 }, // the row number "1."
    { x0: 120, y0: 302, x1: 200, y1: 317 },
    { x0: 205, y0: 301, x1: 260, y1: 316 },
    { x0: 265, y0: 302, x1: 330, y1: 317 },
  ];
  expect(textBandOfLine(line, words)).toEqual({ x0: 100, y0: 302, x1: 1190, y1: 317 });
});

it("keeps the line box when there are no words", () => {
  const line = { x0: 0, y0: 10, x1: 50, y1: 30 };
  expect(textBandOfLine(line, [])).toBe(line);
});

describe('fontSizeOfRowHeight', () => {
  it('matches the sizes of scanned lines of known size', () => {
    // Rows Tesseract reported on the notice and calendar scans, and the sizes they were set in.
    expect(fontSizeOfRowHeight(14.5)).toBeCloseTo(12, 0);
    expect(fontSizeOfRowHeight(15.2)).toBeCloseTo(13, 0);
    expect(fontSizeOfRowHeight(10.5)).toBeCloseTo(9, 0);
  });
});

describe('hocrLines', () => {
  it('reads each line row height and baseline by its box', () => {
    const hocr = `<div class='ocr_carea'><p class='ocr_par'>
      <span class='ocr_line' id='line_1_1' title="bbox 136 120 940 152; baseline 0.01 -7; x_size 29.5; x_descenders 5.5; x_ascenders 7">
        <span class='ocrx_word' title='bbox 136 120 300 152; x_wconf 91'>सूचना</span></span>
      <span class='ocr_header' id='line_1_2' title="bbox 10 200 90 260; x_size 48.2; x_descenders 11; x_ascenders 12">x</span>
    </p></div>`;
    const lines = hocrLines(hocr);
    // Baseline at the middle: 152 - 7 + 0.01 × 402.
    expect(lines.get(bboxKey({ x0: 136, y0: 120, x1: 940, y1: 152 }))).toEqual({ rowHeight: 29.5, baseline: 149.02 });
    expect(lines.get(bboxKey({ x0: 10, y0: 200, x1: 90, y1: 260 }))).toEqual({ rowHeight: 48.2 });
    expect(lines.size).toBe(2);
  });
});

describe('tableCellSizes', () => {
  it("keeps a cell's own size near its table's, and gives the table's to the rest", () => {
    // Two tables: one with a misread single-digit cell and an unread cell, one never read.
    expect(tableCellSizes([12, 12.4, 7.5, undefined, undefined], [0, 0, 0, 0, 1])).toEqual([12, 12.4, 12, 12, undefined]);
  });
});

describe('withHeadingSizes', () => {
  // The scanned notice (12 pt body): Tesseract reads its 17 pt "सूचना" as 12.8 pt, though its text
  // band is 17 pt tall and its letters are wide.
  const ocr = (text: string, wPt: number, hPt: number, fontSizePt: number) => ({ text, wPt, hPt, fontSizePt, source: 'ocr' });
  const body = [
    ocr('विद्यालय प्रबंधन समिति, आदर्श नगर', 154.5, 11.5, 12.3),
    ocr('आदर्श उच्चतर माध्यमिक विद्यालय', 144.5, 11.5, 11.9),
  ];

  it('raises a short heading that is both taller and wider than its size', () => {
    const [heading] = withHeadingSizes([ocr('सूचना', 39, 17, 12.8), ...body]);
    expect(heading.fontSizePt).toBeCloseTo(16, 0);
  });

  it('leaves lines whose readings do not both say so', () => {
    // Tall band from a mark below, but letters of body width; a short line with a low band.
    const lines = [ocr('होगा।', 23, 16, 12.3), ocr('समय पर पहुँचें।', 65.5, 8.5, 13.6), ...body];
    expect(withHeadingSizes(lines).map((line) => line.fontSizePt)).toEqual(lines.map((line) => line.fontSizePt));
  });
});

describe('withHeadingSizes on a page of body text', () => {
  const ocr = (wPt: number, hPt: number, fontSizePt: number) => ({ text: 'The Contractor shall arrange', wPt, hPt, fontSizePt, source: 'ocr' });
  const body = Array.from({ length: 6 }, () => ocr(120, 8, 8));

  it('evens out sizes that waver on lines as tall as the body text', () => {
    expect(withHeadingSizes([...body, ocr(120, 8, 9.8)]).at(-1)?.fontSizePt).toBe(8);
  });

  it("sizes a line from its text band when Tesseract gave it a logo's row", () => {
    expect(withHeadingSizes([...body, ocr(90, 6, 10.3)]).at(-1)?.fontSizePt).toBeCloseTo(6.4, 1);
  });
});

describe('linePieces', () => {
  const word = (x0: number, x1: number) => ({ bbox: { x0, y0: 0, x1, y1: 20 } });
  it('splits a label from a value far to its right, but not words of a sentence', () => {
    expect(linePieces([word(0, 50), word(60, 110), word(170, 220)]).map((piece) => piece.length)).toEqual([2, 1]);
    expect(linePieces([word(0, 50), word(85, 130)])).toHaveLength(1);
    expect(linePieces([])).toEqual([]);
  });
});
