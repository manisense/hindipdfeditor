/**
 * Scans fed or photographed a little askew. Their lines climb or fall by a few points across the
 * page, so a line's box is as tall as that climb and holds parts of its neighbours. Lines are read
 * and cleaned with the picture's columns shifted until the text is level, and new text is drawn on
 * the same slope.
 */

/** A slope (rise over run, positive when text falls to the right) and the column it turns about, in px. */
export type PxTilt = { slope: number; xPx: number };

/** Slopes smaller than this move the end of a full line by less than a point: the page is level. */
const MIN_SLOPE = 0.002;
/** Steeper readings are not a page fed askew. */
const MAX_SLOPE = 0.1;
/** Fewest long lines that must agree, how many times wider than tall those are, and how closely they agree. */
const MIN_LINES = 3;
const LONG_LINE = 8;
const AGREE = 0.006;
/** Lines read less surely (0–100) than this have no reliable baseline. */
const MIN_CONFIDENCE = 60;

type BaselineReading = {
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  /** The engine marks these as missing (`has_baseline: false`) even when they are right. */
  baseline?: { x0: number; y0: number; x1: number; y1: number };
};

/**
 * The slope most of a page's long lines share, or undefined when the page is level or they disagree.
 *
 * @param lines OCR lines with their baselines, in px.
 * @returns Rise over run (unitless), positive when text falls to the right.
 */
export function pageSlope(lines: readonly BaselineReading[]): number | undefined {
  const slopes = lines
    .filter(({ confidence, bbox, baseline }) => baseline && baseline.x1 > baseline.x0 && confidence >= MIN_CONFIDENCE && bbox.x1 - bbox.x0 >= LONG_LINE * (bbox.y1 - bbox.y0))
    .map(({ baseline }) => (baseline!.y1 - baseline!.y0) / (baseline!.x1 - baseline!.x0))
    .filter((slope) => Number.isFinite(slope))
    .sort((a, b) => a - b);
  const middle = slopes[slopes.length >> 1];
  if (slopes.length < MIN_LINES || Math.abs(middle) < MIN_SLOPE || Math.abs(middle) > MAX_SLOPE) return undefined;
  const agreeing = slopes.filter((slope) => Math.abs(slope - middle) <= AGREE).length;
  return agreeing > slopes.length / 2 ? Math.round(middle * 1e5) / 1e5 : undefined;
}

/** How far down column `xPx` its text sits from where it is at the tilt's own column, in whole px. */
export function shiftAt(tilt: PxTilt, xPx: number): number {
  return Math.round(tilt.slope * (xPx - tilt.xPx));
}

/**
 * Pixels with each column moved up or down so that text on the slope is level. Rows from outside
 * the picture repeat its edge.
 *
 * @param rgba Pixels, row by row.
 * @param widthPx Width, in px.
 * @param heightPx Height, in px.
 * @param tilt The slope, its column counted from the picture's left edge.
 */
export function levelled(rgba: Uint8ClampedArray, widthPx: number, heightPx: number, tilt: PxTilt): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  for (let x = 0; x < widthPx; x++) {
    const shift = shiftAt(tilt, x);
    for (let y = 0; y < heightPx; y++) {
      const from = (Math.min(heightPx - 1, Math.max(0, y + shift)) * widthPx + x) * 4;
      out.set(rgba.subarray(from, from + 4), (y * widthPx + x) * 4);
    }
  }
  return out;
}
