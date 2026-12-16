/**
 * Table ruling lines from pdf.js's operator list: thin horizontal and vertical segments drawn as
 * stroked lines or as filled thin rectangles (how Word draws table borders). Curves, clips and
 * large shapes are ignored.
 */

import { IDENTITY, multiply, type Matrix } from './pdfImageRects';

/** The pdf.js operator codes this module reads. */
export type PathOps = {
  save: number;
  restore: number;
  transform: number;
  paintFormXObjectBegin: number;
  paintFormXObjectEnd: number;
  constructPath: number;
  stroke: number;
  closeStroke: number;
  fill: number;
  eoFill: number;
  fillStroke: number;
  eoFillStroke: number;
  closeFillStroke: number;
  closeEOFillStroke: number;
  /** Sets the fill colour (pdf.js gives every device colour as `#rrggbb`); needed for fills only. */
  setFillRGBColor?: number;
};

/** pdf.js's encoding of path commands inside constructPath data (DrawOPS). */
const MOVE_TO = 0;
const LINE_TO = 1;
const CURVE_TO = 2;
const QUAD_TO = 3;
const CLOSE = 4;

/** A ruling segment in PDF user space, in pt: horizontal (y fixed) or vertical (x fixed). */
export type Ruling = { horizontal: boolean; at: number; from: number; to: number };

/** A coloured box in editor space (pt, top-left origin), colour as six lowercase hex digits. */
export type ColorBox = { xPt: number; yPt: number; wPt: number; hPt: number; color: string };

/** A filled rectangle with its colour, in PDF user space (pt); colour as six lowercase hex digits. */
export type PathFill = { x1: number; y1: number; x2: number; y2: number; color: string };

/** Fills this light in every channel are paper, not colour. */
const WHITE_CHANNEL = 0xf5;

/** Thicker than this (pt), a filled rectangle is a shape, not a line. */
const MAX_RULE_THICKNESS_PT = 3;
/** Shorter than this (pt), a segment is a tick or a glyph part, not a ruling. */
const MIN_RULE_LENGTH_PT = 4;

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function rulingFromBox(x1: number, y1: number, x2: number, y2: number): Ruling | null {
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);
  if (h <= MAX_RULE_THICKNESS_PT && w >= MIN_RULE_LENGTH_PT && w > h) {
    return { horizontal: true, at: (y1 + y2) / 2, from: Math.min(x1, x2), to: Math.max(x1, x2) };
  }
  if (w <= MAX_RULE_THICKNESS_PT && h >= MIN_RULE_LENGTH_PT && h > w) {
    return { horizontal: false, at: (x1 + x2) / 2, from: Math.min(y1, y2), to: Math.max(y1, y2) };
  }
  return null;
}

/**
 * One subpath, in user space, and how it was painted. A curved subpath's points include its
 * control points, so they bound it.
 */
type Subpath = { points: [number, number][]; curved: boolean; stroked: boolean; filled: boolean; fill: string };

/** Every straight subpath the page paints (subpaths with curves are skipped), in user space. */
function straightSubpaths(fnArray: readonly number[], argsArray: readonly unknown[], ops: PathOps): Subpath[] {
  return subpathsOf(fnArray, argsArray, ops).filter((subpath) => !subpath.curved);
}

/** Wider or taller than this (pt), a curved shape is a drawing, not a radio button. */
const MAX_CURVED_SYMBOL_PT = 20;

/**
 * Boxes of the small curved shapes the page paints (a radio button drawn as a circle), in PDF user
 * space (pt): x1, y1, x2, y2.
 */
export function curvedShapesFromOperators(fnArray: readonly number[], argsArray: readonly unknown[], ops: PathOps): [number, number, number, number][] {
  return subpathsOf(fnArray, argsArray, ops)
    .filter((subpath) => subpath.curved)
    .map((subpath): [number, number, number, number] => {
      const xs = subpath.points.map(([x]) => x);
      const ys = subpath.points.map(([, y]) => y);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    })
    .filter(([x1, y1, x2, y2]) => x2 - x1 <= MAX_CURVED_SYMBOL_PT && y2 - y1 <= MAX_CURVED_SYMBOL_PT);
}

/** Every subpath the page paints, in user space, with the fill colour current when it was painted. */
function subpathsOf(fnArray: readonly number[], argsArray: readonly unknown[], ops: PathOps): Subpath[] {
  const stroking = new Set([ops.stroke, ops.closeStroke, ops.fillStroke, ops.eoFillStroke, ops.closeFillStroke, ops.closeEOFillStroke]);
  const filling = new Set([ops.fill, ops.eoFill, ops.fillStroke, ops.eoFillStroke, ops.closeFillStroke, ops.closeEOFillStroke]);
  const subpaths: Subpath[] = [];
  type State = { ctm: Matrix; fill: string };
  const stack: State[] = [];
  let state: State = { ctm: IDENTITY, fill: '000000' };
  fnArray.forEach((fn, i) => {
    const args = argsArray[i] as unknown[] | null;
    if (fn === ops.save) stack.push({ ...state });
    else if (fn === ops.restore) state = stack.pop() ?? state;
    else if (fn === ops.transform && args) state = { ...state, ctm: multiply(state.ctm, args.slice(0, 6).map(Number) as Matrix) };
    else if (fn === ops.setFillRGBColor && ops.setFillRGBColor !== undefined) {
      const hex = String(args?.[0] ?? '').replace(/^#/u, '').toLowerCase();
      if (/^[0-9a-f]{6}$/u.test(hex)) state = { ...state, fill: hex };
    } else if (fn === ops.paintFormXObjectBegin) {
      stack.push({ ...state });
      const matrix = args?.[0] as ArrayLike<number> | null | undefined;
      if (matrix && matrix.length >= 6) state = { ...state, ctm: multiply(state.ctm, Array.from(matrix).slice(0, 6) as Matrix) };
    } else if (fn === ops.paintFormXObjectEnd) state = stack.pop() ?? state;
    else if (fn === ops.constructPath && args) {
      const paint = Number(args[0]);
      const data = (args[1] as ArrayLike<unknown> | undefined)?.[0] as ArrayLike<number> | null | undefined;
      if (!data || !(stroking.has(paint) || filling.has(paint))) return;
      const { ctm, fill } = state;
      let points: [number, number][] = [];
      let curved = false;
      const flush = () => {
        if (points.length >= 2) subpaths.push({ points, curved, stroked: stroking.has(paint), filled: filling.has(paint), fill });
        points = [];
        curved = false;
      };
      for (let k = 0; k < data.length; ) {
        const op = data[k];
        if (op === MOVE_TO) {
          flush();
          points.push(apply(ctm, data[k + 1], data[k + 2]));
          k += 3;
        } else if (op === LINE_TO) {
          points.push(apply(ctm, data[k + 1], data[k + 2]));
          k += 3;
        } else if (op === CURVE_TO) {
          curved = true;
          for (let p = 1; p < 7; p += 2) points.push(apply(ctm, data[k + p], data[k + p + 1]));
          k += 7;
        } else if (op === QUAD_TO) {
          curved = true;
          for (let p = 1; p < 5; p += 2) points.push(apply(ctm, data[k + p], data[k + p + 1]));
          k += 5;
        } else if (op === CLOSE) {
          if (points.length > 0) points.push(points[0]);
          k += 1;
        } else break;
      }
      flush();
    }
  });
  return subpaths;
}

/**
 * Every ruling segment the page draws, in PDF user space (pt).
 *
 * @param fnArray pdf.js operator codes.
 * @param argsArray Their arguments; constructPath's are [paint op, [path data], bbox].
 */
export function rulingsFromOperators(fnArray: readonly number[], argsArray: readonly unknown[], ops: PathOps): Ruling[] {
  const rulings: Ruling[] = [];
  for (const { points, stroked, filled } of straightSubpaths(fnArray, argsArray, ops)) {
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    if (filled) {
      const ruling = rulingFromBox(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
      if (ruling) rulings.push(ruling);
    }
    if (stroked) {
      for (let k = 1; k < points.length; k++) {
        const [ax, ay] = points[k - 1];
        const [bx, by] = points[k];
        const ruling = rulingFromBox(ax, ay, bx, by);
        if (ruling && Math.min(Math.abs(bx - ax), Math.abs(by - ay)) < 0.5) rulings.push(ruling);
      }
    }
  }
  return rulings;
}

/**
 * Filled rectangles the page paints in a colour (cell shading, coloured bands), in PDF user space
 * (pt). Lines (see `rulingsFromOperators`), white boxes and shapes that are not upright
 * rectangles are left out.
 *
 * @param fnArray pdf.js operator codes.
 * @param argsArray Their arguments; constructPath's are [paint op, [path data], bbox].
 */
export function fillsFromOperators(fnArray: readonly number[], argsArray: readonly unknown[], ops: PathOps): PathFill[] {
  const fills: PathFill[] = [];
  for (const { points, filled, fill } of straightSubpaths(fnArray, argsArray, ops)) {
    if (!filled) continue;
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    if (x2 - x1 <= MAX_RULE_THICKNESS_PT || y2 - y1 <= MAX_RULE_THICKNESS_PT) continue;
    // Upright rectangles only: every corner on the box.
    const onBox = points.every(([x, y]) => (Math.abs(x - x1) < 0.5 || Math.abs(x - x2) < 0.5) && (Math.abs(y - y1) < 0.5 || Math.abs(y - y2) < 0.5));
    if (!onBox || points.length < 4) continue;
    const channels = [0, 2, 4].map((at) => parseInt(fill.slice(at, at + 2), 16));
    if (channels.every((c) => c >= WHITE_CHANNEL)) continue;
    fills.push({ x1, y1, x2, y2, color: fill });
  }
  return fills;
}

/** What `rulingsInViewport` needs of a pdf.js page viewport. */
type PointMapper = { convertToViewportPoint(x: number, y: number): number[] };

/**
 * Ruling segments moved from PDF user space into editor space (pt, top-left origin). A page's
 * rotation can turn a horizontal ruling vertical.
 *
 * @param rulings Rulings in PDF user space, in pt.
 * @param viewport The page's viewport at scale 1.
 */
export function rulingsInViewport(rulings: readonly Ruling[], viewport: PointMapper): Ruling[] {
  return rulings.map((ruling) => {
    const ends = ruling.horizontal
      ? [viewport.convertToViewportPoint(ruling.from, ruling.at), viewport.convertToViewportPoint(ruling.to, ruling.at)]
      : [viewport.convertToViewportPoint(ruling.at, ruling.from), viewport.convertToViewportPoint(ruling.at, ruling.to)];
    const [[x1, y1], [x2, y2]] = ends;
    const horizontal = Math.abs(y2 - y1) < Math.abs(x2 - x1);
    return horizontal
      ? { horizontal, at: (y1 + y2) / 2, from: Math.min(x1, x2), to: Math.max(x1, x2) }
      : { horizontal, at: (x1 + x2) / 2, from: Math.min(y1, y2), to: Math.max(y1, y2) };
  });
}
