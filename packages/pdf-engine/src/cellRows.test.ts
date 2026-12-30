import { describe, expect, it } from 'vitest';
import { cellFills, cellPieces, missedRows } from './cellRows';
import type { PagePixels } from './scanGraphics';

type Paint = { x: number; y: number; w: number; h: number; rgb: [number, number, number] };
const BLACK: Paint['rgb'] = [20, 20, 20];
const BLUE: Paint['rgb'] = [40, 70, 190];

/** A white page at 2 px per pt with rectangles painted on it, all in pt. */
function pageOf(widthPt: number, heightPt: number, paints: Paint[]): PagePixels {
  const [widthPx, heightPx] = [widthPt * 2, heightPt * 2];
  const data = new Uint8ClampedArray(widthPx * heightPx * 4).fill(255);
  for (const { x, y, w, h, rgb } of paints) {
    for (let py = y * 2; py < (y + h) * 2; py++) for (let px = x * 2; px < (x + w) * 2; px++) data.set(rgb, (py * widthPx + px) * 4);
  }
  return { data, widthPx, heightPx, pxPerPt: 2 };
}
const cell = (xPt: number, yPt: number, wPt: number, hPt: number) => ({ xPt, yPt, wPt, hPt });

describe('cellPieces', () => {
  it('finds light text in a dark cell', () => {
    const page = pageOf(100, 40, [{ x: 0, y: 0, w: 100, h: 40, rgb: [60, 90, 128] }, { x: 20, y: 12, w: 40, h: 8, rgb: [255, 255, 255] }]);
    const [piece, ...others] = cellPieces(page, cell(0, 0, 100, 40));
    expect(others).toEqual([]);
    expect([piece.xPt, piece.yPt, piece.wPt, piece.hPt]).toEqual([18.5, 10.5, 43, 11]);
  });

  it('finds each row of a cell, and a label apart from its value', () => {
    const page = pageOf(200, 60, [
      { x: 10, y: 10, w: 30, h: 7, rgb: BLACK },
      { x: 90, y: 10, w: 60, h: 7, rgb: BLACK },
      { x: 90, y: 30, w: 50, h: 7, rgb: BLACK },
    ]);
    const pieces = cellPieces(page, cell(0, 0, 200, 60));
    expect(pieces.map((piece) => [piece.row, Math.round(piece.xPt)])).toEqual([[0, 9], [0, 89], [1, 89]]);
  });

  it('keeps a matra above its row with the row', () => {
    const page = pageOf(100, 40, [
      { x: 20, y: 8, w: 4, h: 2, rgb: BLACK },
      { x: 10, y: 11, w: 40, h: 8, rgb: BLACK },
    ]);
    const pieces = cellPieces(page, cell(0, 0, 100, 40));
    expect(pieces).toHaveLength(1);
    expect(pieces[0].yPt).toBeLessThan(8);
  });

  it('finds nothing in a blank cell, shaded or not', () => {
    const shaded = pageOf(100, 40, [{ x: 0, y: 0, w: 100, h: 40, rgb: [208, 214, 224] }]);
    expect(cellPieces(shaded, cell(0, 0, 100, 40))).toEqual([]);
    expect(cellPieces(pageOf(100, 40, []), cell(0, 0, 100, 40))).toEqual([]);
  });

  it("does not take a stamp's blue ink for a row of a cell of black text", () => {
    const page = pageOf(200, 80, [
      { x: 10, y: 10, w: 80, h: 7, rgb: BLACK },
      { x: 130, y: 40, w: 20, h: 20, rgb: BLUE },
    ]);
    expect(cellPieces(page, cell(0, 0, 200, 80))).toHaveLength(1);
  });
});

describe('missedRows', () => {
  const lines = [cell(20, 10, 150, 8), cell(20, 24, 150, 8), cell(20, 66, 150, 8)];
  it('finds a row of ink between lines OCR read, and no more', () => {
    const page = pageOf(200, 90, [...lines.map((l) => ({ x: l.xPt, y: l.yPt, w: l.wPt, h: l.hPt, rgb: BLACK })), { x: 20, y: 45, w: 70, h: 8, rgb: BLACK }]);
    expect(missedRows(page, lines, [])).toEqual([cell(20, 45, 70, 8)]);
  });

  it('finds a page number below the last line', () => {
    const page = pageOf(200, 120, [{ x: 80, y: 100, w: 30, h: 8, rgb: BLACK }]);
    expect(missedRows(page, lines, [])).toEqual([cell(80, 100, 30, 8)]);
    // Not hidden by the frame drawn around the page.
    const framed = pageOf(200, 120, [{ x: 80, y: 100, w: 30, h: 8, rgb: BLACK }, { x: 15, y: 0, w: 1, h: 118, rgb: BLACK }]);
    expect(missedRows(framed, lines, [], [cell(13, 0, 4, 118)])).toEqual([cell(80, 100, 30, 8)]);
  });

  it('leaves out drawings, specks and the ink of tables', () => {
    const drawing = pageOf(200, 90, [{ x: 20, y: 36, w: 70, h: 26, rgb: BLACK }]);
    expect(missedRows(drawing, lines, [])).toEqual([]);
    const row = pageOf(200, 90, [{ x: 20, y: 45, w: 70, h: 8, rgb: BLACK }]);
    expect(missedRows(row, lines, [cell(20, 35, 150, 28)])).toEqual([]);
  });
});

describe('cellFills', () => {
  it('returns the shading of a tinted cell only', () => {
    const page = pageOf(200, 100, [{ x: 20, y: 20, w: 60, h: 20, rgb: [208, 214, 224] }]);
    expect(cellFills(page, [cell(20, 20, 60, 20), cell(100, 20, 60, 20)])).toEqual([{ ...cell(20, 20, 60, 20), color: 'd0d6e0' }]);
  });
});
