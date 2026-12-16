import { describe, expect, it } from 'vitest';

import { cellAt, cellTextPlacement, fillableCells, tappedCell, untypedCells } from './fillableCells';
import type { OcrLine } from './model';
import type { DetectedTable } from './tableDetect';

const cell = (row: number, col: number, xPt: number, yPt: number, wPt: number, hPt: number) => ({ row, col, rowSpan: 1, colSpan: 1, xPt, yPt, wPt, hPt });
const line = (text: string, xPt: number, yPt: number, wPt: number): OcrLine => ({ id: text, text, xPt, yPt, wPt, hPt: 10 });

// A form: a label column, an answer column, and a tall photo box.
const table: DetectedTable = {
  xPt: 50, yPt: 100, wPt: 400, hPt: 140, columns: [50, 200, 450], rows: [100, 120, 140, 240], ruled: true,
  cells: [
    cell(0, 0, 50, 100, 150, 20), cell(0, 1, 200, 100, 250, 20),
    cell(1, 0, 50, 120, 150, 20), cell(1, 1, 200, 120, 250, 20),
    cell(2, 0, 50, 140, 150, 100), cell(2, 1, 200, 140, 250, 100),
  ],
};

describe('fillableCells', () => {
  it('offers the empty cells of a ruled table, not filled ones nor tall boxes', () => {
    const lines = [line('नाम', 55, 105, 30), line('पिता का नाम', 55, 125, 60), line('Ramesh', 205, 105, 40)];
    expect(fillableCells([table], lines)).toEqual([{ xPt: 200, yPt: 120, wPt: 250, hPt: 20 }]);
  });

  it('offers nothing in tables aligned by space alone', () => {
    expect(fillableCells([{ ...table, ruled: false }], [])).toEqual([]);
  });
});

describe('cellAt and cellTextPlacement', () => {
  const box = { xPt: 200, yPt: 120, wPt: 250, hPt: 20 };

  it('finds the cell under a tap', () => {
    expect(cellAt([box], 300, 130)).toBe(box);
    expect(cellAt([box], 300, 150)).toBeUndefined();
  });

  it('sizes text to the cell, at most 12 pt, inside its left border and centred on its height', () => {
    expect(cellTextPlacement(box)).toEqual({ xPt: 203, yPt: 124, fontSizePt: 12, widthPt: 244 });
    expect(cellTextPlacement({ ...box, hPt: 12 }).fontSizePt).toBe(7);
  });
});

describe('untypedCells', () => {
  it('drops a cell once a text box starts in it', () => {
    const cells = [{ xPt: 200, yPt: 120, wPt: 250, hPt: 20 }, { xPt: 200, yPt: 140, wPt: 250, hPt: 20 }];
    expect(untypedCells(cells, [{ xPt: 203, yPt: 121 }])).toEqual([cells[1]]);
  });
});

describe('tappedCell', () => {
  const cells = [{ xPt: 200, yPt: 120, wPt: 250, hPt: 20 }];
  // "Financial Year" in the heading row just above; its hit area reaches into the cell.
  const heading = { xPt: 205, yPt: 104, wPt: 90, hPt: 12 };

  it('opens the cell under a tap near a line, but not a tap on the line', () => {
    expect(tappedCell(cells, heading, 250, 123)).toBe(cells[0]);
    expect(tappedCell(cells, heading, 250, 110)).toBeUndefined();
    expect(tappedCell(cells, null, 250, 130)).toBe(cells[0]);
  });
});
