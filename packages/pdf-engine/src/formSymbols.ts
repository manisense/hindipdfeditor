/**
 * Radio buttons and tick boxes that a PDF draws as small pictures beside their labels (forms
 * printed from Word or a browser). PDF to Word writes each as a character (○ ◉ ☐ ☑) in its line,
 * so the choice the form shows survives as text the reader can change.
 */
import type { PtBox } from './pdfImageRects';

/** A symbol is this tall (pt): a 4 pt bullet-sized box up to a 20 pt tick box. */
const MIN_SYMBOL_PT = 4;
const MAX_SYMBOL_PT = 20;
/** A symbol is about square: width over height within these bounds. */
const MIN_SYMBOL_ASPECT = 0.7;
const MAX_SYMBOL_ASPECT = 1.4;
/** A symbol sits within this many of its heights of its label's text. */
const LABEL_GAP_HEIGHTS = 2;

/** Pieces of the span from `from` to `to` (pt) that no text run covers. */
function uncovered(from: number, to: number, runs: readonly PtBox[]): [number, number][] {
  let pieces: [number, number][] = [[from, to]];
  for (const run of runs) {
    pieces = pieces.flatMap(([a, b]): [number, number][] => {
      const left = Math.max(a, run.xPt);
      const right = Math.min(b, run.xPt + run.wPt);
      if (left >= right) return [[a, b]];
      return [
        [a, left],
        [right, b],
      ].filter(([x1, x2]) => x2 - x1 > 0.5) as [number, number][];
    });
  }
  return pieces;
}

/**
 * Where a form may draw a radio button or a tick box: the parts of small pictures on a line of text
 * that no text covers, about square and beside that text. A picture of a button and its label
 * gives the button's part. The same box painted twice counts once.
 *
 * @param images Picture and small-shape boxes in editor space, in pt.
 * @param text The page's text runs, in pt.
 */
export function symbolCandidates(images: readonly PtBox[], text: readonly PtBox[]): PtBox[] {
  const out: PtBox[] = [];
  for (const image of images) {
    if (image.hPt < MIN_SYMBOL_PT || image.hPt > MAX_SYMBOL_PT) continue;
    const middle = image.yPt + image.hPt / 2;
    const onLine = text.filter((run) => middle >= run.yPt && middle <= run.yPt + run.hPt);
    for (const [x1, x2] of uncovered(image.xPt, image.xPt + image.wPt, onLine)) {
      const box = { xPt: x1, yPt: image.yPt, wPt: x2 - x1, hPt: image.hPt };
      const aspect = box.wPt / box.hPt;
      if (aspect < MIN_SYMBOL_ASPECT || aspect > MAX_SYMBOL_ASPECT) continue;
      const near = onLine.some(
        (run) => Math.max(run.xPt - (box.xPt + box.wPt), box.xPt - (run.xPt + run.wPt)) < LABEL_GAP_HEIGHTS * box.hPt,
      );
      const seen = out.some((o) => Math.abs(o.xPt - box.xPt) < 0.5 && Math.abs(o.yPt - box.yPt) < 0.5);
      if (near && !seen) out.push(box);
    }
  }
  return out;
}

/** Radio buttons and tick boxes, as text. */
export const RADIO_OFF = '○';
export const RADIO_ON = '◉';
export const BOX_OFF = '☐';
export const BOX_ON = '☑';

/** A pixel this dark (0–255 luminance) is ink. */
const INK_LUMINANCE = 160;
/** Less ink than this share of the picture is not a drawn symbol. */
const MIN_INK = 0.04;
/** Ink on this share of a band (the ring, the corners, the centre) marks it as drawn. */
const DRAWN = 0.2;
/** Corners of a round button hold less ink than this share. */
const EMPTY = 0.08;
/** Ink on this share of the centre marks a button as chosen; a tick crosses less of it. */
const DOT = 0.45;
const TICK = 0.12;
/** A box's sides are this share of its size; each is drawn when this share of it is ink. */
const SIDE_SHARE = 0.12;
const SIDE_DRAWN = 0.6;
/** Ink on this share of a band marks it solid. */
const SOLID = 0.7;

/**
 * Which symbol a small picture shows, from its pixels: a ring drawn all round with empty corners
 * is a radio button, an outline with all four sides drawn a tick box; ink in the middle marks it chosen. Anything else (a logo, a bullet,
 * a blank) is null.
 *
 * @param rgba The picture's pixels, RGBA, over white.
 * @param width Picture width, in px.
 * @param height Picture height, in px.
 */
export function symbolOfPixels(rgba: ArrayLike<number>, width: number, height: number): string | null {
  const isInk = (x: number, y: number) => {
    const i = 4 * (y * width + x);
    return 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2] < INK_LUMINANCE;
  };
  // The symbol is read within its ink's box, so padding around it does not matter.
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isInk(x, y)) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  const inkWidth = right - left + 1;
  const inkHeight = bottom - top + 1;
  if (right < 0 || inkWidth < 4 || inkHeight < 4 || inkWidth / inkHeight < MIN_SYMBOL_ASPECT || inkWidth / inkHeight > MAX_SYMBOL_ASPECT) return null;
  const radius = Math.min(inkWidth, inkHeight) / 2;
  const cx = left + inkWidth / 2;
  const cy = top + inkHeight / 2;
  const bands = { gap: [0, 0], corner: [0, 0], centre: [0, 0], all: [0, 0] };
  // The ring by quarter, and the outline's four sides (top, right, bottom, left).
  const ring = [
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
  ];
  const sides = [
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
  ];
  const count = (band: number[], ink: number) => {
    band[0] += ink;
    band[1] += 1;
  };
  const edge = Math.max(1, Math.round(SIDE_SHARE * Math.min(inkWidth, inkHeight)));
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const ink = isInk(x, y) ? 1 : 0;
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const distance = Math.hypot(dx, dy) / radius;
      count(bands.all, ink);
      if (distance < 0.35) count(bands.centre, ink);
      else if (distance >= 0.5 && distance < 0.65) count(bands.gap, ink);
      else if (distance >= 0.7 && distance <= 1) count(ring[(dx >= 0 ? 0 : 1) + (dy >= 0 ? 2 : 0)], ink);
      else if (distance > 1.2) count(bands.corner, ink);
      if (y < top + edge) count(sides[0], ink);
      if (x > right - edge) count(sides[1], ink);
      if (y > bottom - edge) count(sides[2], ink);
      if (x < left + edge) count(sides[3], ink);
    }
  }
  const share = ([ink, total]: number[]) => (total > 0 ? ink / total : 0);
  if (share(bands.all) < MIN_INK) return null;
  const centre = share(bands.centre);
  if (share(bands.corner) < EMPTY) {
    if (ring.some((quarter) => share(quarter) < DRAWN)) return null;
    // A chosen button's dot stands clear of its ring; a solid disc is a bullet.
    if (centre >= DOT) return share(bands.gap) < SOLID ? RADIO_ON : null;
    return centre < TICK ? RADIO_OFF : null;
  }
  // A tick crosses part of a box's middle; a box solid in the middle is a bullet.
  if (sides.every((side) => share(side) >= SIDE_DRAWN)) return centre >= SOLID ? null : centre >= TICK ? BOX_ON : BOX_OFF;
  return null;
}
