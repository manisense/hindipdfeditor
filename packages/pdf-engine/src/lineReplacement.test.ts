import { expect, it } from 'vitest';

import { fieldWidthPt } from './lineReplacement';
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
