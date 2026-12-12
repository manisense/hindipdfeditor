/**
 * How far a scanned or photographed page is turned, from the rows its ink lines up in. A phone
 * photo of a ruled poster is often turned by half a degree: enough to break each ruling line into
 * pieces at different heights, so table detection finds twice the rows and cells too thin to read.
 */

/** Pixels darker than this (0–255 luma) count as ink. */
const INK_LUMA = 150;
/** Largest turn tried, in degrees either way. */
const MAX_DEGREES = 2;
/** Step between the angles tried, in degrees. */
const STEP_DEGREES = 0.1;
/**
 * Every this many pixels across a row are sampled: enough for lines, half the work. Every row is
 * read: skipping rows would leave every other bin empty at 0° and make a straight reading look
 * sharper than it is.
 */
const SAMPLE_PX = 2;
/** How much sharper (×) a turned reading must be than the straight one to count. */
const MIN_GAIN = 1.05;

/**
 * The angle the page's lines are turned by, in degrees: positive when they fall to the right
 * (image y grows downward). Turning the image by minus this angle makes them level. 0 for a
 * straight or blank page.
 *
 * @param pixels RGBA pixels, row by row.
 * @param widthPx Image width, in px.
 * @param heightPx Image height, in px.
 */
export function estimateSkewDegrees(pixels: Uint8ClampedArray, widthPx: number, heightPx: number): number {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let y = 0; y < heightPx; y++) {
    for (let x = 0; x < widthPx; x += SAMPLE_PX) {
      const at = (y * widthPx + x) * 4;
      if (0.299 * pixels[at] + 0.587 * pixels[at + 1] + 0.114 * pixels[at + 2] < INK_LUMA) {
        xs.push(x);
        ys.push(y);
      }
    }
  }
  if (xs.length === 0) return 0;
  const margin = Math.ceil(widthPx * Math.tan((MAX_DEGREES * Math.PI) / 180)) + 1;
  const bins = new Float64Array(heightPx + 2 * margin);
  // Sharpness of the ink's row profile along lines turned by `degrees`: lines lined up with the
  // rows pile their ink into few rows, and the sum of squares rewards that.
  const sharpness = (degrees: number): number => {
    bins.fill(0);
    const slope = Math.tan((degrees * Math.PI) / 180);
    for (let i = 0; i < xs.length; i++) bins[Math.round(ys[i] - xs[i] * slope) + margin] += 1;
    let sum = 0;
    for (const count of bins) sum += count * count;
    return sum;
  };
  const straight = sharpness(0);
  let best = 0;
  let bestScore = straight;
  const steps = Math.round(MAX_DEGREES / STEP_DEGREES);
  for (let k = -steps; k <= steps; k++) {
    if (k === 0) continue;
    const score = sharpness(k * STEP_DEGREES);
    if (score > bestScore) {
      best = k * STEP_DEGREES;
      bestScore = score;
    }
  }
  return bestScore >= straight * MIN_GAIN ? Math.round(best * 10) / 10 : 0;
}
