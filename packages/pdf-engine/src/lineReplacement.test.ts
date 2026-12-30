import { expect, it } from 'vitest';

import { fieldWidthPt, onSlope } from './lineReplacement';
import type { OcrLine } from './model';

const line = (id: string, xPt: number, yPt: number, wPt: number): OcrLine => ({ id, text: id, xPt, yPt, wPt, hPt: 10, source: 'ocr' });

it('lets a short value reach the next text on its row', () => {
  const [name, label, body] = [line('Asha', 100, 50, 40), line('Class:', 300, 51, 40), line('A long line of the page', 40, 90, 500)];
  expect(fieldWidthPt(595, [label, body], name, 100, 40)).toBeCloseTo(197, 5);
});

it('lets the last value of a row reach the column edge, not the page edge', () => {
  const [value, body] = [line('Seven', 400, 50, 40), line('A long line of the page', 40, 90, 500)];
  expect(fieldWidthPt(595, [body], value, 400, 40)).toBeCloseTo(140, 5);
});

it('never gives less than the original with a little slack, nor more than the page', () => {
  const [value, tight] = [line('Asha', 100, 50, 40), line('Verma', 141, 50, 40)];
  expect(fieldWidthPt(595, [tight], value, 100, 40)).toBeCloseTo(50, 5);
  expect(fieldWidthPt(140, [], value, 100, 40)).toBeCloseTo(40, 5);
});

it('follows the slope of a page scanned askew', () => {
  const label = { ...line('Name', 50, 100, 100), slope: -0.03 };
  // The next text on the row sits 9 pt higher, 300 pt to the right.
  expect(fieldWidthPt(595, [line('Class:', 350, 89, 100), line('Body', 40, 200, 500)], label, 50, 100)).toBeCloseTo(297, 5);
  expect(onSlope(label, 50, 90)).toEqual({ yPt: 91.5, slope: -0.03 });
  expect(onSlope(line('Name', 50, 100, 100), 50, 90)).toEqual({ yPt: 90 });
});
