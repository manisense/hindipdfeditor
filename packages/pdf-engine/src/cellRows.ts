/**
 * Rows of text inside one cell of a scanned table, found from its ink. OCR of a whole cell returns
 * its text as one run; reading row by row keeps an address's lines apart and tells where each
 * row sits, so its alignment is kept too.
 */
import type { PtBox } from './pdfImageRects';
import type { ColorBox } from './pdfRulings';
import { isColouredInk, type PagePixels } from './scanGraphics';

/** Ink is this much darker (0–255 luma) than the cell's own background, which may be tinted. */
const INK_CONTRAST = 60;
/** Rows of ink lower than this (pt) are detached marks (matras, dots) of the row next to them. */
const MIN_ROW_PT = 4;
/** A cell whose background is darker than this (0–255 luma) holds light text, if any. */
const DARK_CELL_LUMA = 120;
/** Specks: an ink row or column with fewer pixels than this holds nothing. */
const MIN_INK_PX = 2;
/** A gap this many row heights wide separates pieces of a row (a label and its value). */
const PIECE_GAP_ROWS = 2.5;
/** Dark ink whose channels differ by this much is a stamp's or pen's blue, not black print. */
const STAMP_TINT = 25;
/** Room left around each piece so its edge letters are whole, in pt. */
const PAD_PT = 1.5;

/** The most common pixel in a box, by coarse colour, averaged: its background. */
function backgroundOf(page: PagePixels, x0: number, y0: number, x1: number, y1: number): [number, number, number] {
  const bins = new Map<number, [number, number, number, number]>();
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const k = (y * page.widthPx + x) * 4;
      const [r, g, b] = [page.data[k], page.data[k + 1], page.data[k + 2]];
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bin = bins.get(key) ?? [0, 0, 0, 0];
      bin[0] += r;
      bin[1] += g;
      bin[2] += b;
      bin[3] += 1;
      bins.set(key, bin);
    }
  }
  const top = [...bins.values()].reduce((best, bin) => (bin[3] > best[3] ? bin : best), [255, 255, 255, 1]);
  return [top[0] / top[3], top[1] / top[3], top[2] / top[3]];
}

const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

function pixelBox(page: PagePixels, box: PtBox): [number, number, number, number] {
  return [
    Math.max(0, Math.ceil(box.xPt * page.pxPerPt)),
    Math.max(0, Math.ceil(box.yPt * page.pxPerPt)),
    Math.min(page.widthPx, Math.floor((box.xPt + box.wPt) * page.pxPerPt)),
    Math.min(page.heightPx, Math.floor((box.yPt + box.hPt) * page.pxPerPt)),
  ];
}

/** The pixels of a box, row by row; `negative` turns light text on a dark cell into dark on light, in grey. */
function pixelsOf(page: PagePixels, x0: number, y0: number, w: number, h: number, negative: boolean): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * page.widthPx + x0) * 4;
    data.set(page.data.subarray(from, from + w * 4), y * w * 4);
  }
  if (negative) for (let k = 0; k < data.length; k += 4) data.fill(255 - luma(data[k], data[k + 1], data[k + 2]), k, k + 3);
  return data;
}

/** Stretches of `length` where `on` holds, bridging gaps shorter than `minGap`. */
function stretches(length: number, on: (i: number) => boolean, minGap: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < length; i++) {
    if (!on(i)) continue;
    const last = out[out.length - 1];
    if (last && i - last[1] < minGap) last[1] = i + 1;
    else out.push([i, i + 1]);
  }
  return out;
}

/**
 * The pieces of text in a cell, row by row and left to right; empty for a blank cell.
 *
 * @param page The page's pixels.
 * @param area The cell inside its borders, in pt.
 * @returns Boxes a little larger than each piece's ink, in pt, within the cell.
 */
export function cellPieces(page: PagePixels, area: PtBox): (PtBox & { row: number })[] {
  const [x0, y0, x1, y1] = pixelBox(page, area);
  const [w, h] = [x1 - x0, y1 - y0];
  if (w < 2 || h < 2) return [];
  const back = luma(...backgroundOf(page, x0, y0, x1, y1));
  const onDark = back < DARK_CELL_LUMA;
  const paper = onDark ? 255 - back : back;
  const data = pixelsOf(page, x0, y0, w, h, onDark);
  const dark: number[] = [];
  const tinted: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (luma(data[k], data[k + 1], data[k + 2]) > paper - INK_CONTRAST) continue;
      (isColouredInk(data, k) ? tinted : dark).push(y * w + x);
    }
  }
  // A stamp's coloured ink over black text is not a row of the cell.
  const ink = new Uint8Array(w * h);
  for (const p of dark.length >= tinted.length / 4 && dark.length > 0 ? dark : [...dark, ...tinted]) ink[p] = 1;

  // The dark strokes of a stamp or signature in a cell of black text: most of them are tinted.
  const isStamp = (left: number, right: number, top: number, bottom: number) => {
    if (dark.length < tinted.length / 4) return false;
    let [n, tint] = [0, 0];
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        if (!ink[y * w + x]) continue;
        const k = (y * w + x) * 4;
        n += 1;
        if (Math.max(data[k], data[k + 1], data[k + 2]) - Math.min(data[k], data[k + 1], data[k + 2]) >= STAMP_TINT) tint += 1;
      }
    }
    return tint > n / 2;
  };
  const inRow = (y: number) => {
    let n = 0;
    for (let x = 0; x < w; x++) n += ink[y * w + x];
    return n;
  };
  const rows: [number, number][] = [];
  const minRow = MIN_ROW_PT * page.pxPerPt;
  for (const row of stretches(h, (y) => inRow(y) >= MIN_INK_PX, 1)) {
    const above = rows[rows.length - 1];
    const small = row[1] - row[0] < minRow || (above !== undefined && above[1] - above[0] < minRow);
    if (above && small && row[0] - above[1] < minRow) above[1] = row[1];
    else rows.push([...row]);
  }
  return rows
    .filter(([top, bottom]) => bottom - top >= minRow)
    .flatMap(([top, bottom], row) => {
      const inColumn = (x: number) => {
        for (let y = top; y < bottom; y++) if (ink[y * w + x]) return true;
        return false;
      };
      return stretches(w, inColumn, PIECE_GAP_ROWS * (bottom - top)).filter(([left, right]) => !isStamp(left, right, top, bottom)).map(([left, right]) => {
        const pad = PAD_PT * page.pxPerPt;
        const [px0, py0] = [Math.max(0, left - pad), Math.max(0, top - pad)];
        return {
          row,
          xPt: (x0 + px0) / page.pxPerPt,
          yPt: (y0 + py0) / page.pxPerPt,
          wPt: (Math.min(w, right + pad) - px0) / page.pxPerPt,
          hPt: (Math.min(h, bottom + pad) - py0) / page.pxPerPt,
        };
      });
    });
}

/** Rows of text are this many times the page's usual line height; other ink is a drawing or specks. */
const MIN_ROW_HEIGHTS = 0.6;
const MAX_ROW_HEIGHTS = 2;

/**
 * Rows of text the page's OCR passed over: ink of a line's height in the gaps between the lines
 * it did read, or below the last of them (a page number).
 *
 * @param page The page's pixels.
 * @param lines The lines read, in pt.
 * @param taken Tables and pictures, in pt, whose ink is accounted for.
 * @param cover Areas whose ink is not text, in pt: ruled lines, stamps and signatures.
 * @returns Boxes to read, in pt, top to bottom.
 */
export function missedRows(page: PagePixels, lines: readonly PtBox[], taken: readonly PtBox[], cover: readonly PtBox[] = []): PtBox[] {
  if (lines.length === 0) return [];
  const usual = lines.map((line) => line.hPt).sort((a, b) => a - b)[lines.length >> 1];
  const left = Math.min(...lines.map((line) => line.xPt)) - usual;
  const right = Math.max(...lines.map((line) => line.xPt + line.wPt)) + usual;
  const gaps: PtBox[] = [];
  let bottom: number | null = null;
  for (const box of [...lines, ...taken].sort((a, b) => a.yPt - b.yPt)) {
    if (bottom !== null && box.yPt - bottom >= usual) gaps.push({ xPt: left, yPt: bottom + 1, wPt: right - left, hPt: box.yPt - bottom - 2 });
    bottom = Math.max(bottom ?? 0, box.yPt + box.hPt);
  }
  const pageEnd = page.heightPx / page.pxPerPt;
  if (bottom !== null && pageEnd - bottom >= 2 * usual) gaps.push({ xPt: left, yPt: bottom + 1, wPt: right - left, hPt: pageEnd - bottom - 1 });
  const bare = { ...page, data: page.data.slice() };
  for (const box of cover) {
    const [x0, y0, x1, y1] = pixelBox(page, box);
    for (let y = y0; y < y1; y++) bare.data.fill(255, (y * page.widthPx + x0) * 4, (y * page.widthPx + Math.max(x0, x1)) * 4);
  }
  return gaps
    .flatMap((gap) => cellPieces(bare, gap))
    .filter((piece) => {
      const height = piece.hPt - 2 * PAD_PT;
      return height >= MIN_ROW_HEIGHTS * usual && height <= MAX_ROW_HEIGHTS * usual && piece.wPt >= 2 * usual;
    })
    // The ink itself, as the page's OCR boxes its lines.
    .map(({ xPt, yPt, wPt, hPt }) => ({ xPt: xPt + PAD_PT, yPt: yPt + PAD_PT, wPt: wPt - 2 * PAD_PT, hPt: hPt - 2 * PAD_PT }));
}

/** A cell this much darker or more tinted (0–255, summed over channels) than white paper is shaded. */
const SHADE_DIFFERENCE = 36;

/**
 * Backgrounds of a scan's shaded cells, as filled boxes. The page's own paper, often not quite
 * white, does not count as shading.
 *
 * @param page The page's pixels.
 * @param cells Cells, in pt.
 */
export function cellFills(page: PagePixels, cells: readonly PtBox[]): ColorBox[] {
  const paper = backgroundOf(page, 0, 0, page.widthPx, page.heightPx);
  return cells.flatMap((cell) => {
    const [x0, y0, x1, y1] = pixelBox(page, { xPt: cell.xPt + 2, yPt: cell.yPt + 2, wPt: cell.wPt - 4, hPt: cell.hPt - 4 });
    if (x1 - x0 < 4 || y1 - y0 < 4) return [];
    const back = backgroundOf(page, x0, y0, x1, y1);
    const difference = back.reduce((sum, value, c) => sum + Math.max(0, paper[c] - value), 0);
    if (difference < SHADE_DIFFERENCE) return [];
    const { xPt, yPt, wPt, hPt } = cell;
    return [{ xPt, yPt, wPt, hPt, color: back.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('') }];
  });
}
