import { describe, expect, it } from 'vitest';

import { levelled, pageSlope, shiftAt } from './pageTilt';

/** A line 1000 px wide whose baseline falls by `fall` px; the engine marks its baselines as missing. */
const reading = (fall: number, confidence = 95, width = 1000) => ({
  confidence,
  bbox: { x0: 50, y0: 100, x1: 50 + width, y1: 130 },
  baseline: { x0: 50, y0: 125, x1: 50 + width, y1: 125 + fall, has_baseline: false },
});

describe('pageSlope', () => {
  it('is the slope most long lines share', () => {
    expect(pageSlope([reading(-22), reading(-23), reading(-21), reading(60)])).toBeCloseTo(-0.021, 2);
  });
  it('is absent on a level page', () => {
    expect(pageSlope([reading(0), reading(1), reading(-1), reading(1)])).toBeUndefined();
  });
  it('is absent when lines disagree, are unsure or short, or are too few', () => {
    expect(pageSlope([reading(-40), reading(-20), reading(20), reading(40)])).toBeUndefined();
    expect(pageSlope([reading(-22, 20), reading(-22, 20), reading(-22, 20)])).toBeUndefined();
    expect(pageSlope([reading(-22, 95, 90), reading(-22, 95, 90), reading(-22, 95, 90)])).toBeUndefined();
    expect(pageSlope([reading(-22), reading(-22)])).toBeUndefined();
  });
});

it('brings a sloping stroke onto one row, about the column given', () => {
  const [width, height, tilt] = [40, 20, { slope: 0.1, xPx: 20 }];
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let x = 0; x < width; x++) rgba[((10 + shiftAt(tilt, x)) * width + x) * 4] = 0;
  const level = levelled(rgba, width, height, tilt);
  for (let x = 0; x < width; x++) expect(level[(10 * width + x) * 4]).toBe(0);
});
