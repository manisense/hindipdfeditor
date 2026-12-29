import { expect, it } from 'vitest';

import { fillFromBackground } from './backgroundFill';

const [W, H] = [60, 30];
/** A picture tinted more towards the right, with a hole in the middle. */
function tinted() {
  const rgba = new Uint8ClampedArray(W * H * 4).fill(255);
  const hole = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) {
    const x = p % W;
    const y = Math.floor(p / W);
    if (x >= 20 && x < 40 && y >= 10 && y < 20) hole[p] = 1;
    rgba.set(hole[p] ? [0, 0, 0] : [120 + 2 * x, 200, 240], p * 4);
  }
  return { rgba, hole, background: hole.map((value) => 1 - value) };
}

it('carries a gradient through the hole', () => {
  const { rgba, hole, background } = tinted();
  expect(fillFromBackground(rgba, W, H, hole, background)).toBe(true);
  for (let y = 10; y < 20; y++) {
    for (let x = 20; x < 40; x++) {
      const o = (y * W + x) * 4;
      expect(Math.abs(rgba[o] - (120 + 2 * x))).toBeLessThanOrEqual(14);
      expect(rgba[o + 1]).toBeCloseTo(200, 0);
    }
  }
});

it('leaves everything outside the hole as it was', () => {
  const { rgba, hole, background } = tinted();
  const before = rgba.slice();
  fillFromBackground(rgba, W, H, hole, background);
  for (let p = 0; p < W * H; p++) if (!hole[p]) expect(rgba[p * 4]).toBe(before[p * 4]);
});

it('changes nothing when no background shows', () => {
  const { rgba, hole } = tinted();
  const before = rgba.slice();
  expect(fillFromBackground(rgba, W, H, hole, new Uint8Array(W * H))).toBe(false);
  expect(rgba).toEqual(before);
});
