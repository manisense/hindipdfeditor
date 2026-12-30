/**
 * What a scanned page shows besides its text: logos, photos and drawings, stamps and signatures,
 * and the look of its text (weight and colour). Read from the page's pixels, since a scan is one
 * picture with nothing to tell these apart.
 */
import { invertColors, isLightOnDark } from './inkEraser';
import type { OcrLine } from './model';
import type { PtBox } from './pdfImageRects';
import type { Ruling } from './pdfRulings';
import { fontSizePtOf } from './wordLayout';
import { medianInkRunPx } from './strokeWeight';

/** A page render: RGBA pixels, row by row, at `pxPerPt` px per pt. */
export type PagePixels = { data: Uint8ClampedArray; widthPx: number; heightPx: number; pxPerPt: number };

/** Ink is darker than this (0–255 luma), or coloured. */
const INK_LUMA = 165;
/** A pixel whose channels differ by this much is coloured ink, unless it is nearly white. */
const COLOUR_SPREAD = 45;
const COLOUR_MAX_LUMA = 200;
/** Rulings at least this long (pt) are frames and table lines, not part of a drawing. */
const LONG_RULING_PT = 60;
/** How far around a ruling its ink reaches, in pt. */
const RULING_REACH_PT = 2;
/** Ink is gathered on a grid of this step, in pt; marks this many steps apart are one picture. */
const GRID_PT = 2;
const JOIN_STEPS = 4;
/** Smallest picture, in pt: smaller marks are specks, bullets and stray strokes. */
const MIN_SIDE_PT = 18;
/** Least share of its box a picture's ink covers: thinner is noise spread over the page. */
const MIN_INK_SHARE = 0.015;
/** Boxes covering this share of the page are its background design, not a picture on it. */
const BACKGROUND_SHARE = 0.6;
/** Stamps and pen strokes are this much coloured; photos and drawings are not, or are larger. */
const MARK_COLOUR_SHARE = 0.6;
const MAX_MARK_SIDE_PT = 170;
/** Lines read with this confidence (0–100) are text, not a stamp's or drawing's marks… */
const SURE_TEXT_CONFIDENCE = 80;
/** …as are less sure ones with a few whole words. */
const LIKELY_TEXT_CONFIDENCE = 60;
const WHOLE_WORDS = 2;

/** Whether an OCR line reads as text put on the page rather than marks taken for letters. */
function readsAsText(line: OcrLine): boolean {
  const confidence = line.confidence ?? 100;
  if (confidence >= SURE_TEXT_CONFIDENCE) return true;
  return confidence >= LIKELY_TEXT_CONFIDENCE && (line.text.match(/(?<![\p{L}\p{M}])\p{L}[\p{L}\p{M}]{3,}/gu) ?? []).length >= WHOLE_WORDS;
}

/** Coloured lines with fewer letters and digits than this are pen strokes read as text. */
const MIN_COLOURED_LETTERS = 3;
/** A picture holds at most this much read text per pixel of its own ink… */
const MAX_TEXT_PER_INK = 0.5;
/** …and in a table cell, a photo is at least this large (pt) and this dark. */
const MIN_CELL_PHOTO_PT = 30;
const CELL_PHOTO_INK_SHARE = 0.25;

const lumaAt = (data: Uint8ClampedArray, k: number) => 0.299 * data[k] + 0.587 * data[k + 1] + 0.114 * data[k + 2];

/** Whether the pixel at byte offset `k` is coloured ink (a blue stamp, a red heading). */
export function isColouredInk(data: Uint8ClampedArray, k: number): boolean {
  const spread = Math.max(data[k], data[k + 1], data[k + 2]) - Math.min(data[k], data[k + 1], data[k + 2]);
  return spread >= COLOUR_SPREAD && lumaAt(data, k) < COLOUR_MAX_LUMA;
}

/** A picture on a scan. A `mark` is a stamp or signature, laid over the page and often its text. */
export type ScanPicture = PtBox & { mark: boolean };

export type ScanGraphics = {
  pictures: ScanPicture[];
  /** The lines that are text: those read out of pictures (labels in a drawing, a seal) are left out. */
  lines: OcrLine[];
};

const inside = (box: PtBox, line: OcrLine, slackPt: number) =>
  line.xPt >= box.xPt - slackPt &&
  line.xPt + line.wPt <= box.xPt + box.wPt + slackPt &&
  line.yPt + line.hPt / 2 >= box.yPt &&
  line.yPt + line.hPt / 2 <= box.yPt + box.hPt;

/**
 * Finds the pictures on a scanned page: ink that is neither read text nor a ruled line, gathered
 * into boxes. A drawing inside a frame takes the frame as its box.
 *
 * @param page The page's pixels.
 * @param lines The page's lines, in pt.
 * @param rulings Its ruled lines, in pt.
 * @param frames Boxes drawn around parts of the page, in pt.
 * @param tables Its ruled tables, in pt: their text is read cell by cell, so only a photo counts there.
 */
export function scanGraphics(
  page: PagePixels,
  lines: readonly OcrLine[],
  rulings: readonly Ruling[],
  frames: readonly PtBox[],
  tables: readonly PtBox[] = [],
): ScanGraphics {
  const { data, widthPx, heightPx, pxPerPt } = page;
  // 0 paper, 1 ink, 2 coloured ink, 3 text.
  const ink = new Uint8Array(widthPx * heightPx);
  for (let p = 0; p < ink.length; p++) ink[p] = isColouredInk(data, p * 4) ? 2 : lumaAt(data, p * 4) < INK_LUMA ? 1 : 0;

  const eachPixel = (box: PtBox, visit: (p: number) => void) => {
    const x1 = Math.min(widthPx, Math.ceil((box.xPt + box.wPt) * pxPerPt));
    const y1 = Math.min(heightPx, Math.ceil((box.yPt + box.hPt) * pxPerPt));
    for (let y = Math.max(0, Math.floor(box.yPt * pxPerPt)); y < y1; y++) {
      for (let x = Math.max(0, Math.floor(box.xPt * pxPerPt)); x < x1; x++) visit(y * widthPx + x);
    }
  };
  for (const r of rulings) {
    if (r.to - r.from < LONG_RULING_PT) continue;
    const [along, across] = [r.to - r.from + 2 * RULING_REACH_PT, 2 * RULING_REACH_PT];
    const box = r.horizontal
      ? { xPt: r.from - RULING_REACH_PT, yPt: r.at - RULING_REACH_PT, wPt: along, hPt: across }
      : { xPt: r.at - RULING_REACH_PT, yPt: r.from - RULING_REACH_PT, wPt: across, hPt: along };
    eachPixel(box, (p) => {
      if (ink[p] === 1) ink[p] = 0;
    });
  }
  const penStrokes = new Set<OcrLine>();
  const logoWords = new Set<OcrLine>();
  for (const line of lines) {
    // Read text is not a picture; coloured ink over black text is a stamp on it.
    const pad = line.hPt * 0.25;
    const box = { xPt: line.xPt - pad, yPt: line.yPt - pad, wPt: line.wPt + 2 * pad, hPt: line.hPt + 2 * pad };
    let black = 0;
    let coloured = 0;
    const columns = new Map<number, [number, number]>();
    eachPixel(box, (p) => {
      if (ink[p] !== 1 && ink[p] !== 2) return;
      const column = columns.get(p % widthPx) ?? [0, 0];
      column[ink[p] - 1] += 1;
      columns.set(p % widthPx, column);
      if (ink[p] === 1) black += 1;
      else coloured += 1;
    });
    if (LOGO_WORD.test(line.text) && isTwoToned(columns, black, coloured)) {
      logoWords.add(line);
      continue;
    }
    const textIsColoured = coloured > black;
    if (textIsColoured && (line.text.match(/[\p{L}\p{N}]/gu) ?? []).length < MIN_COLOURED_LETTERS) {
      penStrokes.add(line);
      continue;
    }
    if (textIsColoured && !readsAsText(line)) continue;
    eachPixel(box, (p) => {
      if (ink[p] === 1 || (ink[p] === 2 && textIsColoured)) ink[p] = 3;
    });
  }

  const pageArea = (widthPx * heightPx) / pxPerPt ** 2;
  /** Whether a box holds a drawing or photo, not text OCR missed around some specks. */
  const isPicture = (box: PtBox) => {
    if (box.wPt * box.hPt >= BACKGROUND_SHARE * pageArea) return false;
    let drawn = 0;
    let text = 0;
    eachPixel(box, (p) => {
      if (ink[p] === 3) text += 1;
      else if (ink[p] > 0) drawn += 1;
    });
    if (text > MAX_TEXT_PER_INK * drawn) return false;
    if (!tables.some((table) => contains(table, box))) return true;
    return Math.min(box.wPt, box.hPt) >= MIN_CELL_PHOTO_PT && drawn >= CELL_PHOTO_INK_SHARE * box.wPt * box.hPt * pxPerPt ** 2;
  };
  const found = inkBoxes(ink, widthPx, heightPx, pxPerPt)
    .map((b): ScanPicture => {
      const mark = b.colouredShare >= MARK_COLOUR_SHARE && Math.max(b.wPt, b.hPt) <= MAX_MARK_SIDE_PT;
      return { xPt: b.xPt, yPt: b.yPt, wPt: b.wPt, hPt: b.hPt, mark };
    })
    .filter((picture) => picture.mark || isPicture(picture));

  // A drawing in a frame is the frame with all it holds.
  const framed: ScanPicture[] = [];
  let loose = found;
  for (const frame of [...frames].sort((a, b) => b.wPt * b.hPt - a.wPt * a.hPt)) {
    if (frame.wPt * frame.hPt >= BACKGROUND_SHARE * pageArea || framed.some((f) => contains(f, frame))) continue;
    const held = loose.filter((picture) => !picture.mark && contains(frame, picture));
    if (held.reduce((sum, p) => sum + p.wPt * p.hPt, 0) < 0.2 * frame.wPt * frame.hPt) continue;
    framed.push({ xPt: frame.xPt, yPt: frame.yPt, wPt: frame.wPt, hPt: frame.hPt, mark: false });
    loose = loose.filter((picture) => !contains(frame, picture));
  }
  const pictures = [...framed, ...loose];
  const kept = lines.filter(
    (line) =>
      !penStrokes.has(line) &&
      !pictures.some((picture) =>
        logoWords.has(line) ? overlaps(picture, line) : inside(picture, line, 2) && (!picture.mark || !readsAsText(line)),
      ),
  );
  return { pictures, lines: kept };
}

/**
 * One plain word, give or take marks around it. Printed labels with a handwritten number after them
 * (संख्या:–प.नि.30–11/2026 572) are two-coloured too, but hold digits or punctuation.
 */
const LOGO_WORD = /^[^\p{L}\p{N}]*[\p{L}\p{M}]+[^\p{L}\p{N}]*$/u;
/** Least share of a logo word's ink in each of its two colours. */
const TONE_SHARE = 0.2;
/** Most of a logo word's ink that may lie among the other colour's. */
const MIXED_SHARE = 0.15;

/**
 * Whether one stretch of a word is coloured and the rest black or grey, or the other way round, as
 * a logo's name is. A stamp or signature over a black word mixes the two along it instead.
 *
 * @param columns Black and coloured pixels of each pixel column.
 */
function isTwoToned(columns: ReadonlyMap<number, readonly [number, number]>, black: number, coloured: number): boolean {
  const total = black + coloured;
  if (Math.min(black, coloured) < TONE_SHARE * total) return false;
  // The stretch with the most of one colour over the other: what it leaves of that colour outside
  // and holds of the other inside is mixed in.
  let [best, sum] = [0, 0];
  let [bestBlack, sumBlack] = [0, 0];
  for (const [, [b, c]] of [...columns].sort(([x], [z]) => x - z)) {
    sum = Math.max(0, sum + c - b);
    best = Math.max(best, sum);
    sumBlack = Math.max(0, sumBlack + b - c);
    bestBlack = Math.max(bestBlack, sumBlack);
  }
  return Math.min(coloured - best, black - bestBlack) <= MIXED_SHARE * total;
}

/** Whether two boxes share any area. */
export function overlaps(a: PtBox, b: PtBox): boolean {
  return a.xPt < b.xPt + b.wPt && b.xPt < a.xPt + a.wPt && a.yPt < b.yPt + b.hPt && b.yPt < a.yPt + a.hPt;
}

/** Whether `outer` holds the middle of `inner`. */
function contains(outer: PtBox, inner: PtBox): boolean {
  const x = inner.xPt + inner.wPt / 2;
  const y = inner.yPt + inner.hPt / 2;
  return x >= outer.xPt && x <= outer.xPt + outer.wPt && y >= outer.yPt && y <= outer.yPt + outer.hPt;
}

/** Boxes, in pt, around marks of ink that lie close together, with how much of it is coloured. */
function inkBoxes(ink: Uint8Array, widthPx: number, heightPx: number, pxPerPt: number): (PtBox & { colouredShare: number })[] {
  const step = Math.max(1, Math.round(GRID_PT * pxPerPt));
  const cols = Math.ceil(widthPx / step);
  const rows = Math.ceil(heightPx / step);
  const count = new Uint32Array(cols * rows);
  const coloured = new Uint32Array(cols * rows);
  for (let y = 0; y < heightPx; y++) {
    for (let x = 0; x < widthPx; x++) {
      const value = ink[y * widthPx + x];
      if (value === 0 || value === 3) continue;
      const cell = Math.floor(y / step) * cols + Math.floor(x / step);
      count[cell] += 1;
      if (value === 2) coloured[cell] += 1;
    }
  }
  const seen = new Uint8Array(cols * rows);
  const boxes: (PtBox & { colouredShare: number })[] = [];
  for (let start = 0; start < count.length; start++) {
    if (count[start] === 0 || seen[start]) continue;
    seen[start] = 1;
    const stack = [start];
    let [x0, y0, x1, y1, total, tinted] = [cols, rows, -1, -1, 0, 0];
    while (stack.length > 0) {
      const cell = stack.pop() as number;
      const cx = cell % cols;
      const cy = (cell - cx) / cols;
      x0 = Math.min(x0, cx);
      x1 = Math.max(x1, cx);
      y0 = Math.min(y0, cy);
      y1 = Math.max(y1, cy);
      total += count[cell];
      tinted += coloured[cell];
      for (let ny = Math.max(0, cy - JOIN_STEPS); ny <= Math.min(rows - 1, cy + JOIN_STEPS); ny++) {
        for (let nx = Math.max(0, cx - JOIN_STEPS); nx <= Math.min(cols - 1, cx + JOIN_STEPS); nx++) {
          const next = ny * cols + nx;
          if (count[next] === 0 || seen[next]) continue;
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
    const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
    const box = { xPt: (x0 * step) / pxPerPt, yPt: (y0 * step) / pxPerPt, wPt: (w * step) / pxPerPt, hPt: (h * step) / pxPerPt };
    if (Math.min(box.wPt, box.hPt) < MIN_SIDE_PT || total < MIN_INK_SHARE * w * h * step * step) continue;
    boxes.push({ ...box, colouredShare: tinted / total });
  }
  return boxes;
}

/** Bold strokes are at least this share of the font size thick… */
const BOLD_STEM_EM = 0.125;
/** …and this many times as thick as the page's typical strokes. */
const BOLD_OVER_TYPICAL = 1.25;
/** Lines shorter than this many characters say little about the page's typical strokes. */
const TYPICAL_CHARS = 12;

/**
 * Lines read from a scan with their look: bold where strokes are clearly thicker than the page's
 * typical ones, and their ink colour when it is not black or grey.
 *
 * @param page The page's pixels.
 * @param lines The page's lines, in pt.
 * @param fills Areas that keep their shading, in pt: light text in one keeps its colour, while on
 *   the white of a Word page it could not be seen.
 */
export function withScanLooks(page: PagePixels, lines: readonly OcrLine[], fills: readonly PtBox[] = []): OcrLine[] {
  const measured = lines.map((line) => lineInk(page, line, fills.some((fill) => overlaps(fill, line))));
  const stems = lines
    .flatMap((line, i) => {
      const stem = measured[i].stemEm;
      return stem !== null && line.text.trim().length >= TYPICAL_CHARS ? [{ stem, weight: line.text.trim().length }] : [];
    })
    .sort((a, b) => a.stem - b.stem);
  const half = stems.reduce((sum, s) => sum + s.weight, 0) / 2;
  let seen = 0;
  const typical = stems.find((s) => (seen += s.weight) >= half)?.stem;
  return lines.map((line, i) => {
    if (line.source !== 'ocr' || line.font) return line;
    const { stemEm, color } = measured[i];
    const bold = stemEm !== null && typical !== undefined && stemEm >= BOLD_STEM_EM && stemEm >= BOLD_OVER_TYPICAL * typical;
    if (!bold && !color) return line;
    return { ...line, font: { serif: false, bold, italic: false, ...(color ? { color } : {}) } };
  });
}

/** Share of a light line's box taken as its letters' cores, for their colour. */
const LIGHT_CORE_SHARE = 0.05;

/** A line's stroke thickness, as a share of its font size, and its colour when it has one (or is light, in a fill). */
function lineInk(page: PagePixels, line: OcrLine, inFill: boolean): { stemEm: number | null; color?: string } {
  const { data, widthPx, heightPx, pxPerPt } = page;
  const x0 = Math.max(0, Math.floor(line.xPt * pxPerPt));
  const y0 = Math.max(0, Math.floor(line.yPt * pxPerPt));
  const w = Math.min(widthPx, Math.ceil((line.xPt + line.wPt) * pxPerPt)) - x0;
  const h = Math.min(heightPx, Math.ceil((line.yPt + line.hPt) * pxPerPt)) - y0;
  if (w <= 0 || h <= 0) return { stemEm: null };
  const crop = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) crop.set(data.subarray(((y0 + y) * widthPx + x0) * 4, ((y0 + y) * widthPx + x0 + w) * 4), y * w * 4);
  const isLight = inFill && isLightOnDark(data, widthPx, heightPx, { x0, x1: x0 + w, y0, y1: y0 + h });
  if (isLight) invertColors(crop);
  const stemPx = medianInkRunPx(crop, w, h);
  const stemEm = stemPx === null ? null : stemPx / pxPerPt / fontSizePtOf(line);
  /** Mean colour of the pixels at these offsets, as rrggbb. */
  const colourOf = (offsets: readonly number[], negative: boolean) =>
    [0, 1, 2]
      .map((c) => Math.round(offsets.reduce((sum, k) => sum + crop[k + c], 0) / offsets.length))
      .map((value) => (negative ? 255 - value : value).toString(16).padStart(2, '0'))
      .join('');
  if (isLight) {
    const byLuma = Array.from({ length: w * h }, (_, p) => p * 4).sort((a, b) => lumaAt(crop, a) - lumaAt(crop, b));
    return { stemEm, color: colourOf(byLuma.slice(0, Math.max(1, Math.round(LIGHT_CORE_SHARE * w * h))), true) };
  }
  let dark = 0;
  const tinted: number[] = [];
  for (let k = 0; k < crop.length; k += 4) {
    if (isColouredInk(crop, k)) tinted.push(k);
    else if (lumaAt(crop, k) < INK_LUMA) dark += 1;
  }
  if (tinted.length <= dark) return { stemEm };
  // The darker half of the coloured pixels: letter edges are mixed with paper.
  tinted.sort((a, b) => lumaAt(crop, a) - lumaAt(crop, b));
  return { stemEm, color: colourOf(tinted.slice(0, Math.max(1, tinted.length >> 1)), false) };
}
