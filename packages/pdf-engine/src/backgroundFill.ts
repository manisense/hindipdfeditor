/**
 * Fills holes in a picture from the pixels around them, so what lay behind erased text (a
 * watermark, a tint, a fold in the paper) runs on through the hole instead of ending in a patch.
 */

type Level = { rgb: Float32Array; weight: Float32Array; width: number; height: number };

/** Half-size copy: each pixel the mean of the known ones among the four it stands for. */
function halved({ rgb, weight, width, height }: Level): Level {
  const [w, h] = [Math.ceil(width / 2), Math.ceil(height / 2)];
  const out: Level = { rgb: new Float32Array(w * h * 3), weight: new Float32Array(w * h), width: w, height: h };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (weight[p] === 0) continue;
      const q = (y >> 1) * w + (x >> 1);
      out.weight[q] += weight[p];
      for (let c = 0; c < 3; c++) out.rgb[q * 3 + c] += rgb[p * 3 + c] * weight[p];
    }
  }
  for (let q = 0; q < w * h; q++) {
    if (out.weight[q] === 0) continue;
    for (let c = 0; c < 3; c++) out.rgb[q * 3 + c] /= out.weight[q];
    out.weight[q] = Math.min(1, out.weight[q]);
  }
  return out;
}

/** Fills a level's unknown pixels from the next coarser one, blended between its pixels. */
function filledFrom(level: Level, coarse: Level): void {
  const { rgb, weight, width, height } = level;
  for (let y = 0; y < height; y++) {
    const fy = Math.min(coarse.height - 1, Math.max(0, (y - 0.5) / 2));
    const y0 = Math.floor(fy);
    const y1 = Math.min(coarse.height - 1, y0 + 1);
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (weight[p] >= 1) continue;
      const fx = Math.min(coarse.width - 1, Math.max(0, (x - 0.5) / 2));
      const x0 = Math.floor(fx);
      const x1 = Math.min(coarse.width - 1, x0 + 1);
      const [ty, tx] = [fy - y0, fx - x0];
      for (let c = 0; c < 3; c++) {
        const at = (yy: number, xx: number) => coarse.rgb[(yy * coarse.width + xx) * 3 + c];
        const blend = (at(y0, x0) * (1 - tx) + at(y0, x1) * tx) * (1 - ty) + (at(y1, x0) * (1 - tx) + at(y1, x1) * tx) * ty;
        rgb[p * 3 + c] = rgb[p * 3 + c] * weight[p] + blend * (1 - weight[p]);
      }
      weight[p] = 1;
    }
  }
}

/**
 * Repaints the pixels of `hole` in place, smoothly between the background around them.
 *
 * @param rgba Pixels, row by row; changed in place.
 * @param widthPx Width, in px.
 * @param heightPx Height, in px.
 * @param hole 1 for each pixel to repaint.
 * @param background 1 for each pixel that shows background and may be copied from.
 * @returns False, with nothing changed, when no pixel shows background.
 */
export function fillFromBackground(
  rgba: Uint8ClampedArray,
  widthPx: number,
  heightPx: number,
  hole: Uint8Array,
  background: Uint8Array,
): boolean {
  if (!background.includes(1)) return false;
  const levels: Level[] = [
    { rgb: new Float32Array(widthPx * heightPx * 3), weight: new Float32Array(widthPx * heightPx), width: widthPx, height: heightPx },
  ];
  for (let p = 0; p < background.length; p++) {
    if (!background[p]) continue;
    levels[0].weight[p] = 1;
    for (let c = 0; c < 3; c++) levels[0].rgb[p * 3 + c] = rgba[p * 4 + c];
  }
  while (levels[levels.length - 1].weight.includes(0)) levels.push(halved(levels[levels.length - 1]));
  for (let i = levels.length - 2; i >= 0; i--) filledFrom(levels[i], levels[i + 1]);
  for (let p = 0; p < hole.length; p++) {
    if (!hole[p]) continue;
    for (let c = 0; c < 3; c++) rgba[p * 4 + c] = levels[0].rgb[p * 3 + c];
  }
  return true;
}
