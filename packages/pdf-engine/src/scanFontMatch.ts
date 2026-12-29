/**
 * The bundled typeface that looks most like a line of a scan. A scan names no font, so each
 * candidate is drawn with the line's own text at the line's own size and compared with its pixels.
 */
import {
  availableWeights,
  cssFontStack,
  loadFontFor,
  type DevanagariFontFamily,
  type MatchedFontFamily,
} from './fontAsset';
import { readImageRegion } from './imageColor';
import type { OcrLine, PageState } from './model';

type Family = DevanagariFontFamily | MatchedFontFamily;
type Face = { family: Family; weight: number; italic: boolean };

export type ScanFace = {
  fontFamily: Family;
  fontWeight: number;
  fontStyle?: 'italic';
  /** Size at which the text is as tall as the original, in pt. */
  fontSizePt: number;
  /** Horizontal scale at which it is as wide (unitless). */
  scaleX: number;
  /** Where the text starts and its baseline, in pt. */
  xPt: number;
  baselineYPt: number;
  /** The letters' colour, `#rrggbb`. */
  color: string;
};

const LATIN_FAMILIES: Family[] = ['Arimo', 'Carlito', 'Tinos', 'Caladea', 'NotoSansDevanagari', 'Hind'];
const HINDI_FAMILIES: Family[] = ['NotoSansDevanagari', 'NotoSerifDevanagari', 'Hind'];
/** Families with a drawn italic; for the others the browser would only slant the letters. */
const ITALIC_FAMILIES = new Set<Family>(['Arimo', 'Carlito', 'Tinos', 'Caladea']);
/** Narrowest and widest a face may be set: condensed headings are about 0.7 of a normal face. */
const MIN_SCALE_X = 0.65;
const MAX_SCALE_X = 1.3;
/** Likeness lost per unit of natural-log scale: an unscaled face wins over an equal, squeezed one. */
const SCALE_PENALTY = 0.15;
/** Likeness lost per unit of natural-log ratio of ink: a bold face carries more ink than a regular one. */
const INK_PENALTY = 0.25;
/** Height letters are compared at, in px: finer detail than this differs between any two fonts. */
const COMPARE_HEIGHT_PX = 28;
/** Likeness (0–1) below which no candidate is close enough to trust. */
const MIN_LIKENESS = 0.5;
/** Fewest letters that show a typeface. */
const MIN_LETTERS = 2;
/** A dark run this many line heights long is a ruled line under the text, not a letter. */
const RULE_LENGTH_LINES = 2.5;
/** Room around the detected box in which its letters are looked for, in line heights. */
const PAD_LINES = 0.12;
/** Pixels this covered (0–1) are inside a stroke, not at its blurred edge. */
const CORE_INK = 0.75;
/** Difference between channels (0–255) from which ink is coloured rather than black or grey. */
const COLOURED = 60;
/** Size candidates are measured at, in px. */
const MEASURE_PX = 200;

export type InkMap = { data: Float32Array; width: number; height: number };

/**
 * How much ink covers each pixel (0 paper – 1 ink), without ruled lines.
 *
 * @param rgba Pixels, row by row.
 * @param widthPx Width, in px.
 * @param heightPx Height, in px.
 */
export function inkMap(rgba: Uint8ClampedArray, widthPx: number, heightPx: number): InkMap {
  const luma = new Float32Array(widthPx * heightPx);
  for (let p = 0; p < luma.length; p++) luma[p] = 0.299 * rgba[p * 4] + 0.587 * rgba[p * 4 + 1] + 0.114 * rgba[p * 4 + 2];
  const sorted = Float32Array.from(luma).sort();
  const paper = sorted[Math.floor(sorted.length * 0.75)] ?? 255;
  const ink = sorted[Math.floor(sorted.length * 0.02)] ?? 0;
  const data = luma.map((value) => Math.min(1, Math.max(0, (paper - value) / Math.max(1, paper - ink))));
  // Compression noise and a pale watermark are not ink.
  for (let p = 0; p < data.length; p++) if (data[p] < 0.25) data[p] = 0;
  for (let y = 0; y < heightPx; y++) {
    let start = 0;
    for (let x = 0; x <= widthPx; x++) {
      if (x < widthPx && data[y * widthPx + x] > 0) continue;
      if (x - start >= RULE_LENGTH_LINES * heightPx) data.fill(0, y * widthPx + start, y * widthPx + x);
      start = x + 1;
    }
  }
  return { data, width: widthPx, height: heightPx };
}

/** The part of an ink map that holds ink, with its offset, or null when it is blank. */
export function trimmedInk(map: InkMap): (InkMap & { x: number; y: number }) | null {
  let [x0, y0, x1, y1] = [map.width, map.height, -1, -1];
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (map.data[y * map.width + x] < 0.5) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) return null;
  const [width, height] = [x1 - x0 + 1, y1 - y0 + 1];
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y++) data.set(map.data.subarray((y0 + y) * map.width + x0, (y0 + y) * map.width + x0 + width), y * width);
  return { data, width, height, x: x0, y: y0 };
}

/**
 * The ink map made smaller by a whole number, each pixel the mean of those it stands for.
 *
 * @param factor How many times smaller (unitless, 1 = unchanged).
 */
export function shrunk(map: InkMap, factor: number): InkMap {
  if (factor <= 1) return map;
  const [width, height] = [Math.ceil(map.width / factor), Math.ceil(map.height / factor)];
  const data = new Float32Array(width * height);
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) data[Math.floor(y / factor) * width + Math.floor(x / factor)] += map.data[y * map.width + x] / factor ** 2;
  }
  return { data, width, height };
}

const inkOf = ({ data }: InkMap) => data.reduce((sum, value) => sum + value, 0);

/** Each pixel averaged with its neighbours, so letters half a pixel apart still match. */
function softened({ data, width, height }: InkMap): Float32Array {
  const out = new Float32Array(data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [xx, yy] = [x + dx, y + dy];
          if (xx >= 0 && yy >= 0 && xx < width && yy < height) sum += data[yy * width + xx] * (dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1);
        }
      }
      out[y * width + x] = sum / 16;
    }
  }
  return out;
}

/** How alike two ink maps of one size are: their correlation, 1 for the same picture. */
export function likeness(a: InkMap, b: InkMap): number {
  const [p, q] = [softened(a), softened(b)];
  const mean = (values: Float32Array) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const [mp, mq] = [mean(p), mean(q)];
  let [pq, pp, qq] = [0, 0, 0];
  for (let i = 0; i < p.length; i++) {
    pq += (p[i] - mp) * (q[i] - mq);
    pp += (p[i] - mp) ** 2;
    qq += (q[i] - mq) ** 2;
  }
  return pp > 0 && qq > 0 ? pq / Math.sqrt(pp * qq) : 0;
}

/**
 * Where each word of a line lies in its ink: the line cut at its widest gaps, or null when it has
 * no such gaps. Original spaces are rarely as wide as ours, so words are compared one by one.
 *
 * @param map The line's trimmed ink.
 * @param count Number of words.
 * @returns First and past-the-last pixel column of each word.
 */
export function wordSpans(map: InkMap, count: number): [number, number][] | null {
  if (count < 2) return [[0, map.width]];
  const gaps: [number, number][] = [];
  let start = -1;
  for (let x = 0; x < map.width; x++) {
    let blank = true;
    for (let y = 0; y < map.height && blank; y++) if (map.data[y * map.width + x] >= 0.5) blank = false;
    if (blank && start < 0) start = x;
    if (!blank && start >= 0) {
      gaps.push([start, x]);
      start = -1;
    }
  }
  if (gaps.length < count - 1) return null;
  const spaces = gaps
    .sort((a, b) => b[1] - b[0] - (a[1] - a[0]))
    .slice(0, count - 1)
    .sort((a, b) => a[0] - b[0]);
  const starts = [0, ...spaces.map(([, end]) => end)];
  const ends = [...spaces.map(([begin]) => begin), map.width];
  return starts.map((from, i) => [from, ends[i]]);
}

type Fit = { face: Face; score: number; sizePx: number; scaleX: number; ascentPx: number; leftPx: number };

/** Draws the text in one face, sized to fill the original's ink box, and scores the likeness. */
async function fitFace(text: string, face: Face, original: InkMap, spans: readonly [number, number][] | null): Promise<Fit | null> {
  const style = face.italic ? 'italic' : undefined;
  await loadFontFor(text, face.family, face.weight, style);
  const canvas = document.createElement('canvas');
  canvas.width = original.width;
  canvas.height = original.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  const font = (px: number) => `${style ?? 'normal'} ${face.weight} ${px}px ${cssFontStack(face.family)}`;
  context.font = font(MEASURE_PX);
  const box = context.measureText(text);
  const tall = box.actualBoundingBoxAscent + box.actualBoundingBoxDescent;
  const wide = box.actualBoundingBoxLeft + box.actualBoundingBoxRight;
  if (!(tall > 0) || !(wide > 0)) return null;
  const sizePx = (MEASURE_PX * original.height) / tall;
  const scaleX = original.width / ((wide * sizePx) / MEASURE_PX);
  if (scaleX < MIN_SCALE_X || scaleX > MAX_SCALE_X) return null;
  const ascentPx = (box.actualBoundingBoxAscent * sizePx) / MEASURE_PX;
  const leftPx = (box.actualBoundingBoxLeft * sizePx * scaleX) / MEASURE_PX;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000000';
  context.font = font(sizePx);
  const pieces = spans ? text.split(/\s+/u).map((word, i) => ({ word, from: spans[i][0], to: spans[i][1] })) : [{ word: text, from: 0, to: original.width }];
  for (const { word, from, to } of pieces) {
    const size = context.measureText(word);
    const wordScale = (to - from) / (size.actualBoundingBoxLeft + size.actualBoundingBoxRight);
    if (!Number.isFinite(wordScale)) return null;
    context.setTransform(wordScale, 0, 0, 1, from + size.actualBoundingBoxLeft * wordScale, ascentPx);
    context.fillText(word, 0, 0);
  }
  const { data: rgba } = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = new Float32Array(original.data.length);
  for (let p = 0; p < data.length; p++) data[p] = 1 - rgba[p * 4] / 255;
  const drawn = { data, width: original.width, height: original.height };
  const score =
    likeness(original, drawn) -
    SCALE_PENALTY * Math.abs(Math.log(scaleX)) -
    INK_PENALTY * Math.abs(Math.log(Math.max(1, inkOf(drawn)) / Math.max(1, inkOf(original))));
  return { face, score, sizePx, scaleX, ascentPx, leftPx };
}

/**
 * The letters' own colour: the middle value of the pixels most covered by ink. A photo or JPEG
 * smears colour out of thin strokes, so coloured text is read from its most vivid third.
 */
export function inkColor(rgba: Uint8ClampedArray, { data }: InkMap): string {
  const vividness = (p: number) => Math.max(rgba[p * 4], rgba[p * 4 + 1], rgba[p * 4 + 2]) - Math.min(rgba[p * 4], rgba[p * 4 + 1], rgba[p * 4 + 2]);
  const inside = [...data.keys()].filter((p) => data[p] >= CORE_INK).sort((a, b) => vividness(b) - vividness(a));
  const coloured = inside.length > 0 && vividness(inside[inside.length >> 1]) >= COLOURED;
  const core = coloured ? inside.slice(0, Math.ceil(inside.length / 3)) : inside;
  const channel = (c: number) => core.map((p) => rgba[p * 4 + c]).sort((a, b) => a - b)[core.length >> 1] ?? 17;
  return `#${[0, 1, 2].map((c) => channel(c).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The face, size, width and place that best redraw a scanned line, or null when the line is too
 * short or nothing bundled looks like it.
 *
 * @param page Page holding the line; its picture is read at its own px per pt.
 * @param line OCR line, in pt.
 */
export async function matchScanFace(page: PageState, line: OcrLine): Promise<ScanFace | null> {
  const text = line.text.trim();
  if ((text.match(/[\p{L}\p{N}]/gu) ?? []).length < MIN_LETTERS) return null;
  const pxPerPt = page.imagePxWidth / page.widthPt;
  const pad = line.hPt * PAD_LINES;
  // Read wide enough to see that a ruled line running on from a label is not one of its letters.
  const beside = (RULE_LENGTH_LINES + 1) * line.hPt;
  const x = Math.max(0, Math.round((line.xPt - beside) * pxPerPt));
  const y = Math.max(0, Math.round((line.yPt - pad) * pxPerPt));
  const region = await readImageRegion(
    page.backgroundImageUri,
    x,
    y,
    Math.min(page.imagePxWidth, Math.round((line.xPt + line.wPt + beside) * pxPerPt)) - x,
    Math.round((line.hPt + 2 * pad) * pxPerPt),
  );
  const ink = inkMap(region.data, region.width, region.height);
  const [from, to] = [(line.xPt - pad) * pxPerPt - x, (line.xPt + line.wPt + pad) * pxPerPt - x];
  for (let p = 0; p < ink.data.length; p++) if (p % ink.width < from || p % ink.width > to) ink.data[p] = 0;
  const letters = trimmedInk(ink);
  if (!letters || letters.width < 8 || letters.height < 6) return null;
  const factor = Math.max(1, Math.round(letters.height / COMPARE_HEIGHT_PX));
  const original = shrunk(letters, factor);

  const hindi = /[\u0900-\u097f]/u.test(text);
  const families = hindi ? HINDI_FAMILIES : LATIN_FAMILIES;
  const faces = families.flatMap((family): Face[] => {
    const weights = availableWeights(family);
    const ends = [...new Set([weights.includes(400) ? 400 : weights[0], weights[weights.length - 1]])];
    return ends.flatMap((weight) => [
      { family, weight, italic: false },
      ...(!hindi && ITALIC_FAMILIES.has(family) ? [{ family, weight, italic: true }] : []),
    ]);
  });
  const spans = wordSpans(letters, text.split(/\s+/u).length)?.map(([from, to]): [number, number] => [from / factor, to / factor]) ?? null;
  const best = async (candidates: Face[]) => {
    const fits = await Promise.all(candidates.map((face) => fitFace(text, face, original, spans)));
    return fits.reduce<Fit | null>((top, fit) => (fit && (!top || fit.score > top.score) ? fit : top), null);
  };
  const first = await best(faces);
  if (!first || first.score < MIN_LIKENESS) return null;
  // The family settled, the weights between regular and bold are tried too.
  const { family, italic } = first.face;
  const fit = italic ? first : ((await best(availableWeights(family).map((weight) => ({ family, weight, italic })))) ?? first);
  return {
    fontFamily: fit.face.family,
    fontWeight: fit.face.weight,
    ...(fit.face.italic ? { fontStyle: 'italic' as const } : {}),
    fontSizePt: (fit.sizePx * factor) / pxPerPt,
    scaleX: Math.round(fit.scaleX * 1000) / 1000,
    xPt: (x + letters.x + fit.leftPx * factor) / pxPerPt,
    baselineYPt: (y + letters.y + fit.ascentPx * factor) / pxPerPt,
    color: inkColor(region.data, ink),
  };
}
