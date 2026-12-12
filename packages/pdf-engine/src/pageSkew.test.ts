import { expect, it } from "vitest";

import { estimateSkewDegrees } from "./pageSkew";

/** A white RGBA image with dark lines that fall `degrees` to the right (y grows downward). */
function tiltedLines(widthPx: number, heightPx: number, degrees: number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(widthPx * heightPx * 4).fill(255);
  const slope = Math.tan((degrees * Math.PI) / 180);
  for (let y0 = 40; y0 < heightPx - 40; y0 += 30) {
    for (let x = 20; x < widthPx - 20; x++) {
      const y = Math.round(y0 + x * slope);
      if (y < 0 || y >= heightPx) continue;
      const at = (y * widthPx + x) * 4;
      pixels[at] = pixels[at + 1] = pixels[at + 2] = 0;
    }
  }
  return pixels;
}

it("finds how far ruled lines are turned, either way", () => {
  expect(estimateSkewDegrees(tiltedLines(800, 600, 0.6), 800, 600)).toBeCloseTo(0.6, 1);
  expect(estimateSkewDegrees(tiltedLines(800, 600, -1.2), 800, 600)).toBeCloseTo(-1.2, 1);
});

it("reads a straight page as straight and a blank one as zero", () => {
  expect(estimateSkewDegrees(tiltedLines(800, 600, 0), 800, 600)).toBe(0);
  expect(estimateSkewDegrees(new Uint8ClampedArray(400 * 300 * 4).fill(255), 400, 300)).toBe(0);
});
