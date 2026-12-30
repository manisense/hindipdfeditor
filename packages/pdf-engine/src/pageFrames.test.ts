import { describe, expect, it } from 'vitest';
import type { OcrLine } from './model';
import { withoutPageFrames } from './pageFrames';
import type { Ruling } from './pdfRulings';
import { detectTables } from './tableDetect';

const h = (at: number, from: number, to: number): Ruling => ({ horizontal: true, at, from, to });
const v = (at: number, from: number, to: number): Ruling => ({ horizontal: false, at, from, to });
const line = (text: string, xPt: number, yPt: number): OcrLine => ({ id: text, text, xPt, yPt, wPt: 100, hPt: 8, source: 'ocr' });

/** A 595 × 842 pt page boxed from 40 to 780, with a letterhead row and a footer row. */
const frame = [40, 90, 740, 780].map((y) => h(y, 25, 565)).concat([v(25, 40, 780), v(565, 40, 780)]);
const text = [line('Company', 30, 50), line('Address', 30, 65), line('Body text', 30, 300), line('Office', 30, 750), line('Page 1', 30, 765)];

describe('withoutPageFrames', () => {
  it('turns a page boxed with its letterhead and footer into plain text', () => {
    expect(withoutPageFrames(detectTables(frame), text, 595, 842)).toEqual([]);
  });

  it('keeps the real table above the body', () => {
    const rows = [h(110, 25, 565), h(130, 25, 565), v(300, 90, 130)];
    const kept = withoutPageFrames(detectTables([...frame, ...rows]), [...text, line('Vendor', 30, 95), line('Plant', 310, 95)], 595, 842);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ yPt: 90, hPt: 40 });
    expect(kept[0].cells).toHaveLength(4);
  });

  it('leaves ordinary tables alone', () => {
    const tables = detectTables([...[100, 120, 140].map((y) => h(y, 50, 500)), ...[50, 200, 500].map((x) => v(x, 100, 140))]);
    expect(withoutPageFrames(tables, text, 595, 842)).toEqual(tables);
  });
});

it('does not take the stems and underline of a heading for a table', () => {
  // A 14 pt heading at 490: the rule under it and the bottoms of its letters.
  const grid = [...[497, 505].map((y) => h(y, 50, 150)), ...[50, 100, 150].map((x) => v(x, 497, 505))];
  const table = detectTables([...[100, 130].map((y) => h(y, 50, 150)), ...[50, 100, 150].map((x) => v(x, 100, 130))]);
  const cut = { ...table[0], yPt: 497, hPt: 8, rows: [497, 505] };
  const heading = { ...line('Payment', 50, 492), hPt: 14 };
  expect(withoutPageFrames([cut, ...table], [heading, line('cell', 60, 110)], 595, 842)).toEqual(table);
  expect(detectTables(grid).every((found) => withoutPageFrames([found], [heading], 595, 842).length === 0)).toBe(true);
});
