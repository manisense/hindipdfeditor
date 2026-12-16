import { describe, expect, it } from 'vitest';

import { BOX_OFF, BOX_ON, RADIO_OFF, RADIO_ON, symbolCandidates, symbolOfPixels } from './formSymbols';

/** A size × size RGBA picture, white, with ink where `inked(x, y)` holds (x, y from 0 to 1). */
function picture(size: number, inked: (x: number, y: number) => boolean): Uint8ClampedArray {
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (inked((x + 0.5) / size, (y + 0.5) / size)) data.fill(20, 4 * (y * size + x), 4 * (y * size + x) + 3);
    }
  }
  return data;
}
const r = (x: number, y: number) => Math.hypot(x - 0.5, y - 0.5) / 0.5;
const ring = (x: number, y: number) => r(x, y) > 0.78 && r(x, y) < 0.95;
const dot = (x: number, y: number) => r(x, y) < 0.45;
const square = (x: number, y: number) => x < 0.1 || x > 0.9 || y < 0.1 || y > 0.9;
const tick = (x: number, y: number) => Math.abs(y - (x < 0.4 ? 0.5 + (x - 0.2) : 0.7 - (x - 0.4) * 1.1)) < 0.07 && x > 0.2 && x < 0.8;

describe('symbolOfPixels', () => {
  it('reads an empty and a chosen radio button', () => {
    expect(symbolOfPixels(picture(36, ring), 36, 36)).toBe(RADIO_OFF);
    expect(symbolOfPixels(picture(36, (x, y) => ring(x, y) || dot(x, y)), 36, 36)).toBe(RADIO_ON);
  });

  it('reads an empty and a ticked box', () => {
    expect(symbolOfPixels(picture(36, square), 36, 36)).toBe(BOX_OFF);
    expect(symbolOfPixels(picture(36, (x, y) => square(x, y) || tick(x, y)), 36, 36)).toBe(BOX_ON);
  });

  it('reads a button within its ink, whatever the padding around it', () => {
    const padded = (x: number, y: number) => x > 0.2 && x < 0.8 && y > 0.25 && y < 0.85 && ring((x - 0.2) / 0.6, (y - 0.25) / 0.6);
    expect(symbolOfPixels(picture(60, padded), 60, 60)).toBe(RADIO_OFF);
  });

  it('reads a filled square, a solid dot or a blank as no symbol', () => {
    expect(symbolOfPixels(picture(36, () => false), 36, 36)).toBeNull();
    expect(symbolOfPixels(picture(36, dot), 36, 36)).toBeNull();
    expect(symbolOfPixels(picture(36, (x, y) => r(x, y) < 0.95), 36, 36)).toBeNull();
    expect(symbolOfPixels(picture(36, () => true), 36, 36)).toBeNull();
    // A rupee sign drawn as a picture: bars across the top, no sides.
    const rupee = (x: number, y: number) => (y < 0.12 || (y > 0.3 && y < 0.4)) || (y < 0.6 && x > 0.6 && x < 0.72) || Math.abs(y - 0.6 - (x - 0.2)) < 0.08;
    expect(symbolOfPixels(picture(36, rupee), 36, 36)).toBeNull();
    // A ring broken on one side (a C) is not a button.
    expect(symbolOfPixels(picture(36, (x, y) => ring(x, y) && x < 0.7), 36, 36)).toBeNull();
  });
});

describe('symbolCandidates', () => {
  const label = { xPt: 112, yPt: 100, wPt: 60, hPt: 10 };

  it('takes a small square picture beside a label, once', () => {
    const button = { xPt: 100, yPt: 100.5, wPt: 9, hPt: 9 };
    expect(symbolCandidates([button, { ...button }], [label])).toEqual([button]);
  });

  it('takes the button part of a picture of a button and its label', () => {
    const picture = { xPt: 99, yPt: 98, wPt: 73, hPt: 13 };
    expect(symbolCandidates([picture], [label])).toEqual([{ xPt: 99, yPt: 98, wPt: 13, hPt: 13 }]);
  });

  it('leaves out pictures far from text, under text, or not square', () => {
    expect(symbolCandidates([{ xPt: 20, yPt: 100.5, wPt: 9, hPt: 9 }], [label])).toEqual([]);
    expect(symbolCandidates([{ xPt: 120, yPt: 100.5, wPt: 9, hPt: 9 }], [label])).toEqual([]);
    expect(symbolCandidates([{ xPt: 90, yPt: 100.5, wPt: 20, hPt: 9 }], [label])).toEqual([]);
    expect(symbolCandidates([{ xPt: 100, yPt: 300, wPt: 9, hPt: 9 }], [label])).toEqual([]);
  });
});
