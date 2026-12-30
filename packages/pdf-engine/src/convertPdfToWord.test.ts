import { describe, expect, it } from 'vitest';

import { withBullets } from './convertPdfToWord';
import type { OcrLine } from './model';
import { readsPiece } from './scanCells';

const line = (text: string, over: Partial<OcrLine> = {}): OcrLine => ({
  id: text,
  text,
  xPt: 100,
  yPt: 100,
  wPt: 50,
  hPt: 10,
  source: 'ocr',
  confidence: 90,
  ...over,
});

describe('withBullets', () => {
  it('turns the misread signs of a list into bullets', () => {
    const lines = withBullets([line('* Bring a water bottle'), line('© Wear sports shoes'), line('Total')]);
    expect(lines.map((each) => each.text)).toEqual(['• Bring a water bottle', '• Wear sports shoes', 'Total']);
  });
  it('keeps a copyright notice or a footnote standing alone', () => {
    expect(withBullets([line('© Green Valley School'), line('Total')])[0].text).toBe('© Green Valley School');
    expect(withBullets([line('* Conditions apply')])[0].text).toBe('* Conditions apply');
  });
});

describe('readsPiece', () => {
  const ink = { xPt: 98, yPt: 98, wPt: 54, hPt: 14 };
  it('accepts a sure reading of the piece', () => {
    expect(readsPiece(line('25 Nos'), ink)).toBe(true);
  });
  it('refuses an unsure line, one from another cell and one that ran across cells', () => {
    expect(readsPiece(line('2S', { confidence: 40 }), ink)).toBe(false);
    expect(readsPiece(line('25 Nos', { xPt: 300 }), ink)).toBe(false);
    expect(readsPiece(line('12 Chairs 25 Nos', { xPt: 25, wPt: 200 }), ink)).toBe(false);
  });
});
