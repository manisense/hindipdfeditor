import { describe, expect, it } from 'vitest';

import { eraseCellBorders, rulingsFromImage } from './rasterRulings';
import { detectTables } from './tableDetect';

/** A white RGBA image with dark rectangles (grey level 20 unless given) drawn on it. */
function image(w: number, h: number, rects: ([number, number, number, number] | [number, number, number, number, number])[]): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(w * h * 4).fill(255);
  for (const [x, y, rw, rh, grey = 20] of rects) {
    for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) pixels.set([grey, grey, grey, 255], (yy * w + xx) * 4);
  }
  return pixels;
}

describe('rulingsFromImage', () => {
  it('finds a scanned grid, thick and broken lines included, and builds its table', () => {
    // 2 px per pt; a 2-column, 2-row grid: lines 2 px thick, one horizontal broken by a 2 px gap.
    const w = 400;
    const h = 200;
    const rects: [number, number, number, number][] = [
      [20, 20, 300, 2],
      [20, 80, 140, 2],
      [162, 80, 158, 2],
      [20, 140, 300, 2],
      [20, 20, 2, 122],
      [170, 20, 2, 122],
      [318, 20, 2, 122],
      // A short dark stroke (a letter) inside a cell: not a ruling.
      [40, 40, 30, 2],
    ];
    const rulings = rulingsFromImage(image(w, h, rects), w, h, 2);
    expect(rulings.filter((r) => r.horizontal)).toHaveLength(3);
    expect(rulings.filter((r) => !r.horizontal)).toHaveLength(3);
    const [table] = detectTables(rulings);
    expect(table.cells).toHaveLength(4);
    expect(table.columns.map(Math.round)).toEqual([11, 86, 160]);
  });

  it('finds the lines of a slightly turned scan', () => {
    // A 0.6° turn: each 600 px horizontal line drifts 10 px down, more than the 6 px thickness limit.
    const w = 700;
    const h = 260;
    const rects: [number, number, number, number][] = [];
    for (const top of [20, 110, 200]) {
      for (let x = 20; x < 620; x += 60) rects.push([x, top + Math.floor((x - 20) / 60), 60, 2]);
    }
    for (const left of [20, 320, 618]) rects.push([left, 20, 2, 200 + Math.floor((left - 20) / 60)]);
    const rulings = rulingsFromImage(image(w, h, rects), w, h, 2);
    expect(rulings.filter((r) => r.horizontal)).toHaveLength(3);
    const [table] = detectTables(rulings);
    expect(table?.cells).toHaveLength(4);
  });

  it('joins the pieces of a turned line that turns grey where it steps to the next row', () => {
    // 2 px per pt. Each 600 px horizontal line climbs 2 px every 50 px, with 12 px left out (grey,
    // lighter than ink) at each step: pieces of 38 px (19 pt), shorter than a 30 pt ruling on their
    // own, and further apart than the 3 px gap bridged on one row.
    const w = 700;
    const h = 260;
    const rects: [number, number, number, number][] = [];
    for (const top of [60, 120, 180]) {
      for (let x = 20, step = 0; x < 620; x += 50, step++) rects.push([x, top - 2 * step, 38, 2]);
    }
    for (const left of [20, 320, 600]) rects.push([left, 34, 2, 150]);
    const rulings = rulingsFromImage(image(w, h, rects), w, h, 2);
    expect(rulings.filter((r) => r.horizontal)).toHaveLength(3);
    const [table] = detectTables(rulings);
    expect(table?.cells).toHaveLength(4);
  });

  it('finds the grey lines of a blurred scan', () => {
    // Horizontal lines grey 172, vertical ones grey 160: lighter than ink.
    const w = 400;
    const h = 200;
    const rects: [number, number, number, number, number][] = [
      [20, 20, 300, 2, 172],
      [20, 80, 300, 2, 172],
      [20, 140, 300, 2, 172],
      [20, 20, 2, 122, 160],
      [170, 20, 2, 122, 160],
      [318, 20, 2, 122, 160],
    ];
    const [table] = detectTables(rulingsFromImage(image(w, h, rects), w, h, 2));
    expect(table?.cells).toHaveLength(4);
  });

  it('does not take the edges in a photo for lines', () => {
    // A dark textured block: each row broken into pieces at shifting places, as a photo is.
    const w = 400;
    const h = 200;
    const pixels = image(w, h, [[20, 20, 300, 120, 60]]);
    for (let y = 20; y < 140; y++) {
      for (let x = 20 + ((y * 7) % 40); x < 320; x += 40) {
        for (let dx = 0; dx < 5; dx++) pixels.set([255, 255, 255], (y * w + x + dx) * 4);
      }
    }
    expect(rulingsFromImage(pixels, w, h, 2)).toEqual([]);
  });

  it('does not join the headlines of separate words on one row into a line', () => {
    // Four 20 pt words 4 pt apart on one row: not a 92 pt ruling.
    const rects: [number, number, number, number][] = [0, 1, 2, 3].map((i) => [20 + i * 48, 40, 40, 2]);
    expect(rulingsFromImage(image(300, 100, rects), 300, 100, 2)).toEqual([]);
  });

  it('takes a dark row of a table for a row, its borders going on through it', () => {
    // 2 px per pt; three rows of two cells, the middle one filled: its colour swallows the borders.
    const [w, h] = [400, 220];
    const rects: [number, number, number, number, number][] = [20, 80, 140, 200].map((y) => [20, y, 300, 2, 20]);
    for (const x of [20, 170, 318]) rects.push([x, 20, 2, 182, 20]);
    rects.push([20, 80, 300, 62, 85]);
    const [table] = detectTables(rulingsFromImage(image(w, h, rects), w, h, 2));
    expect(table.cells).toHaveLength(6);
    // The same bar with no borders running into it is a heading, not a table.
    expect(detectTables(rulingsFromImage(image(w, h, [[20, 80, 300, 62, 85]]), w, h, 2))).toEqual([]);
  });

  it('ignores filled shapes and blank pages', () => {
    expect(rulingsFromImage(image(200, 100, [[20, 20, 150, 40]]), 200, 100, 2)).toEqual([]);
    expect(rulingsFromImage(image(200, 100, []), 200, 100, 2)).toEqual([]);
  });
});

describe('eraseCellBorders', () => {
  const dark = (pixels: Uint8ClampedArray, w: number, x: number, y: number) => pixels[(y * w + x) * 4] < 150;

  it('whitens the borders of a turned cell and keeps the letters', () => {
    // A 400 x 60 px cell crop: top border drifting 4 px across, bottom and side borders, and a
    // Devanagari-style headline 160 px long with a stroke under it.
    const w = 400;
    const h = 60;
    const rects: [number, number, number, number][] = [];
    for (let x = 0; x < 400; x += 100) rects.push([x, 2 + x / 100, 100, 2]);
    rects.push([0, 55, 400, 2], [1, 0, 2, 60], [396, 0, 2, 60]);
    rects.push([60, 24, 160, 2], [100, 26, 3, 14]);
    const pixels = image(w, h, rects);
    eraseCellBorders(pixels, w, h, 4);
    expect(dark(pixels, w, 50, 2)).toBe(false);
    expect(dark(pixels, w, 350, 5)).toBe(false);
    expect(dark(pixels, w, 200, 55)).toBe(false);
    expect(dark(pixels, w, 1, 30)).toBe(false);
    expect(dark(pixels, w, 397, 30)).toBe(false);
    expect(dark(pixels, w, 150, 24)).toBe(true);
    expect(dark(pixels, w, 101, 30)).toBe(true);
  });

  it('whitens a faint grey border left at the crop edge', () => {
    const w = 200;
    const h = 40;
    const pixels = image(w, h, [[50, 10, 3, 20]]);
    for (let y = 0; y < h; y++) pixels.set([200, 200, 200], (y * w + (w - 1)) * 4);
    eraseCellBorders(pixels, w, h, 4);
    expect(pixels[(20 * w + w - 1) * 4]).toBe(255);
    expect(dark(pixels, w, 51, 20)).toBe(true);
  });
});
