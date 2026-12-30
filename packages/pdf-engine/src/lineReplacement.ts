import { ptSizeToImagePx, ptToImagePx } from './coordinateMath';
import { fitFontSizeToLineWidth, fitToOriginalWidth, textGeometryForDetectedLine } from './detectedLineTextGeometry';
import {
  availableWeights,
  baselineOffsetRatio,
  cssFontStack,
  loadFontFor,
  measureTextWidthPt,
  type EditFontFamily,
} from './fontAsset';
import { replacementFontFor } from './fontMatch';
import { readImageRegion } from './imageColor';
import { sampleTextColor } from './pdfToImages';
import { scanLook, type ScanFace, type ScanLook } from './scanFontMatch';
import { closestWeight, fauxBoldWeight, medianInkRunPx, type WeightSample } from './strokeWeight';
import type { OcrLine, PageState } from './model';
import { cssWeight, type FontWeight } from './fontWeight';

/** Editable width as a multiple of the detected line width, so a slightly longer edit does not wrap. */
const EDIT_TEXT_WIDTH_SLACK_RATIO = 1.25;
/** Extra height above a detected line covered by its mask, for matras above the headline. */
const MASK_PAD_TOP_RATIO = 0.35;
/** Largest share by which unchanged replacement text is shrunk to fit the original width. */
const MAX_FIT_SHRINK = 0.12;

export type LineReplacement = {
  /** Area that the replacement clears, in pt (editor space). */
  rect: { xPt: number; yPt: number; wPt: number; hPt: number };
  /** Text box geometry and style, in pt, matching the original line. */
  text: {
    xPt: number;
    yPt: number;
    fontSizePt: number;
    widthPt: number;
    color: string;
    fontFamily: EditFontFamily;
    fontWeight: FontWeight;
    fontStyle?: 'italic';
    /** Faux-bold stroke of the original, as a share of the font size. */
    strokeEm?: number;
    /** Horizontal scale matching the original's width (unitless). */
    scaleX?: number;
    /** Slope of the original on a page scanned askew (rise over run). */
    slope?: number;
  };
};

/** Longest stretch of a line rendered per candidate weight; enough strokes to judge. */
const WEIGHT_SAMPLE_CHARS = 60;

/** Median stroke width of `text` drawn black on white at `fontPx`, in px, or null. */
async function renderedStemPx(
  text: string,
  family: string,
  weight: number,
  fontStyle: 'italic' | undefined,
  fontPx: number,
): Promise<number | null> {
  await loadFontFor(text, family, weight, fontStyle);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(measureTextWidthPt(text, family, weight, fontPx) + fontPx);
  canvas.height = Math.ceil(fontPx * 2);
  const context = canvas.getContext('2d');
  if (!context || canvas.width < 2) return null;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000000';
  context.textBaseline = 'middle';
  context.font = `${fontStyle ?? 'normal'} ${weight} ${fontPx}px ${cssFontStack(family)}`;
  context.fillText(text, fontPx / 2, canvas.height / 2);
  return medianInkRunPx(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
}

/**
 * The weight, among those the replacement family offers, whose strokes best match the original
 * line on the page image, and for a faux-bold original (`strokeEm`) the stroke to repaint it with
 * (see {@link fauxBoldWeight}). Keeps `fallback` and the PDF's stroke when the line cannot be
 * measured, or when the family matches the original's (then the PDF's stroke is exact).
 *
 * @param fontSizePt Size the replacement will be drawn at, in pt.
 * @param strokeEm Faux-bold stroke of the original, as a share of the font size.
 */
async function matchedFace(
  page: PageState,
  line: OcrLine,
  family: string,
  fontStyle: 'italic' | undefined,
  fontSizePt: number,
  fallback: FontWeight,
  strokeEm: number | undefined,
): Promise<{ fontWeight: FontWeight; strokeEm?: number }> {
  const unmeasured = { fontWeight: fallback, ...(strokeEm ? { strokeEm } : {}) };
  // With the original face itself or a metric match, the PDF's own stroke is exact; measuring the
  // page image (2 px per pt) would only add rounding.
  if (strokeEm && line.font?.match) return unmeasured;
  try {
    const pxPerPt = page.imagePxWidth / page.widthPt;
    const band = await readImageRegion(
      page.backgroundImageUri,
      line.xPt * pxPerPt,
      line.yPt * pxPerPt,
      line.wPt * pxPerPt,
      line.hPt * pxPerPt,
    );
    const originalStem = medianInkRunPx(band.data, band.width, band.height);
    if (originalStem === null) return unmeasured;
    const sample = line.text.slice(0, WEIGHT_SAMPLE_CHARS);
    const fontPx = fontSizePt * pxPerPt;
    const samples: WeightSample[] = [];
    for (const weight of availableWeights(family)) {
      const stemPx = await renderedStemPx(sample, family, weight, fontStyle, fontPx);
      if (stemPx !== null) samples.push({ weight, stemPx });
    }
    if (strokeEm) {
      const face = fauxBoldWeight(originalStem, samples, strokeEm * fontPx);
      if (!face) return unmeasured;
      return { fontWeight: face.weight, ...(face.strokePx > 0 ? { strokeEm: face.strokePx / fontPx } : {}) };
    }
    const weight = closestWeight(originalStem, samples, cssWeight(fallback));
    return { fontWeight: weight === cssWeight(fallback) ? fallback : weight };
  } catch (error) {
    console.warn('Stroke weight matching failed; keeping the detected weight', error);
    return unmeasured;
  }
}

/** Ink colour of a line on the page image, or near black when it cannot be read. */
async function lineColor(page: PageState, line: OcrLine): Promise<string> {
  const { x, y } = ptToImagePx(line.xPt, line.yPt, page.imagePxWidth, page.widthPt);
  const { wPx, hPx } = ptSizeToImagePx(line.wPt, line.hPt, page.imagePxWidth, page.widthPt);
  try {
    return await sampleTextColor(page.backgroundImageUri, Math.round(x), Math.round(y), Math.round(wPx), Math.round(hPx));
  } catch (error) {
    console.warn('sampleTextColor failed, falling back to black', error);
    return '#111111';
  }
}

/** Area a replacement clears, in pt: the line and room above it for matras. */
function clearedRect(line: OcrLine, look: ScanLook | null): LineReplacement['rect'] {
  const padTop = line.hPt * MASK_PAD_TOP_RATIO;
  return { xPt: look?.xPt ?? line.xPt, yPt: line.yPt - padTop, wPt: look?.wPt ?? line.wPt, hPt: line.hPt + padTop };
}

/** How a line of a scan looks (see `scanLook`); null for other lines and when it cannot be read. */
async function lookOf(page: PageState, line: OcrLine): Promise<ScanLook | null> {
  if (line.source !== 'ocr' || line.font || line.rotation !== undefined) return null;
  try {
    return await scanLook(page, line);
  } catch (error) {
    console.warn('Reading the look of a scanned line failed; using the default typeface', error);
    return null;
  }
}

type Box = Pick<OcrLine, 'xPt' | 'yPt' | 'wPt' | 'hPt'>;

/** Where a page's other texts are, in pt: its lines, and the lines already replaced by edits. */
function otherTexts(page: PageState, line: OcrLine): Box[] {
  return [
    ...page.ocrLines.filter((other) => other.id !== line.id),
    ...page.edits.flatMap((edit) =>
      edit.type === 'text' && edit.original
        ? [{ xPt: edit.original.xPt, wPt: edit.original.wPt, yPt: edit.yPt, hPt: edit.fontSizePt }]
        : [],
    ),
  ];
}

/** Space kept between text typed into a scanned line and the next text on its row, in line heights. */
const FIELD_GAP_LINES = 0.3;

/**
 * Width for text typed into a scanned line, in pt: up to the next text on its row or the page's
 * column edge. A form's values are short, so a longer one would otherwise wrap over the row below.
 *
 * @param pageWidthPt Page width, in pt.
 * @param others Boxes of the page's other texts, in pt.
 * @param line The line replaced, in pt.
 * @param xPt Where the text starts, in pt.
 * @param wPt Width of the original's ink, in pt.
 */
export function fieldWidthPt(pageWidthPt: number, others: readonly Box[], line: Box & Pick<OcrLine, 'slope'>, xPt: number, wPt: number): number {
  const endPt = xPt + wPt;
  // How much lower than this line the row is where the other text sits, on a page scanned askew.
  const fall = (other: Box) => (line.slope ?? 0) * (other.xPt + other.wPt / 2 - line.xPt - line.wPt / 2);
  const onRow = others.filter(
    (other) =>
      other.xPt >= endPt - line.hPt / 2 && other.yPt - fall(other) < line.yPt + line.hPt && other.yPt - fall(other) + other.hPt > line.yPt,
  );
  const columnEdge = Math.max(endPt, ...others.map((other) => other.xPt + other.wPt));
  const right = Math.min(columnEdge, ...onRow.map((other) => other.xPt - FIELD_GAP_LINES * line.hPt));
  return Math.min(pageWidthPt - xPt, Math.max(right - xPt, wPt * EDIT_TEXT_WIDTH_SLACK_RATIO));
}

/**
 * The top of the text box that replaces a line, and its slope when the page was scanned askew.
 *
 * @param line The line, its box measured at the middle of its width, in pt.
 * @param xPt Left edge of the text box, in pt.
 * @param yPt Its top were the line level, in pt.
 */
export function onSlope(line: OcrLine, xPt: number, yPt: number): { yPt: number; slope?: number } {
  return line.slope ? { yPt: yPt + line.slope * (xPt - line.xPt - line.wPt / 2), slope: line.slope } : { yPt };
}

/** The replacement for a scanned line in the bundled face that looks like it. */
async function faceReplacement(page: PageState, line: OcrLine, look: ScanLook, face: ScanFace): Promise<LineReplacement | null> {
  const { fontFamily, fontWeight, fontStyle, fontSizePt, scaleX, baselineYPt } = face;
  const ratio = await baselineOffsetRatio(fontFamily, fontWeight, fontStyle, line.text);
  if (ratio === undefined) return null;
  const xPt = Math.max(0, face.xPt);
  return {
    rect: clearedRect(line, look),
    text: {
      xPt,
      ...onSlope(line, xPt, baselineYPt - ratio * fontSizePt),
      fontSizePt,
      widthPt: fieldWidthPt(page.widthPt, otherTexts(page, line), line, xPt, look.wPt),
      color: look.color,
      fontFamily,
      fontWeight: fontWeight === 400 ? 'normal' : fontWeight === 700 ? 'bold' : (fontWeight as FontWeight),
      ...(fontStyle ? { fontStyle } : {}),
      ...(scaleX !== 1 ? { scaleX } : {}),
    },
  };
}

/**
 * Geometry and style for replacing one detected line: the original's typeface (or a metric match),
 * its stroke weight (measured on the page image), its baseline, its ink colour, and a size shrunk at most `MAX_FIT_SHRINK` when the substitute font
 * is wider. Shared by tap-to-edit and find-and-replace so both produce the same result.
 *
 * @param page Page holding the line; sizes in pt and background-image px.
 * @param line Detected line, in pt.
 */
export async function lineReplacementFor(page: PageState, line: OcrLine): Promise<LineReplacement> {
  const look = await lookOf(page, line);
  const scanned = look?.face ? await faceReplacement(page, line, look, look.face) : null;
  if (scanned) return scanned;
  const hinted = replacementFontFor(line.font);
  const hintedRatio = await baselineOffsetRatio(hinted.fontFamily, hinted.fontWeight, hinted.fontStyle, line.text);
  const hintedSizePt = textGeometryForDetectedLine(line, page.widthPt, EDIT_TEXT_WIDTH_SLACK_RATIO, hintedRatio).fontSizePt;
  // A faux-bold original is a face plus a stroke: it is repainted as a face plus a stroke too,
  // rather than approximated with a heavier face.
  const { strokeEm, ...face } = await matchedFace(
    page,
    line,
    hinted.fontFamily,
    hinted.fontStyle,
    hintedSizePt,
    hinted.fontWeight,
    line.font?.strokeEm,
  );
  const font = { ...hinted, ...face };
  const ratio = await baselineOffsetRatio(font.fontFamily, font.fontWeight, font.fontStyle, line.text);
  const detected = textGeometryForDetectedLine(line, page.widthPt, EDIT_TEXT_WIDTH_SLACK_RATIO, ratio);
  const measuredPt = measureTextWidthPt(line.text, font.fontFamily, font.fontWeight, detected.fontSizePt);
  // A line from the PDF's text layer has its true width: match it by squeezing, keeping the size.
  // OCR boxes are too rough for that, so OCR lines are only shrunk when wider.
  const fromPdf = line.source === 'embedded' || line.source === 'embedded-degraded';
  const widthFit = fromPdf ? fitToOriginalWidth(detected.fontSizePt, measuredPt, line.wPt, MAX_FIT_SHRINK) : null;
  const fittedSizePt =
    widthFit?.fontSizePt ?? fitFontSizeToLineWidth(detected.fontSizePt, measuredPt, line.wPt, MAX_FIT_SHRINK);
  const geometry =
    fittedSizePt < detected.fontSizePt
      ? textGeometryForDetectedLine(
          { ...line, hPt: line.hPt * (fittedSizePt / detected.fontSizePt) },
          page.widthPt,
          EDIT_TEXT_WIDTH_SLACK_RATIO,
          ratio,
        )
      : detected;

  return {
    rect: clearedRect(line, look),
    text: {
      xPt: geometry.xPt,
      ...onSlope(line, geometry.xPt, geometry.yPt),
      fontSizePt: geometry.fontSizePt,
      widthPt: look ? fieldWidthPt(page.widthPt, otherTexts(page, line), line, geometry.xPt, look.wPt) : geometry.widthPt,
      color: look?.color ?? (await lineColor(page, line)),
      ...font,
      ...(strokeEm ? { strokeEm } : {}),
      ...(widthFit && widthFit.scaleX !== 1 ? { scaleX: widthFit.scaleX } : {}),
    },
  };
}
