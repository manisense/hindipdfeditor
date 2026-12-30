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
import { invertColors, isLightOnDark, lettersOfLine } from './inkEraser';
import type { OcrLine, PageState } from './model';
import { levelled } from './pageTilt';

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
  /** Where the text starts and its baseline, in pt; the baseline of a sloping line is that at the middle of its box. */
  xPt: number;
  baselineYPt: number;
};

export type ScanLook = {
  /** Left edge and width of the line's ink, in pt, with letters its detected box cut off. */
  xPt: number;
  wPt: number;
  /** The letters' colour, `#rrggbb`. */
  color: string;
  /** The bundled face that redraws the line best; null when the line is too short or none is close. */
  face: ScanFace | null;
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
/** How far around the detected box the picture is read, in line heights: enough to see neighbouring lines and rules whole. */
const AROUND_LINES = 2;
const BESIDE_LINES = 3.5;
/** Widest gap between letters of one word, in line heights… */
const LETTER_GAP_LINES = 0.15;
/** …and the most of a word looked for outside the box. */
const CUT_LETTERS_LINES = 1.5;
/** Pixels this covered (0–1) are inside a stroke, not at its blurred edge. */
const CORE_INK = 0.75;
/** Difference between channels (0–255) from which ink is coloured rather than black or grey. */
const COLOURED = 60;
/** Size candidates are measured at, in px. */
const MEASURE_PX = 200;

export type InkMap = { data: Float32Array; width: number; height: number };

/**
 * How much ink covers each pixel (0 paper – 1 ink) of the letters given, and nothing elsewhere.
 *
 * @param rgba Pixels, row by row; the letters darker than their paper.
 * @param widthPx Width, in px.
 * @param heightPx Height, in px.
 * @param letters The letters' pixels (1).
 */
export function inkMap(rgba: Uint8ClampedArray, widthPx: number, heightPx: number, letters: Uint8Array): InkMap {
  const lumaOf = (p: number) => 0.299 * rgba[p * 4] + 0.587 * rgba[p * 4 + 1] + 0.114 * rgba[p * 4 + 2];
  // Paper is what lies between the letters: further out may be another band or the page itself.
  let [x0, y0, x1, y1] = [widthPx, heightPx, -1, -1];
  letters.forEach((letter, p) => {
    if (!letter) return;
    const [x, y] = [p % widthPx, Math.floor(p / widthPx)];
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  });
  const [on, off]: [number[], number[]] = [[], []];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) (letters[y * widthPx + x] ? on : off).push(lumaOf(y * widthPx + x));
  const paper = off.sort((a, b) => a - b)[off.length >> 1] ?? 255;
  const ink = on.sort((a, b) => a - b)[Math.floor(on.length * 0.1)] ?? 0;
  const data = Float32Array.from(letters, (letter, p) => (letter ? Math.min(1, Math.max(0, (paper - lumaOf(p)) / Math.max(1, paper - ink))) : 0));
  return { data, width: widthPx, height: heightPx };
}

/**
 * First and past-the-last column of a line's ink, carried on past its detected box to the end of
 * the word: OCR sometimes boxes a line without its first or last letter.
 *
 * @param map The line's ink.
 * @param from Left edge of its box, in px.
 * @param to Right edge of its box, in px.
 * @param lineHeightPx Height of the box, in px.
 */
export function inkColumns(map: InkMap, from: number, to: number, lineHeightPx: number): [number, number] {
  const inked = (x: number) => {
    for (let y = 0; y < map.height; y++) if (map.data[y * map.width + x] >= 0.5) return true;
    return false;
  };
  const carriedOn = (start: number, step: 1 | -1) => {
    let end = start;
    const furthest = start + step * CUT_LETTERS_LINES * lineHeightPx;
    for (let x = start; x >= 0 && x < map.width && Math.abs(x - end) - 1 <= LETTER_GAP_LINES * lineHeightPx && (furthest - x) * step >= 0; x += step) {
      if (inked(x)) end = x;
    }
    return end;
  };
  return [carriedOn(Math.max(0, Math.round(from)), -1), carriedOn(Math.min(map.width - 1, Math.round(to)), 1) + 1];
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

type Fit = { face: Face; score: number; inkGap: number; sizePx: number; scaleX: number; ascentPx: number; leftPx: number };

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
  const inkGap = Math.abs(Math.log(Math.max(1, inkOf(drawn)) / Math.max(1, inkOf(original))));
  const score = likeness(original, drawn) - SCALE_PENALTY * Math.abs(Math.log(scaleX)) - INK_PENALTY * inkGap;
  return { face, score, inkGap, sizePx, scaleX, ascentPx, leftPx };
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
 * How a scanned line looks: where its ink is, its colour and the face that best redraws it. Null
 * when its box holds no letters.
 *
 * @param page Page holding the line; its picture is read at its own px per pt.
 * @param line OCR line, in pt.
 */
export async function scanLook(page: PageState, line: OcrLine): Promise<ScanLook | null> {
  const pxPerPt = page.imagePxWidth / page.widthPt;
  const beside = BESIDE_LINES * line.hPt;
  const slope = line.slope ?? 0;
  const around = AROUND_LINES * line.hPt + Math.abs(slope) * (line.wPt / 2 + beside);
  const x = Math.max(0, Math.round((line.xPt - beside) * pxPerPt));
  const y = Math.max(0, Math.round((line.yPt - around) * pxPerPt));
  const region = await readImageRegion(
    page.backgroundImageUri,
    x,
    y,
    Math.min(page.imagePxWidth, Math.round((line.xPt + line.wPt + beside) * pxPerPt)) - x,
    Math.min(page.imagePxHeight, Math.round((line.yPt + line.hPt + around) * pxPerPt)) - y,
  );
  const { width, height } = region;
  const box = {
    x0: line.xPt * pxPerPt - x,
    x1: (line.xPt + line.wPt) * pxPerPt - x,
    y0: line.yPt * pxPerPt - y,
    y1: (line.yPt + line.hPt) * pxPerPt - y,
  };
  // Light letters on a dark band are measured in the negative.
  const colours = slope ? levelled(region.data, width, height, { slope, xPx: (box.x0 + box.x1) / 2 }) : region.data;
  const pixels = colours.slice();
  if (isLightOnDark(pixels, width, height, box)) invertColors(pixels);
  const lineHeightPx = line.hPt * pxPerPt;
  const ink = inkMap(pixels, width, height, lettersOfLine(pixels, width, height, { topPx: box.y0, bottomPx: box.y1, lineHeightPx, levelled: slope !== 0 }));
  const [from, to] = inkColumns(ink, box.x0, box.x1, lineHeightPx);
  for (let p = 0; p < ink.data.length; p++) if (p % width < from || p % width >= to) ink.data[p] = 0;
  const letters = trimmedInk(ink);
  if (!letters) return null;
  const left = Math.min(line.xPt, (x + letters.x) / pxPerPt);
  return {
    xPt: left,
    wPt: Math.max(line.xPt + line.wPt, (x + letters.x + letters.width) / pxPerPt) - left,
    color: inkColor(colours, ink),
    face: await matchedScanFace(line.text.trim(), letters, { xPx: x, yPx: y, pxPerPt }),
  };
}

/**
 * The bundled face, size, width and place that best redraw a line's ink, or null.
 *
 * @param text The line's text.
 * @param letters Its ink, with its offset in the region read.
 * @param region Where the region starts on the page picture, in px, and the picture's px per pt.
 */
async function matchedScanFace(
  text: string,
  letters: InkMap & { x: number; y: number },
  region: { xPx: number; yPx: number; pxPerPt: number },
): Promise<ScanFace | null> {
  if ((text.match(/[\p{L}\p{N}]/gu) ?? []).length < MIN_LETTERS || letters.width < 8 || letters.height < 6) return null;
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
  const fitsOf = async (candidates: Face[], words = spans) =>
    (await Promise.all(candidates.map((face) => fitFace(text, face, original, words)))).filter((fit): fit is Fit => fit !== null);
  const bestOf = (fits: Fit[]) => fits.sort((a, b) => b.score - a.score)[0];
  let [first, wordsAt] = [bestOf(await fitsOf(faces)), spans];
  if (spans && first && first.score < MIN_LIKENESS) {
    // The widest gaps were not the spaces (wide-set letters, "3."): the line is compared whole.
    [first, wordsAt] = [bestOf(await fitsOf(faces, null)), null];
  }
  if (!first || first.score < MIN_LIKENESS) return null;
  // The family settled, its weight is the one with as much ink as the original: letters of a font
  // that is not bundled can line up better with a bold face than with the regular one they are.
  const { family, italic } = first.face;
  const weights = italic ? [first] : await fitsOf(availableWeights(family).map((weight) => ({ family, weight, italic })), wordsAt);
  const [fit = first] = weights.sort((a, b) => a.inkGap - b.inkGap);
  return {
    fontFamily: fit.face.family,
    fontWeight: fit.face.weight,
    ...(fit.face.italic ? { fontStyle: 'italic' as const } : {}),
    fontSizePt: (fit.sizePx * factor) / region.pxPerPt,
    scaleX: Math.round(fit.scaleX * 1000) / 1000,
    xPt: (region.xPx + letters.x + fit.leftPx * factor) / region.pxPerPt,
    baselineYPt: (region.yPx + letters.y + fit.ascentPx * factor) / region.pxPerPt,
  };
}
