/**
 * Removes text ink from a raster region while keeping ruled lines (table borders, underlines).
 *
 * A flat fill erases every border that crosses the edited box. Instead: estimate the paper colour
 * from the brighter half of the region, treat anything clearly darker as ink, keep dark runs long
 * enough to be lines rather than letters, and repaint the remaining ink plus a small halo of
 * anti-aliasing from the background around it, so a watermark or tint behind the text runs on.
 *
 * Devanagari complicates "long horizontal run": the headline (शिरोरेखा) joining a word's letters
 * is one. A ruled line has paper on both sides along its length; a headline has letter bodies
 * hanging from it. Runs with ink attached directly above or below along much of their length are
 * therefore treated as text.
 */

import { fillFromBackground } from './backgroundFill';

/** Ink must be this much darker (0–255 luma) than the paper. Catches anti-aliased glyph edges. */
const INK_LUMA_MARGIN = 25;
/** Pixels around removed ink that are repainted too, so no grey outline of the letters remains. */
const HALO_PX = 2;
/**
 * How far from ink the background is copied from, in px, widest first: sharpening and JPEG leave a
 * light rim beside letters and rules. Tight lines have only the narrower strip.
 */
const CLEAR_OF_INK_PX = [4, HALO_PX];
/**
 * Around the edited lines' erased ink (when their place is known), the area repainted reaches
 * this share of a line: JPEG ringing around letters is too light to count as ink and would
 * otherwise stay as a faint grey copy of the old text. Paper texture further away is kept.
 */
const OWN_HALO_LINES = 0.3;
/** Thickest ruled line, in px, measured when looking past a run for attached ink. */
const MAX_LINE_THICKNESS_PX = 4;
/** Breaks in a ruled line up to twice this wide, in px, do not join what it parts. */
const RULE_BREAK_PX = 2;
/** Rows of a ruled line at least this long (px) are evened out where letters crossed them and left them this much darker (luma). */
const MIN_EVENED_RUN_PX = 40;
const DARKER_THAN_RULE = 12;
/** A run with ink attached above or below along more than this share of its length is text. */
const MAX_ATTACHED_SHARE = 0.25;
/**
 * A long run is the headline of thin Hindi letters (पहचान) when this many separate stems hang from
 * it and it lies from this far above the edited lines to this far above their bottom, in lines.
 */
const MIN_STEMS = 2;
const HEADLINE_ABOVE = 0.15;
const HEADLINE_CLEAR_BELOW = 0.45;

/**
 * The edited lines' place in a region, for scans whose lines nearly touch. Without it all text
 * ink in the region is erased; with it only ink that belongs to these lines is.
 */
export type OwnLineBand = {
  /** Top of the edited lines' detected box, in region px. */
  topPx: number;
  /** Bottom of the edited lines' detected box, in region px. */
  bottomPx: number;
  /** Height of one line, in px. */
  lineHeightPx: number;
  /** The region's columns were shifted to level sloping text (see `levelled` in pageTilt.ts). */
  levelled?: boolean;
};

/** A shape this share of a line tall or more is a line's letters, not a detached mark. */
const CORE_HEIGHT_SHARE = 0.5;
/** How far a joined shape may reach past the band before it is cut, in lines. */
const MERGE_REACH = 0.5;
/** How far above the band the cut between two joined lines is looked for, in lines. */
const SPLIT_SEARCH = 0.6;

function luma(data: Uint8ClampedArray, offset: number): number {
  return 0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2];
}

function median(values: number[]): number {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? 255;
}

export type ErasedInk = {
  /** The region's paper colour. */
  paper: [number, number, number];
  /** The pixels painted over (1): the erased ink and the halo around it. */
  repainted: Uint8Array;
};

/**
 * Erases text ink in place.
 *
 * @param rgba Region pixels, RGBA, row-major (as in `ImageData.data`).
 * @param widthPx Region width, in px.
 * @param heightPx Region height, in px.
 * @param own Where the edited lines are; when given, ink of other lines is kept (see
 *   {@link ownLineInk}). The region should then reach well past the band, so the neighbouring
 *   lines' letters are seen whole.
 */
export function eraseInkKeepingLines(
  rgba: Uint8ClampedArray,
  widthPx: number,
  heightPx: number,
  own?: OwnLineBand,
): ErasedInk {
  if (widthPx * heightPx === 0) return { paper: [255, 255, 255], repainted: new Uint8Array(0) };
  const band = { x0: 0, x1: widthPx, y0: own ? own.topPx : 0, y1: own ? own.bottomPx : heightPx };
  if (!isLightOnDark(rgba, widthPx, heightPx, band)) return eraseDarkInk(rgba, widthPx, heightPx, own);
  // White letters on a dark band are dark letters on white in the negative.
  invertColors(rgba);
  const { paper, repainted } = eraseDarkInk(rgba, widthPx, heightPx, own);
  invertColors(rgba);
  return { paper: [255 - paper[0], 255 - paper[1], 255 - paper[2]], repainted };
}

/** Text is light on dark where the background is darker than this (0–255 luma)… */
const DARK_BACKGROUND = 175;
/** …and the lightest pixels stand out from it by this much, and this many times more than the darkest. */
const LIGHT_CONTRAST = 60;
const LIGHT_OVER_DARK = 1.5;
/** Rows above and below a line that show its background, in px. */
const RIM_PX = 3;

/**
 * Whether the text in a box is lighter than its background (a white heading on a coloured band).
 *
 * @param rgba Region pixels, row-major.
 * @param widthPx Region width, in px.
 * @param heightPx Region height, in px.
 * @param box Where the text is, in region px.
 */
export function isLightOnDark(
  rgba: Uint8ClampedArray,
  widthPx: number,
  heightPx: number,
  box: { x0: number; x1: number; y0: number; y1: number },
): boolean {
  const lumasOfRows = (from: number, to: number) => {
    const lumas: number[] = [];
    for (let y = Math.max(0, Math.floor(from)); y < Math.min(heightPx, to); y++) {
      for (let x = Math.max(0, Math.floor(box.x0)); x < Math.min(widthPx, box.x1); x++) lumas.push(luma(rgba, (y * widthPx + x) * 4));
    }
    return lumas;
  };
  const lumas = lumasOfRows(box.y0, box.y1).sort((a, b) => a - b);
  if (lumas.length === 0) return false;
  const at = (share: number) => lumas[Math.floor((lumas.length - 1) * share)];
  // Heavy letters fill half their box, so the background is taken from just above and below it.
  const rim = [...lumasOfRows(box.y0 - RIM_PX, box.y0), ...lumasOfRows(box.y1, box.y1 + RIM_PX)];
  const background = rim.length > 0 ? median(rim) : at(0.5);
  const [light, dark] = [at(0.97) - background, background - at(0.03)];
  return background < DARK_BACKGROUND && light >= LIGHT_CONTRAST && light >= LIGHT_OVER_DARK * dark;
}

/** Turns pixels into their negative, in place. */
export function invertColors(rgba: Uint8ClampedArray): void {
  for (let k = 0; k < rgba.length; k += 4) for (let c = 0; c < 3; c++) rgba[k + c] = 255 - rgba[k + c];
}

type RegionInk = {
  /** The region's paper colour. */
  paper: [number, number, number];
  /** Everything darker than the paper (1). */
  ink: Uint8Array;
  /** Of that, ruled lines. */
  line: Uint8Array;
};

/** Tells a region's ink from its paper, and ruled lines from letters. */
function regionInk(rgba: Uint8ClampedArray, widthPx: number, heightPx: number, own?: OwnLineBand): RegionInk {
  const count = widthPx * heightPx;
  // The paper is that of the edited lines' own rows: a shaded table row can have white page above it.
  const rowsOf = own ? [Math.max(0, Math.round(own.topPx)), Math.min(heightPx, Math.round(own.bottomPx))] : [0, heightPx];
  const [from, to] = rowsOf[1] > rowsOf[0] ? rowsOf : [0, heightPx];
  const byBrightness = Array.from({ length: (to - from) * widthPx }, (_, i) => from * widthPx + i).sort(
    (a, b) => luma(rgba, b * 4) - luma(rgba, a * 4),
  );
  const light = byBrightness.slice(0, Math.max(1, byBrightness.length >> 1));
  const paper: [number, number, number] = [0, 1, 2].map((channel) =>
    median(light.map((p) => rgba[p * 4 + channel])),
  ) as [number, number, number];
  const paperLuma = 0.299 * paper[0] + 0.587 * paper[1] + 0.114 * paper[2];

  const ink = new Uint8Array(count);
  for (let p = 0; p < count; p++) {
    ink[p] = luma(rgba, p * 4) < paperLuma - INK_LUMA_MARGIN ? 1 : 0;
  }

  // A run is a line, not a letter, when it is much longer than any glyph stroke: horizontal runs
  // longer than 1.5× the region height, vertical runs spanning most of it.
  const line = new Uint8Array(count);
  // Run lengths are judged against the edited area's height, not the taller region around it.
  const refHeightPx = own ? Math.min(heightPx, own.bottomPx - own.topPx + own.lineHeightPx) : heightPx;
  const minHorizontalRun = Math.max(40, refHeightPx * 1.5);
  const minVerticalRun = refHeightPx * 0.8;
  // Levelled by whole pixels, a sloping rule still steps between two rows: they are read as one.
  const rows = own?.levelled ? ink.map((on, p) => on || (ink[p + widthPx] ?? 0)) : ink;
  /**
   * Whether a run is low enough in the edited lines to be an underline. Letters may stand right on
   * one, so there only what hangs below it counts as attached.
   */
  const isUnderText = (y: number) => own !== undefined && y > own.bottomPx - own.lineHeightPx * HEADLINE_CLEAR_BELOW;
  /** Share of columns in [start, end) with ink just beyond the run's thickness, above or below. */
  const attachedShare = (y: number, start: number, end: number): number => {
    const rowIsMostlyInk = (row: number) => {
      let on = 0;
      for (let x = start; x < end; x++) on += rows[row * widthPx + x];
      return on > (end - start) * 0.5;
    };
    let best = 0;
    for (const direction of isUnderText(y) ? [1] : [-1, 1]) {
      let row = y;
      for (let k = 0; k < MAX_LINE_THICKNESS_PX && row + direction >= 0 && row + direction < heightPx && rowIsMostlyInk(row + direction); k++) {
        row += direction;
      }
      const probe = row + direction * 2;
      if (probe < 0 || probe >= heightPx) continue;
      let attached = 0;
      for (let x = start; x < end; x++) attached += rows[probe * widthPx + x];
      best = Math.max(best, attached / (end - start));
    }
    return best;
  };

  /** Whether a run in the upper part of the edited lines has thin stems hanging from it, too few to count as attached. */
  const isHeadline = (y: number, start: number, end: number): boolean => {
    if (!own || y < own.topPx - own.lineHeightPx * HEADLINE_ABOVE || isUnderText(y)) return false;
    let row = y;
    const inkIn = (r: number) => rows.subarray(r * widthPx + start, r * widthPx + end).reduce((sum, on) => sum + on, 0);
    for (let k = 0; k < MAX_LINE_THICKNESS_PX && row + 1 < heightPx && inkIn(row + 1) > (end - start) * 0.5; k++) row++;
    const probe = row + 2;
    if (probe >= heightPx) return false;
    let stems = 0;
    for (let x = start; x < end; x++) if (rows[probe * widthPx + x] && (x === start || !rows[probe * widthPx + x - 1])) stems++;
    return stems >= MIN_STEMS;
  };
  for (let y = 0; y < heightPx; y++) {
    let start = -1;
    for (let x = 0; x <= widthPx; x++) {
      const on = x < widthPx && rows[y * widthPx + x] === 1;
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        // In a narrow region (a short value in a table cell) a rule crosses it from edge to edge.
        const isLong = x - start >= minHorizontalRun || (own !== undefined && x - start === widthPx);
        if (isLong && attachedShare(y, start, x) <= MAX_ATTACHED_SHARE && !isHeadline(y, start, x)) {
          line.fill(1, y * widthPx + start, y * widthPx + x);
          if (own?.levelled) for (let k = start; k < x; k++) if (ink[(y + 1) * widthPx + k]) line[(y + 1) * widthPx + k] = 1;
        }
        start = -1;
      }
    }
  }
  for (let x = 0; x < widthPx; x++) {
    let start = -1;
    for (let y = 0; y <= heightPx; y++) {
      const on = y < heightPx && ink[y * widthPx + x] === 1;
      if (on && start < 0) start = y;
      if (!on && start >= 0) {
        if (y - start >= minVerticalRun) {
          for (let k = start; k < y; k++) line[k * widthPx + x] = 1;
        }
        start = -1;
      }
    }
  }

  return { paper, ink, line };
}

/**
 * The dark ink of the edited lines' letters (1), without ruled lines and neighbouring lines.
 *
 * @param rgba Region pixels, row-major: the lines and about a line's height around them.
 * @param widthPx Region width, in px.
 * @param heightPx Region height, in px.
 * @param own Where the lines are, in region px.
 */
export function lettersOfLine(rgba: Uint8ClampedArray, widthPx: number, heightPx: number, own: OwnLineBand): Uint8Array {
  const { ink, line } = regionInk(rgba, widthPx, heightPx, own);
  return ownLineInk(ink.map((on, p) => (on && !line[p] ? 1 : 0)), widthPx, heightPx, own);
}

/** {@link eraseInkKeepingLines} for ink darker than its paper. */
function eraseDarkInk(rgba: Uint8ClampedArray, widthPx: number, heightPx: number, own?: OwnLineBand): ErasedInk {
  const count = widthPx * heightPx;
  const { paper, ink, line } = regionInk(rgba, widthPx, heightPx, own);
  const text = new Uint8Array(count);
  for (let p = 0; p < count; p++) text[p] = ink[p] && !line[p] ? 1 : 0;
  const mine = own ? ownLineInk(text, widthPx, heightPx, own) : text;
  const erase = grow(mine, widthPx, heightPx, own ? Math.max(HALO_PX, Math.ceil(own.lineHeightPx * OWN_HALO_LINES)) : HALO_PX);
  // Kept ink, and its anti-aliased edge, is never repainted, even inside the halo of erased ink.
  const kept = new Uint8Array(count);
  if (own) for (let p = 0; p < count; p++) kept[p] = text[p] && !mine[p] ? 1 : 0;
  const keptWithEdge = own ? grow(kept, widthPx, heightPx, 1) : kept;
  const hole = new Uint8Array(count);
  // A rule may part two backgrounds (a shaded heading row, the page): only the letters' side counts.
  // Rules are thickened while looking, as levelling or a poor scan leaves small breaks in them.
  const reached = grow(reachedFrom(mine, grow(line, widthPx, heightPx, RULE_BREAK_PX), widthPx, heightPx), widthPx, heightPx, RULE_BREAK_PX);
  const sameSide = reached.map((on, p) => ((on || mine[p]) && !line[p] ? 1 : 0));
  for (let p = 0; p < count; p++) hole[p] = erase[p] && sameSide[p] && !keptWithEdge[p] ? 1 : 0;
  const evened = own ? evenRules(rgba, line, mine, widthPx, heightPx) : [];
  for (const clearance of CLEAR_OF_INK_PX) {
    const nearInk = grow(ink, widthPx, heightPx, clearance);
    const background = nearInk.map((near, p) => (near || erase[p] || !sameSide[p] ? 0 : 1));
    if (!fillFromBackground(rgba, widthPx, heightPx, hole, background)) continue;
    for (const p of evened) hole[p] = 1;
    return { paper, repainted: hole };
  }
  for (let p = 0; p < count; p++) if (hole[p]) rgba.set(paper, p * 4);
  for (const p of evened) hole[p] = 1;
  return { paper, repainted: hole };
}

/**
 * Gives a ruled line its own colour back where erased letters crossed it: its soft edge rows are
 * darker there. Each row of the line takes its median colour in those places.
 *
 * @returns The pixels changed.
 */
function evenRules(rgba: Uint8ClampedArray, line: Uint8Array, mine: Uint8Array, widthPx: number, heightPx: number): number[] {
  const touched = grow(mine, widthPx, heightPx, MAX_LINE_THICKNESS_PX);
  const changed: number[] = [];
  for (let y = 0; y < heightPx; y++) {
    for (let x = 0; x < widthPx; x++) {
      const start = x;
      while (x < widthPx && line[y * widthPx + x]) x++;
      if (x - start < MIN_EVENED_RUN_PX) continue;
      const run = Array.from({ length: x - start }, (_, i) => y * widthPx + start + i);
      const usual = [0, 1, 2].map((channel) => median(run.map((p) => rgba[p * 4 + channel])));
      const usualLuma = 0.299 * usual[0] + 0.587 * usual[1] + 0.114 * usual[2];
      for (const p of run) {
        if (!touched[p] || luma(rgba, p * 4) >= usualLuma - DARKER_THAN_RULE) continue;
        rgba.set(usual, p * 4);
        changed.push(p);
      }
    }
  }
  return changed;
}

/** Pixels (1) that can be reached from those of `start`, step by step, without crossing `wall`. */
function reachedFrom(start: Uint8Array, wall: Uint8Array, widthPx: number, heightPx: number): Uint8Array {
  const reached = new Uint8Array(start.length);
  const queue: number[] = [];
  const visit = (p: number) => {
    if (reached[p] || wall[p]) return;
    reached[p] = 1;
    queue.push(p);
  };
  start.forEach((on, p) => on && visit(p));
  while (queue.length > 0) {
    const p = queue.pop()!;
    const x = p % widthPx;
    if (x > 0) visit(p - 1);
    if (x < widthPx - 1) visit(p + 1);
    if (p >= widthPx) visit(p - widthPx);
    if (p < widthPx * (heightPx - 1)) visit(p + widthPx);
  }
  return reached;
}

/** `mask` grown by `radiusPx` in every direction (a square neighbourhood). */
function grow(mask: Uint8Array, widthPx: number, heightPx: number, radiusPx: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < heightPx; y++) {
    for (let x = 0; x < widthPx; x++) {
      if (!mask[y * widthPx + x]) continue;
      for (let yy = Math.max(0, y - radiusPx); yy <= Math.min(heightPx - 1, y + radiusPx); yy++) {
        out.fill(1, yy * widthPx + Math.max(0, x - radiusPx), yy * widthPx + Math.min(widthPx - 1, x + radiusPx) + 1);
      }
    }
  }
  return out;
}

type Shape = { pixels: number[]; minY: number; maxY: number; minX: number; maxX: number };

/** 8-connected shapes of the set pixels of `mask`. */
function shapesOf(mask: Uint8Array, widthPx: number, heightPx: number): { shapes: Shape[]; label: Int32Array } {
  const label = new Int32Array(mask.length).fill(-1);
  const shapes: Shape[] = [];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || label[start] >= 0) continue;
    const shape: Shape = { pixels: [], minY: heightPx, maxY: -1, minX: widthPx, maxX: -1 };
    label[start] = shapes.length;
    stack.push(start);
    while (stack.length > 0) {
      const p = stack.pop()!;
      shape.pixels.push(p);
      const x = p % widthPx;
      const y = (p - x) / widthPx;
      shape.minY = Math.min(shape.minY, y);
      shape.maxY = Math.max(shape.maxY, y);
      shape.minX = Math.min(shape.minX, x);
      shape.maxX = Math.max(shape.maxX, x);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= widthPx || yy >= heightPx) continue;
          const q = yy * widthPx + xx;
          if (mask[q] && label[q] < 0) {
            label[q] = shapes.length;
            stack.push(q);
          }
        }
      }
    }
    shapes.push(shape);
  }
  return { shapes, label };
}

/**
 * The text ink that belongs to the edited lines. Shapes a line tall are a line's letters (joined
 * by their headline): those centred in the band are the edited lines', others a neighbour's.
 * A shape that reaches well into a neighbouring line too (a matra touching the next line) is cut
 * at its thinnest row between the two. A detached mark (reph, anusvara, halant, a ु or ू) goes
 * with the letters nearest to it above or below; with none nearer to the edited lines, it is kept.
 *
 * @param text Text ink (1) in the region, row-major.
 * @param own Where the edited lines are, in region px.
 */
export function ownLineInk(text: Uint8Array, widthPx: number, heightPx: number, own: OwnLineBand): Uint8Array {
  const { shapes, label } = shapesOf(text, widthPx, heightPx);
  const mine = new Uint8Array(text.length);
  const kind = new Int8Array(shapes.length); // 1 own core, 2 other core, 0 undecided mark
  const core = own.lineHeightPx * CORE_HEIGHT_SHARE;
  const reach = own.lineHeightPx * MERGE_REACH;
  shapes.forEach((shape, i) => {
    if (shape.maxY - shape.minY + 1 < core) return;
    const centre = (shape.minY + shape.maxY) / 2;
    kind[i] = centre >= own.topPx && centre <= own.bottomPx ? 1 : 2;
  });

  // Rows where a joined shape is cut: the thinnest row of all text just above and below the band.
  const rowInk = (y: number) => {
    let n = 0;
    for (let x = 0; x < widthPx; x++) n += text[y * widthPx + x];
    return n;
  };
  const thinnest = (from: number, to: number) => {
    let best = from;
    let least = Infinity;
    const step = from <= to ? 1 : -1;
    for (let y = from; step > 0 ? y <= to : y >= to; y += step) {
      if (y < 0 || y >= heightPx) continue;
      const n = rowInk(y);
      if (n < least) {
        least = n;
        best = y;
      }
    }
    return best;
  };
  const search = own.lineHeightPx * SPLIT_SEARCH;
  const cutTop = thinnest(Math.round(own.topPx), Math.round(own.topPx - search));
  const cutBottom = thinnest(Math.round(own.bottomPx), Math.round(own.bottomPx + search));

  shapes.forEach((shape, i) => {
    if (kind[i] === 0) return;
    const centre = (shape.minY + shape.maxY) / 2;
    // Which rows of the shape are the edited lines': all of an own shape unless it also reaches
    // well into a neighbour; of a neighbour's shape only what reaches well into the band.
    let from = -Infinity;
    let to = Infinity;
    if (kind[i] === 1) {
      if (shape.minY < own.topPx - reach) from = cutTop;
      if (shape.maxY > own.bottomPx + reach) to = cutBottom;
    } else if (centre < own.topPx && shape.maxY > own.topPx + reach) {
      from = cutTop;
      to = cutBottom;
    } else if (centre > own.bottomPx && shape.minY < own.bottomPx - reach) {
      from = cutTop;
      to = cutBottom;
    } else {
      return;
    }
    for (const p of shape.pixels) {
      const y = Math.floor(p / widthPx);
      if (y >= from && y <= to) mine[p] = 1;
    }
  });

  /** Distance from `shape`'s box to the nearest core pixel of each kind within one line, in px. */
  const nearestCores = (shape: Shape): { own: number; other: number } => {
    const r = Math.ceil(own.lineHeightPx);
    let ownDistance = Infinity;
    let otherDistance = Infinity;
    for (let y = Math.max(0, shape.minY - r); y <= Math.min(heightPx - 1, shape.maxY + r); y++) {
      const dy = y < shape.minY ? shape.minY - y : y > shape.maxY ? y - shape.maxY : 0;
      for (let x = Math.max(0, shape.minX - r); x <= Math.min(widthPx - 1, shape.maxX + r); x++) {
        const p = y * widthPx + x;
        if (!text[p] || kind[label[p]] === 0) continue;
        const dx = x < shape.minX ? shape.minX - x : x > shape.maxX ? x - shape.maxX : 0;
        const d = Math.hypot(dx, dy);
        if (mine[p]) ownDistance = Math.min(ownDistance, d);
        else otherDistance = Math.min(otherDistance, d);
      }
    }
    return { own: ownDistance, other: otherDistance };
  };
  shapes.forEach((shape, i) => {
    if (kind[i] !== 0) return;
    const { own: ownDistance, other } = nearestCores(shape);
    // A mark level with the line and near no other line's letters is its own (a colon, a lone "a").
    const centre = (shape.minY + shape.maxY) / 2;
    const level = other === Infinity && centre >= own.topPx && centre <= own.bottomPx;
    // Ties and marks with no letters near them are kept: erasing a neighbour's mark loses text.
    if (level || ownDistance < other) for (const p of shape.pixels) mine[p] = 1;
  });
  return mine;
}
