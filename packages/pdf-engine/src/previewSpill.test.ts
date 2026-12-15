import { describe, expect, it } from 'vitest';

import { spillPixels } from './previewSpill';

describe('spillPixels', () => {
  const width = 10;
  const height = 10;
  const page = (fill: number) => new Uint8ClampedArray(width * height * 4).fill(fill);
  const set = (rgba: Uint8ClampedArray, x: number, y: number, v: number) => {
    const i = (y * width + x) * 4;
    rgba[i] = rgba[i + 1] = rgba[i + 2] = v;
    rgba[i + 3] = 255;
  };
  const inner = { x: 2, y: 2, w: 6, h: 4 };

  it('keeps only the changed pixels outside the mask', () => {
    const original = page(255);
    const removed = page(255);
    set(original, 4, 7, 0); // tail of a removed matra, below the mask
    set(original, 4, 3, 0); // inside the mask: its own patch covers it
    set(removed, 4, 3, 255);
    set(original, 0, 0, 252); // rendering noise
    const spill = spillPixels(original, removed, width, height, inner)!;
    const alpha = (x: number, y: number) => spill[(y * width + x) * 4 + 3];
    expect(alpha(4, 7)).toBe(255);
    expect(spill[(7 * width + 4) * 4]).toBe(255);
    expect(alpha(5, 8)).toBe(255); // its anti-aliased edge
    expect(alpha(4, 3)).toBe(0);
    expect(alpha(0, 0)).toBe(0);
    expect(alpha(9, 9)).toBe(0);
  });

  it('is null when nothing outside the mask changed', () => {
    const original = page(255);
    const removed = page(255);
    set(original, 4, 3, 0);
    expect(spillPixels(original, removed, width, height, inner)).toBeNull();
  });
});
