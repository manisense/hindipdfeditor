import { describe, expect, it } from 'vitest';
import type { OcrLine } from './model';
import { scanGraphics, withScanLooks, type PagePixels } from './scanGraphics';

type Rgb = [number, number, number];
const [BLACK, BLUE, GREY]: Rgb[] = [[20, 20, 20], [40, 70, 190], [110, 110, 110]];

/** A white 300 × 400 pt page at 2 px per pt; `strokes` paints bars 2 pt wide every 4 pt, like letters. */
function pageWith(strokes: { x: number; y: number; w: number; h: number; rgb: Rgb; bar?: number }[]): PagePixels {
  const [widthPx, heightPx] = [600, 800];
  const data = new Uint8ClampedArray(widthPx * heightPx * 4).fill(255);
  for (const { x, y, w, h, rgb, bar = 2 } of strokes) {
    for (let py = y * 2; py < (y + h) * 2; py++) {
      for (let px = x * 2; px < (x + w) * 2; px++) if ((px - x * 2) % 8 < bar) data.set(rgb, (py * widthPx + px) * 4);
    }
  }
  return { data, widthPx, heightPx, pxPerPt: 2 };
}
const line = (text: string, xPt: number, yPt: number, wPt: number, hPt: number, confidence = 95): OcrLine => ({
  id: text,
  text,
  xPt,
  yPt,
  wPt,
  hPt,
  fontSizePt: hPt,
  confidence,
  source: 'ocr',
});

describe('scanGraphics', () => {
  it('finds a stamp as a mark and drops the noise read from it', () => {
    const page = pageWith([
      { x: 20, y: 20, w: 200, h: 8, rgb: BLACK },
      { x: 150, y: 200, w: 60, h: 60, rgb: BLUE, bar: 4 },
    ]);
    const text = line('The Contractor shall arrange', 20, 20, 200, 8);
    const { pictures, lines } = scanGraphics(page, [text, line('लाना', 160, 220, 30, 12, 30)], [], []);
    expect(pictures).toHaveLength(1);
    expect(pictures[0].mark).toBe(true);
    expect(lines).toEqual([text]);
  });

  it('keeps a two-coloured logo whole and out of the text', () => {
    const page = pageWith([
      { x: 192, y: 20, w: 8, h: 20, rgb: GREY, bar: 4 },
      { x: 200, y: 20, w: 32, h: 20, rgb: BLUE, bar: 4 },
      { x: 232, y: 20, w: 40, h: 20, rgb: GREY, bar: 4 },
    ]);
    const { pictures, lines } = scanGraphics(page, [line('/ IndiGrid', 192, 20, 80, 20)], [], []);
    expect(lines).toEqual([]);
    expect(pictures).toHaveLength(1);
    expect(pictures[0].wPt).toBeGreaterThan(65);
  });

  it('keeps a printed label with a number written after it in blue ink', () => {
    const page = pageWith([
      { x: 20, y: 20, w: 120, h: 10, rgb: BLACK },
      { x: 140, y: 16, w: 50, h: 18, rgb: BLUE },
    ]);
    const label = line('संख्या:–प.नि.30–11/2026', 20, 18, 170, 14);
    expect(scanGraphics(page, [label], [], []).lines).toEqual([label]);
  });

  it('keeps a coloured heading as text', () => {
    const page = pageWith([{ x: 20, y: 20, w: 200, h: 10, rgb: BLUE }]);
    const heading = line('3. Other Term & conditions:', 20, 20, 200, 10);
    expect(scanGraphics(page, [heading], [], [])).toEqual({ pictures: [], lines: [heading] });
  });
});

describe('withScanLooks', () => {
  it('marks thick strokes bold and takes the colour of coloured text', () => {
    const page = pageWith([
      { x: 20, y: 20, w: 200, h: 10, rgb: BLACK },
      { x: 20, y: 40, w: 200, h: 10, rgb: BLACK },
      { x: 20, y: 60, w: 100, h: 10, rgb: BLUE, bar: 4 },
    ]);
    const [plain, , bold] = withScanLooks(page, [
      line('A plain line of body text', 20, 20, 200, 10),
      line('Another plain line of text', 20, 40, 200, 10),
      line('Bold heading', 20, 60, 100, 10),
    ]);
    expect(plain.font).toBeUndefined();
    expect(bold.font).toMatchObject({ bold: true, color: '2846be' });
  });

  it('keeps light text light in a shaded cell, and readable outside one', () => {
    const page = pageWith([
      { x: 0, y: 10, w: 300, h: 30, rgb: [60, 90, 128], bar: 8 },
      { x: 20, y: 20, w: 100, h: 10, rgb: [250, 250, 250] },
    ]);
    const heading = line('Light heading', 20, 20, 100, 10);
    expect(withScanLooks(page, [heading], [{ xPt: 0, yPt: 10, wPt: 300, hPt: 30 }])[0].font).toMatchObject({ color: 'fafafa' });
    expect(withScanLooks(page, [heading])[0].font?.color).toBe('3c5a80');
  });
});
