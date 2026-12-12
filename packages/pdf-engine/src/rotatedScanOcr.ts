/**
 * Detects and reads scanned pages whose raster image holds text rotated 90° or 270° inside a
 * page whose PDF `/Rotate` is 0, and maps recognized line boxes back to the page's own
 * coordinates.
 *
 * Normal upright scans keep their 0° OCR reading with zero extra OCR passes. Only when 0° OCR
 * yields no lines or almost no confident words on a non-blank page do we retry at 90° and 270°
 * clockwise and adopt a rotated reading when it is decisively stronger.
 */

import type { OcrLine } from './model';
import type { PtBox } from './pdfImageRects';
import type { RecognizedLine } from './recognizedLine';

/** Clockwise rotation (in degrees) applied to the page image to bring sideways text upright. */
export type OcrRotation = 90 | 270;

/** Minimum line confidence (0–100) for a line to count as confidently read on the 0° pass. */
const MIN_CONFIDENT_LINE_CONF = 45;
/** Minimum sure-word share (0–1) allowing a moderately confident line (≥ 35) to count. */
const MIN_CONFIDENT_SURE_SHARE = 0.45;
const MIN_MODERATE_LINE_CONF = 35;
/** Below this many confident lines AND this many sure words, 0° OCR looks sideways or unreadable. */
const MIN_UPRIGHT_CONFIDENT_LINES = 3;
const MIN_UPRIGHT_SURE_WORDS = 8;
/** Minimum dark-pixel share in the inner page area for a scan to be considered non-blank. */
const MIN_INK_SHARE = 0.002;
/** Minimum score a rotated orientation must reach to beat 0°. */
const MIN_ROTATED_SCORE = 3;
/** Minimum multiplicative improvement over 0° before adopting a rotated orientation. */
const MIN_ROTATED_RATIO = 1.8;
/** Minimum additive improvement over 0° before adopting a rotated orientation. */
const MIN_ROTATED_GAIN = 3;
/** Minimum page area share of an image box that counts as a full-page scan background on OCR pages. */
const MIN_SCAN_BACKGROUND_SHARE = 0.5;

const READABLE_WORD = /[\u0900-\u0963\u0971-\u097F]{2,}|[A-Za-z]{2,}/gu;

function readableWordCount(text: string): number {
  return text.match(READABLE_WORD)?.length ?? 0;
}

/**
 * Scores a set of OCR lines by readable word count weighted by Tesseract confidence and sure-word
 * share. Upright Hindi/English pages score dramatically higher than sideways or upside-down
 * garbage, even when Tesseract emits many low-confidence fragments on sideways text.
 */
export function scoreOcrReading(lines: readonly RecognizedLine[]): number {
  let total = 0;
  for (const line of lines) {
    const words = readableWordCount(line.text);
    if (words === 0) continue;
    const conf = line.confidence ?? 50;
    if (conf <= 15) continue;
    const sure = line.sureWordShare ?? (conf >= 60 ? 0.8 : 0.2);
    total += words * ((conf - 15) / 100) * (0.25 + 0.75 * sure);
  }
  return total;
}

/**
 * True when 0° OCR produced no lines or almost no confident, readable text (suggesting the scan
 * image may be turned 90° or 270°). Returns `false` immediately on normal upright scans so they
 * incur zero extra OCR passes.
 */
export function shouldTryRotatedOcr(lines: readonly RecognizedLine[]): boolean {
  if (lines.length === 0) return true;
  let confidentLines = 0;
  let estimatedSureWords = 0;
  for (const line of lines) {
    const words = readableWordCount(line.text);
    if (words === 0) continue;
    const conf = line.confidence ?? 50;
    const sure = line.sureWordShare ?? (conf >= 60 ? 1 : 0);
    estimatedSureWords += words * sure;
    if (
      conf >= MIN_CONFIDENT_LINE_CONF ||
      (conf >= MIN_MODERATE_LINE_CONF && sure >= MIN_CONFIDENT_SURE_SHARE)
    ) {
      confidentLines += 1;
    }
  }
  return confidentLines < MIN_UPRIGHT_CONFIDENT_LINES && estimatedSureWords < MIN_UPRIGHT_SURE_WORDS;
}

/**
 * True when a rotated orientation's reading is decisively stronger than the 0° baseline.
 * Fails closed so a weak upright scan is never replaced by sideways noise.
 */
export function isBetterOrientation(
  candidate: readonly RecognizedLine[],
  baseline: readonly RecognizedLine[],
): boolean {
  const candidateScore = scoreOcrReading(candidate);
  const baselineScore = scoreOcrReading(baseline);
  return (
    candidateScore >= MIN_ROTATED_SCORE &&
    candidateScore >= baselineScore * MIN_ROTATED_RATIO &&
    candidateScore >= baselineScore + MIN_ROTATED_GAIN
  );
}

/**
 * Fast pixel check: true when the inner 94% of the page image contains enough dark ink pixels to
 * possibly hold text, so truly blank pages never waste time retrying rotated OCR.
 */
export function hasPageInk(rgba: Uint8ClampedArray, width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return false;
  const marginX = Math.floor(width * 0.03);
  const marginY = Math.floor(height * 0.03);
  const step = Math.max(1, Math.floor(Math.min(width, height) / 250));
  const lumas: number[] = [];
  for (let y = marginY; y < height - marginY; y += step * 2) {
    for (let x = marginX; x < width - marginX; x += step * 2) {
      const i = (y * width + x) * 4;
      lumas.push(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
    }
  }
  if (lumas.length === 0) return false;
  lumas.sort((a, b) => a - b);
  const paper = lumas[Math.floor(lumas.length * 0.85)] ?? 255;
  const threshold = Math.min(200, paper - 40);

  let dark = 0;
  let total = 0;
  for (let y = marginY; y < height - marginY; y += step) {
    for (let x = marginX; x < width - marginX; x += step) {
      const i = (y * width + x) * 4;
      const luma = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      if (luma < threshold) dark += 1;
      total += 1;
    }
  }
  return total > 0 && dark / total >= MIN_INK_SHARE;
}

/**
 * Maps a bounding box from an image rotated clockwise by `rotation` back to the original page's
 * pixel coordinates.
 *
 * Forward canvas rotation of `pageWidth × pageHeight` by `rotation` CW:
 * - 90° CW:  `rx = pageHeight - y`, `ry = x`  (rotated canvas is `pageHeight × pageWidth`)
 * - 270° CW: `rx = y`, `ry = pageWidth - x`   (rotated canvas is `pageHeight × pageWidth`)
 */
export function mapRotatedBoxToPage(
  box: { x: number; y: number; width: number; height: number },
  pageWidth: number,
  pageHeight: number,
  rotation: OcrRotation,
): { x: number; y: number; width: number; height: number } {
  let x: number;
  let y: number;
  const width = box.height;
  const height = box.width;
  if (rotation === 90) {
    x = box.y;
    y = pageHeight - box.x - box.width;
  } else {
    x = pageWidth - box.y - box.height;
    y = box.x;
  }
  const clampedX = Math.max(0, Math.min(pageWidth, x));
  const clampedY = Math.max(0, Math.min(pageHeight, y));
  const clampedW = Math.max(1, Math.min(pageWidth - clampedX, width - (clampedX - x)));
  const clampedH = Math.max(1, Math.min(pageHeight - clampedY, height - (clampedY - y)));
  return { x: clampedX, y: clampedY, width: clampedW, height: clampedH };
}

/**
 * Inverse of {@link mapRotatedBoxToPage}, in PDF points: maps a line box stored in original page
 * coordinates back into the upright rotated coordinate frame (`pageHeightPt × pageWidthPt`) so
 * PDF-to-Word paragraph/table layout sees normal horizontal lines and font heights.
 */
export function mapPageBoxToUpright(
  box: PtBox,
  pageWidthPt: number,
  pageHeightPt: number,
  rotation: OcrRotation,
): PtBox {
  if (rotation === 90) {
    return {
      xPt: Math.max(0, pageHeightPt - box.yPt - box.hPt),
      yPt: Math.max(0, box.xPt),
      wPt: box.hPt,
      hPt: box.wPt,
    };
  }
  return {
    xPt: Math.max(0, box.yPt),
    yPt: Math.max(0, pageWidthPt - box.xPt - box.wPt),
    wPt: box.hPt,
    hPt: box.wPt,
  };
}

/**
 * Maps lines recognized on a `rotation`-CW-rotated image back to original page pixel coordinates.
 * Clears `baseline` because a horizontal baseline in rotated space is vertical on the original page.
 */
export function mapRotatedLinesToPage(
  lines: readonly RecognizedLine[],
  pageWidthPx: number,
  pageHeightPx: number,
  rotation: OcrRotation,
): RecognizedLine[] {
  return lines.map((line) => {
    const mapped = mapRotatedBoxToPage(
      { x: line.x, y: line.y, width: line.width, height: line.height },
      pageWidthPx,
      pageHeightPx,
      rotation,
    );
    const { baseline: _dropped, ...rest } = line;
    void _dropped;
    return { ...rest, ...mapped };
  });
}

/** Rotates an HTMLCanvasElement clockwise by 90° or 270° onto a new white-backed canvas. */
export function rotateCanvas(src: HTMLCanvasElement, rotation: OcrRotation): HTMLCanvasElement {
  const dst = document.createElement('canvas');
  dst.width = src.height;
  dst.height = src.width;
  const ctx = dst.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, dst.width, dst.height);
  ctx.translate(dst.width / 2, dst.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return dst;
}

/**
 * A copy of a page image turned back by a small skew so its lines are level (see `pageSkew.ts`),
 * the same size, the uncovered corners white.
 *
 * @param degrees The page's skew, in degrees (positive: lines fall to the right).
 */
export function deskewCanvas(src: HTMLCanvasElement, degrees: number): HTMLCanvasElement {
  const dst = document.createElement('canvas');
  dst.width = src.width;
  dst.height = src.height;
  const ctx = dst.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, dst.width, dst.height);
  ctx.translate(dst.width / 2, dst.height / 2);
  ctx.rotate((-degrees * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return dst;
}

/**
 * Drops picture boxes that represent the scanned page image itself on an OCR'd page. Without this,
 * a scan covering 60–84% of the page (below `MAX_PICTURE_PAGE_SHARE`) becomes a Word picture
 * anchor whose vertical span swallows every OCR text line painted over it.
 */
export function filterScanPictures(
  pictures: readonly PtBox[],
  lines: readonly OcrLine[],
  page: { widthPt: number; heightPt: number },
): PtBox[] {
  if (pictures.length === 0 || lines.length === 0) return [...pictures];
  if (!lines.every((line) => line.source === 'ocr')) return [...pictures];
  const pageArea = page.widthPt * page.heightPt;
  return pictures.filter((pic) => {
    if (pageArea > 0 && (pic.wPt * pic.hPt) / pageArea >= MIN_SCAN_BACKGROUND_SHARE) {
      return false;
    }
    let contained = 0;
    for (const line of lines) {
      const cx = line.xPt + line.wPt / 2;
      const cy = line.yPt + line.hPt / 2;
      if (cx >= pic.xPt && cx <= pic.xPt + pic.wPt && cy >= pic.yPt && cy <= pic.yPt + pic.hPt) {
        contained += 1;
        if (contained >= 2) return false;
      }
    }
    return true;
  });
}
