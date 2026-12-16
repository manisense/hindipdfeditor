import { expect, it } from 'vitest';

import type { OcrLine } from './model';
import type { Ruling } from './pdfRulings';
import { withUnderlines } from './textUnderline';

const line = (text: string, xPt: number, baselineYPt: number, wPt: number, hPt = 12): OcrLine => ({
  id: text,
  text,
  xPt,
  yPt: baselineYPt - hPt * 0.8,
  wPt,
  hPt,
  baselineYPt,
  font: { serif: true, bold: true, italic: false },
});
const rule = (from: number, to: number, at: number): Ruling => ({ horizontal: true, at, from, to });

it('marks a line underlined by rules just below its baseline, drawn word by word', () => {
  const [attachment] = withUnderlines([line('Attachment-6', 504, 60, 71)], [rule(504, 545, 61.5), rule(546, 575, 61.5)]);
  expect(attachment.font?.underline).toBe(true);
});

it('does not take a table border running past the text, or a rule far below, as an underline', () => {
  const lines = withUnderlines(
    [line('Registered Office:', 110, 300, 80), line('Name', 48, 400, 26)],
    [rule(105, 390, 302), rule(48, 74, 412)],
  );
  expect(lines.map((l) => l.font?.underline)).toEqual([undefined, undefined]);
});

it('ignores vertical rulings and leaves lines without rules unchanged', () => {
  const plain = line('Body', 48, 100, 40);
  const [same] = withUnderlines([plain], [{ horizontal: false, at: 60, from: 90, to: 110 }]);
  expect(same).toBe(plain);
});
