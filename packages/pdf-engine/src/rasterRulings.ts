/**
 * Table ruling lines found in a page image (a scan), for pages with no drawn lines to read: long
 * thin runs of dark pixels, horizontal and vertical. Letter strokes (a Devanagari headline is a
 * horizontal stroke) are shorter than the minimum, or touch no other line, so table detection
 * ignores them.
 */

import type { Ruling } from './pdfRulings';

/** Pixels darker than this (0–255 luma) are ink. */
const INK_LUMA = 150;
/**
 * Lines count lighter pixels as ink: a thin line on a blurred scan is grey (110–175) where paper is
 * about 220. Vertical lines are short, as tall as a letter's stroke, so they take a stricter limit
 * and bold letters do not pass for them (at 180, a 13 pt bold heading made a table of its own).
 */
const HORIZONTAL_LINE_LUMA = 180;
const VERTICAL_LINE_LUMA = 165;
/** Shortest ruling, in pt: horizontal lines are longer than most words; vertical ones span a row. */
const MIN_HORIZONTAL_PT = 30;
const MIN_VERTICAL_PT = 12;
/**
 * Shortest piece of a horizontal line on one row, in pt: on a slightly turned scan a long line
 * steps from row to row, so each row holds only a piece of it; pieces are joined before the length
 * is checked.
 */
const MIN_PIECE_PT = 12;
/**
 * Gaps up to this (pt) are bridged between pieces on neighbouring rows: where a turned line moves
 * to the next row it is grey on both, lighter than ink, for a few points.
 */
const MAX_STEP_GAP_PT = 10;
/**
 * Most a line may climb across rows per unit of its length: a turned scan tilts a line by a degree
 * or two (0.035 at 2°), while slanted stripes in a photo climb more.
 */
const MAX_SLOPE = 0.05;
/** Gaps up to this (pt) inside a line are bridged (scans break thin lines). */
const MAX_GAP_PT = 1.5;
/** Thicker than this (pt), a dark band is a filled shape, not a line. */
const MAX_THICKNESS_PT = 3;

/** A dark area is a filled band, not strokes, where a square this wide (pt) fits in it… */
const MIN_FILL_PT = 6;
/** …and it is at least this wide (pt) and, a few lines of text at most, no taller than this. */
const MIN_BAND_WIDTH_PT = 60;
const MAX_BAND_PT = 60;
/** Borders end within this far (pt) of a band they run into; this many make it a table row. */
const BAND_REACH_PT = 4;
const MIN_BAND_BORDERS = 2;

type Run = { at: number; from: number; to: number };

function runsAlong(
  length: number,
  count: number,
  dark: (along: number, across: number) => boolean,
  minPx: number,
  gapPx: number,
): Run[] {
  const runs: Run[] = [];
  for (let across = 0; across < count; across++) {
    let start = -1;
    let lastDark = -1;
    for (let along = 0; along <= length; along++) {
      const isDark = along < length && dark(along, across);
      if (isDark) {
        if (start < 0) start = along;
        lastDark = along;
      } else if (start >= 0 && (along === length || along - lastDark > gapPx)) {
        if (lastDark - start + 1 >= minPx) runs.push({ at: across, from: start, to: lastDark + 1 });
        start = -1;
      }
    }
  }
  return runs;
}

/**
 * Joins runs on neighbouring rows (a line a few pixels thick) into one line each. Thickness is
 * measured across the line at each point along it, not from its first row to its last: on a
 * slightly turned scan a long line drifts across many rows while staying thin everywhere.
 */
function joinThickness(runs: Run[], maxThicknessPx: number, stepGapPx: number, minPx: number): Run[] {
  return thinLines(runs, maxThicknessPx, stepGapPx)
    .filter((l) => l.to - l.from >= minPx && climbsGently(l))
    .map((l) => ({ at: (l.first + l.last + 1) / 2, from: l.from, to: l.to }));
}

type ThinLine = Run & { first: number; last: number; runs: Run[] };

/**
 * Runs on neighbouring rows joined into lines, keeping only lines no thicker than the limit. A run
 * joins a line it overlaps on the next row; with `stepGapPx`, also one whose end it continues
 * within that gap two rows on (a turned line stepping to the next row, grey in between).
 */
function thinLines(runs: Run[], maxThicknessPx: number, stepGapPx = 0): ThinLine[] {
  const out: ThinLine[] = [];
  for (const run of [...runs].sort((a, b) => a.at - b.at || a.from - b.from)) {
    // A line the run overlaps (on its last row or the next) comes first: only then a step, else a
    // textured block (a photo) would be cut into thin steps instead of rejected as thick.
    const line =
      out.find((l) => run.at - l.last <= 1 && run.from < l.to && run.to > l.from) ??
      out.find((l) => {
        const rows = run.at - l.last;
        const gap = Math.max(run.from - l.to, l.from - run.to);
        return stepGapPx > 0 && rows >= 1 && rows <= 2 && gap >= 0 && gap <= stepGapPx;
      });
    if (line) {
      line.last = run.at;
      line.from = Math.min(line.from, run.from);
      line.to = Math.max(line.to, run.to);
      line.runs.push(run);
    } else out.push({ ...run, first: run.at, last: run.at, runs: [run] });
  }
  return out.filter((l) => thickestCrossing(l.runs) <= maxThicknessPx);
}

/**
 * Whether a line climbs across rows no faster than a turned scan tilts it: the rows it climbs past
 * its own thickness, against how far its first row's pieces sit from its last row's.
 */
function climbsGently(line: ThinLine): boolean {
  const climb = line.last - line.first + 1 - thickestCrossing(line.runs);
  if (climb <= 0) return true;
  const centre = (row: number) => {
    const onRow = line.runs.filter((run) => run.at === row);
    return (Math.min(...onRow.map((run) => run.from)) + Math.max(...onRow.map((run) => run.to))) / 2;
  };
  return climb <= MAX_SLOPE * Math.abs(centre(line.last) - centre(line.first));
}

/** Most rows a line covers at any one point along it, in px. */
function thickestCrossing(runs: readonly Run[]): number {
  const edges = runs.flatMap((run) => [
    { along: run.from, delta: 1 },
    { along: run.to, delta: -1 },
  ]);
  edges.sort((a, b) => a.along - b.along || a.delta - b.delta);
  let covering = 0;
  let most = 0;
  for (const edge of edges) {
    covering += edge.delta;
    most = Math.max(most, covering);
  }
  return most;
}

/** A filled band: its first column and, for each column from there, its first and past-the-last row, in px. */
type DarkBand = { from: number; tops: number[]; bottoms: number[] };

/** Bands of solid dark colour as wide as a table row or a heading bar, in px; their light text is a hole in them. */
function darkBands(ink: Uint8Array, widthPx: number, heightPx: number, pxPerPt: number): DarkBand[] {
  const side = Math.round(MIN_FILL_PT * pxPerPt);
  // The largest dark square that ends at each pixel, then every pixel covered by one wide enough.
  const square = new Uint16Array(ink.length);
  for (let p = 0; p < ink.length; p++) {
    if (!ink[p]) continue;
    const inside = p % widthPx > 0 && p >= widthPx;
    square[p] = inside ? Math.min(square[p - 1], square[p - widthPx], square[p - widthPx - 1]) + 1 : 1;
  }
  const solid = new Uint16Array(ink.length);
  for (let p = ink.length - 1; p >= 0; p--) {
    const [right, below] = [p % widthPx < widthPx - 1, p + widthPx < ink.length];
    solid[p] = Math.max(
      square[p] >= side ? side : 0,
      right ? solid[p + 1] - 1 : 0,
      below ? solid[p + widthPx] - 1 : 0,
      below && right ? solid[p + widthPx + 1] - 1 : 0,
    );
  }
  const bands: DarkBand[] = [];
  const stack: number[] = [];
  for (let start = 0; start < solid.length; start++) {
    if (!solid[start]) continue;
    const extent = new Map<number, [number, number]>();
    const take = (p: number) => {
      if (!solid[p]) return;
      solid[p] = 0;
      stack.push(p);
    };
    take(start);
    while (stack.length > 0) {
      const p = stack.pop()!;
      const x = p % widthPx;
      const y = (p - x) / widthPx;
      const column = extent.get(x);
      if (!column) extent.set(x, [y, y + 1]);
      else [column[0], column[1]] = [Math.min(column[0], y), Math.max(column[1], y + 1)];
      if (x > 0) take(p - 1);
      if (x < widthPx - 1) take(p + 1);
      if (y > 0) take(p - widthPx);
      if (y < heightPx - 1) take(p + widthPx);
    }
    // Connected, so its columns are consecutive.
    const columns = [...extent.entries()].sort((a, b) => a[0] - b[0]);
    const tallest = columns.reduce((most, [, [top, bottom]]) => Math.max(most, bottom - top), 0);
    if (columns.length < MIN_BAND_WIDTH_PT * pxPerPt || tallest > MAX_BAND_PT * pxPerPt) continue;
    bands.push({ from: columns[0][0], tops: columns.map(([, [top]]) => top), bottoms: columns.map(([, [, bottom]]) => bottom) });
  }
  return bands;
}

/**
 * Ruling lines in a page image.
 *
 * @param pixels RGBA pixels, row by row.
 * @param widthPx Image width, in px.
 * @param heightPx Image height, in px.
 * @param pxPerPt Image scale, in px per pt.
 * @returns Rulings in editor space (pt, top-left origin).
 */
export function rulingsFromImage(pixels: Uint8ClampedArray, widthPx: number, heightPx: number, pxPerPt: number): Ruling[] {
  const ink = lineInk(pixels, widthPx, heightPx);
  const bands = darkBands(ink, widthPx, heightPx, pxPerPt);
  if (bands.length === 0) return rulingsOfInk(ink, widthPx, heightPx, pxPerPt);
  // A row shaded dark joins every border it meets into one shape too thick for a line. Borders are
  // looked for without the bands; those that run into a band go on through it, and it is a row.
  const withoutBands = (cleared: readonly DarkBand[]) => {
    const left = ink.slice();
    for (const { from, tops, bottoms } of cleared) {
      tops.forEach((top, i) => {
        for (let y = top; y < bottoms[i]; y++) left[y * widthPx + from + i] = 0;
      });
    }
    return rulingsOfInk(left, widthPx, heightPx, pxPerPt);
  };
  const reach = BAND_REACH_PT * pxPerPt;
  const meets = (band: DarkBand, line: Ruling): 'above' | 'below' | null => {
    const i = Math.round(line.at * pxPerPt) - band.from;
    if (line.horizontal || i < -reach || i >= band.tops.length + reach) return null;
    const column = Math.min(band.tops.length - 1, Math.max(0, i));
    if (Math.abs(line.to * pxPerPt - band.tops[column]) <= reach) return 'above';
    return Math.abs(line.from * pxPerPt - band.bottoms[column]) <= reach ? 'below' : null;
  };
  const all = withoutBands(bands);
  const rows = bands.filter((band) => all.filter((line) => meets(band, line)).length >= MIN_BAND_BORDERS);
  if (rows.length === 0) return rulingsOfInk(ink, widthPx, heightPx, pxPerPt);
  const rulings = withoutBands(rows);
  const median = (values: readonly number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];
  const added = rows.flatMap((band): Ruling[] => {
    const [top, bottom] = [median(band.tops) / pxPerPt, median(band.bottoms) / pxPerPt];
    const [from, to] = [band.from / pxPerPt, (band.from + band.tops.length) / pxPerPt];
    const through = rulings.flatMap((line): Ruling[] => (meets(band, line) ? [{ horizontal: false, at: line.at, from: top, to: bottom }] : []));
    return [{ horizontal: true, at: top, from, to }, { horizontal: true, at: bottom, from, to }, ...through];
  });
  return [...rulings, ...added];
}

/** Dark pixels of a page image: 2 where dark enough for a vertical line, 1 for a horizontal one only, 0 for paper. */
function lineInk(pixels: Uint8ClampedArray, widthPx: number, heightPx: number): Uint8Array {
  const ink = new Uint8Array(widthPx * heightPx);
  for (let i = 0; i < ink.length; i++) {
    const k = i * 4;
    const luma = 0.299 * pixels[k] + 0.587 * pixels[k + 1] + 0.114 * pixels[k + 2];
    ink[i] = luma < VERTICAL_LINE_LUMA ? 2 : luma < HORIZONTAL_LINE_LUMA ? 1 : 0;
  }
  return ink;
}

/** The ruling lines among a page's dark pixels, in pt. */
function rulingsOfInk(ink: Uint8Array, widthPx: number, heightPx: number, pxPerPt: number): Ruling[] {
  const gap = Math.round(MAX_GAP_PT * pxPerPt);
  const thick = Math.max(2, Math.round(MAX_THICKNESS_PT * pxPerPt));
  // Only horizontal lines are long enough to step across rows on a slightly turned scan.
  const horizontal = joinThickness(
    runsAlong(widthPx, heightPx, (x, y) => ink[y * widthPx + x] >= 1, MIN_PIECE_PT * pxPerPt, gap),
    thick,
    MAX_STEP_GAP_PT * pxPerPt,
    MIN_HORIZONTAL_PT * pxPerPt,
  );
  const vertical = joinThickness(
    runsAlong(heightPx, widthPx, (y, x) => ink[y * widthPx + x] === 2, MIN_VERTICAL_PT * pxPerPt, gap),
    thick,
    0,
    MIN_VERTICAL_PT * pxPerPt,
  );
  return [
    ...horizontal.map((r) => ({ horizontal: true, at: r.at / pxPerPt, from: r.from / pxPerPt, to: r.to / pxPerPt })),
    ...vertical.map((r) => ({ horizontal: false, at: r.at / pxPerPt, from: r.from / pxPerPt, to: r.to / pxPerPt })),
  ];
}

/** A border spans at least this share of a cell crop's width or height. */
const BORDER_SPAN = 0.8;
/** Grey halo whitened either side of a border, in pt. */
const BORDER_HALO_PT = 0.5;
/** Band along each crop edge checked for faint border remains, in pt. */
const EDGE_BAND_PT = 1.5;
/** Pixels darker than this (0–255 luma) count towards a faint edge line. */
const FAINT_LUMA = 235;

/**
 * Whitens the table borders in a crop of one scanned table cell, so OCR does not read them as
 * letters (। | ० : at the ends of a cell). A border is a thin dark line across at least
 * {@link BORDER_SPAN} of the crop; letter strokes, the Devanagari headline included, are shorter.
 * Only the line's own pixels are whitened.
 *
 * @param pixels RGBA pixels, row by row; changed in place.
 * @param widthPx Crop width, in px.
 * @param heightPx Crop height, in px.
 * @param pxPerPt Crop scale, in px per pt.
 */
export function eraseCellBorders(pixels: Uint8ClampedArray, widthPx: number, heightPx: number, pxPerPt: number): void {
  const dark = (x: number, y: number) => {
    const k = (y * widthPx + x) * 4;
    return 0.299 * pixels[k] + 0.587 * pixels[k + 1] + 0.114 * pixels[k + 2] < INK_LUMA;
  };
  const gap = Math.round(MAX_GAP_PT * pxPerPt);
  const thick = Math.max(2, Math.round(MAX_THICKNESS_PT * pxPerPt));
  // A scanned border has a grey halo lighter than ink; it is whitened too, this far either side.
  const halo = Math.max(1, Math.round(BORDER_HALO_PT * pxPerPt));
  const whitenPixel = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < widthPx && y < heightPx) pixels.set([255, 255, 255], (y * widthPx + x) * 4);
  };
  for (const line of thinLines(runsAlong(widthPx, heightPx, dark, BORDER_SPAN * widthPx * 0.25, gap), thick)) {
    if (line.to - line.from < BORDER_SPAN * widthPx) continue;
    for (const run of line.runs) {
      for (let x = run.from; x < run.to; x++) for (let d = -halo; d <= halo; d++) whitenPixel(x, run.at + d);
    }
  }
  for (const line of thinLines(runsAlong(heightPx, widthPx, (y, x) => dark(x, y), BORDER_SPAN * heightPx, gap), thick)) {
    if (line.to - line.from < BORDER_SPAN * heightPx) continue;
    for (const run of line.runs) {
      for (let y = run.from; y < run.to; y++) for (let d = -halo; d <= halo; d++) whitenPixel(run.at + d, y);
    }
  }
  // A border just outside the crop leaves a faint grey edge inside it, too light to count as ink.
  const edge = Math.max(1, Math.round(EDGE_BAND_PT * pxPerPt));
  const grey = (x: number, y: number) => {
    const k = (y * widthPx + x) * 4;
    return 0.299 * pixels[k] + 0.587 * pixels[k + 1] + 0.114 * pixels[k + 2] < FAINT_LUMA;
  };
  for (let i = 0; i < edge; i++) {
    for (const x of [i, widthPx - 1 - i]) {
      let count = 0;
      for (let y = 0; y < heightPx; y++) if (grey(x, y)) count++;
      if (count >= BORDER_SPAN * heightPx) for (let y = 0; y < heightPx; y++) whitenPixel(x, y);
    }
    for (const y of [i, heightPx - 1 - i]) {
      let count = 0;
      for (let x = 0; x < widthPx; x++) if (grey(x, y)) count++;
      if (count >= BORDER_SPAN * widthPx) for (let x = 0; x < widthPx; x++) whitenPixel(x, y);
    }
  }
}
