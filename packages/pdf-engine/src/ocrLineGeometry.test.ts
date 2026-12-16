import { describe, expect, it } from "vitest";

import { bboxKey, fontSizeOfRowHeight, hocrLines, textBandOfLine } from "./ocrLineGeometry";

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
