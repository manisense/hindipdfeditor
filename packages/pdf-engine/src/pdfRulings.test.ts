import { describe, expect, it } from 'vitest';

import { curvedShapesFromOperators, fillsFromOperators, rulingsFromOperators, type PathOps } from './pdfRulings';

const OPS: PathOps = {
  save: 10,
  restore: 11,
  transform: 12,
  paintFormXObjectBegin: 74,
  paintFormXObjectEnd: 75,
  constructPath: 91,
  stroke: 20,
  closeStroke: 21,
  fill: 22,
  eoFill: 23,
  fillStroke: 24,
  eoFillStroke: 25,
  closeFillStroke: 26,
  closeEOFillStroke: 27,
  setFillRGBColor: 30,
};
// DrawOPS: moveTo 0, lineTo 1, curveTo 2, closePath 4.
const rect = (x: number, y: number, w: number, h: number) => [0, x, y, 1, x + w, y, 1, x + w, y + h, 1, x, y + h, 4];

describe('rulingsFromOperators', () => {
  it('reads thin filled rectangles as rulings, by the current matrix', () => {
    const fn = [OPS.transform, OPS.constructPath, OPS.constructPath, OPS.constructPath];
    const args = [
      [1, 0, 0, 1, 10, 20],
      [OPS.fill, [Float32Array.from([...rect(0, 0, 200, 0.5), ...rect(0, 0, 0.5, 100)])], null],
      [OPS.fill, [Float32Array.from(rect(0, 0, 50, 50))], null],
      [OPS.fill, [Float32Array.from(rect(0, 0, 2, 2))], null],
    ];
    expect(rulingsFromOperators(fn, args, OPS)).toEqual([
      { horizontal: true, at: 20.25, from: 10, to: 210 },
      { horizontal: false, at: 10.25, from: 20, to: 120 },
    ]);
  });

  it('reads stroked straight segments and skips curves and clips', () => {
    const fn = [OPS.constructPath, OPS.constructPath, OPS.constructPath];
    const args = [
      [OPS.stroke, [Float32Array.from([0, 0, 0, 1, 100, 0, 1, 100, 50])], null],
      [OPS.stroke, [Float32Array.from([0, 0, 0, 2, 10, 10, 20, 10, 30, 0])], null],
      [28, [Float32Array.from(rect(0, 0, 100, 1))], null],
    ];
    expect(rulingsFromOperators(fn, args, OPS)).toEqual([
      { horizontal: true, at: 0, from: 0, to: 100 },
      { horizontal: false, at: 100, from: 0, to: 50 },
    ]);
  });
});

describe('fillsFromOperators', () => {
  it('reads coloured filled rectangles with their colour, and skips white ones and lines', () => {
    const fn = [OPS.save, OPS.setFillRGBColor, OPS.constructPath, OPS.restore, OPS.constructPath, OPS.setFillRGBColor, OPS.constructPath, OPS.constructPath];
    const args = [
      null,
      ['#b8cce3'],
      [OPS.fill, [Float32Array.from(rect(48, 700, 520, 28))], null],
      null,
      // Black after restore: kept (a black box is a fill too).
      [OPS.fill, [Float32Array.from(rect(10, 10, 20, 20))], null],
      ['#ffffff'],
      [OPS.fill, [Float32Array.from(rect(0, 0, 595, 842))], null],
      [OPS.fill, [Float32Array.from(rect(0, 0, 200, 0.5))], null],
    ];
    expect(fillsFromOperators(fn, args, OPS)).toEqual([
      { x1: 48, y1: 700, x2: 568, y2: 728, color: 'b8cce3' },
      { x1: 10, y1: 10, x2: 30, y2: 30, color: '000000' },
    ]);
  });

  it('skips stroked-only paths, curves and shapes that are not rectangles', () => {
    const triangle = [0, 0, 0, 1, 50, 0, 1, 25, 40, 4];
    const fn = [OPS.setFillRGBColor, OPS.constructPath, OPS.constructPath, OPS.constructPath];
    const args = [
      ['#ccffcc'],
      [OPS.stroke, [Float32Array.from(rect(0, 0, 50, 50))], null],
      [OPS.fill, [Float32Array.from(triangle)], null],
      [OPS.fill, [Float32Array.from([0, 0, 0, 2, 10, 10, 20, 20, 30, 30, 4])], null],
    ];
    expect(fillsFromOperators(fn, args, OPS)).toEqual([]);
  });
});

describe('curvedShapesFromOperators', () => {
  // A circle of radius r around (cx, cy), as four curves.
  const circle = (cx: number, cy: number, r: number) => {
    const k = 0.5523 * r;
    return [
      0, cx + r, cy,
      2, cx + r, cy + k, cx + k, cy + r, cx, cy + r,
      2, cx - k, cy + r, cx - r, cy + k, cx - r, cy,
      2, cx - r, cy - k, cx - k, cy - r, cx, cy - r,
      2, cx + k, cy - r, cx + r, cy - k, cx + r, cy,
      4,
    ];
  };

  it('boxes small circles by the current matrix, and leaves out large curves and straight paths', () => {
    const fn = [OPS.transform, OPS.constructPath, OPS.constructPath, OPS.constructPath];
    const args = [
      [1, 0, 0, 1, 100, 200],
      [OPS.stroke, [Float32Array.from(circle(0, 0, 4.5))], null],
      [OPS.fill, [Float32Array.from(circle(0, 0, 40))], null],
      [OPS.stroke, [Float32Array.from(rect(0, 0, 9, 9))], null],
    ];
    const shapes = curvedShapesFromOperators(fn, args, OPS).map((box) => box.map((n) => Math.round(n * 10) / 10));
    expect(shapes).toEqual([[95.5, 195.5, 104.5, 204.5]]);
  });
});
