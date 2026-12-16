
import { OPS, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';

import { isDevanagariMark, reorderDevanagariMarks } from './devanagariMarks';
import { PRE_BASE_MARK } from './fontGlyphText';
import { fontHintFromPdfFont } from './fontMatch';
import { krutiDevToUnicode } from './krutiDev';
import { isLegacyDevanagariFontName, legacyFontSiblings, looksLikeLegacyDevanagariText } from './legacyFontDetector';
import { CLUSTER_FILLER_MARK } from './pdfToUnicodeRepair';
import { drawingOrderFontsOf, repairedFontsOf, sharedPdfDocument } from './sharedPdfDocument';
import { glyphPlaceholder, hasGlyphPlaceholder, isGlyphPlaceholder, repairText, type GlyphReading } from './glyphRepair';
import { applyActualText, drawnGlyphs, markedContentStarts, type ActualTextResult } from './pdfActualText';
import { symbolCandidates } from './formSymbols';
import { glyphGaps, glyphText } from './drawnGlyphs';
import { imageRectsFromOperators, pageContentOperators, pictureBoxes, textImageRows, type PtBox } from './pdfImageRects';
import {
  isInvisibleTextOverScanImage,
  isJunkInvisibleOcrPage,
  isPureScanImageLayout,
} from './invisibleOcrLayer';
import { pageContents } from './pdfPageContents';
import { curvedShapesFromOperators, fillsFromOperators, rulingsFromOperators, type ColorBox, type Ruling } from './pdfRulings';
import { fillPerItem, strokeEmPerItem, strokeRunsFromOperators } from './textStroke';
import type { FontHint, OcrLine, TextSpan } from './model';

export type EmbeddedTextRun = {
  text: string;
  xPt: number;
  yPt: number;
  wPt: number;
  hPt: number;
  hasEol: boolean;
  leadingSpace: boolean;
  trailingSpace: boolean;
  /** Baseline, in PDF points from the page top. */
  baselineYPt?: number;
  font?: FontHint;
  /** Position in drawing order (pdf.js item index). */
  order?: number;
  /** pdf.js measured the run as zero width (a ligature glyph without a width, seen in Word files). */
  unmeasured?: boolean;
  /** Drawn with a font whose text map was rebuilt from the font itself (web ADR 0022). */
  repaired?: boolean;
  /** A line's pieces by look, when they differ (see `OcrLine.spans`). */
  spans?: TextSpan[];
  /** Font size of the line's own text, in pt, when its box takes in superscripts (see `OcrLine.fontSizePt`). */
  fontSizePt?: number;
};

const LINE_Y_TOLERANCE_RATIO = 0.55;
const WORD_GAP_RATIO = 0.12;
const DEVANAGARI_SIGN_START = /^[\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962\u0963]/u;
const DEVANAGARI_SIGN_AFTER_SPACE = /\s+(?=[\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962\u0963])/gu;
const DEVANAGARI_LETTER = /[\u0900-\u097F]/u;
const COLUMN_GAP_RATIO = 0.75;
/** Column gap (in line heights) after a run that ends mid-word in Hindi on a page that draws spaces. */
const MID_WORD_COLUMN_GAP_RATIO = 3;

function isPrivateUseCodePoint(codePoint: number | undefined): boolean {
  return (
    codePoint !== undefined &&
    ((codePoint >= 0xe000 && codePoint <= 0xf8ff) ||
      (codePoint >= 0xf0000 && codePoint <= 0xffffd) ||
      (codePoint >= 0x100000 && codePoint <= 0x10fffd))
  );
}

function isUnsafeExtractedCodePoint(codePoint: number | undefined): boolean {
  return (
    codePoint === undefined ||
    codePoint === 0x7f ||
    codePoint === 0xfffd ||
    (codePoint >= 0 && codePoint <= 0x08) ||
    (codePoint >= 0x0b && codePoint <= 0x0c) ||
    (codePoint >= 0x0e && codePoint <= 0x1f)
  );
}

export type SanitizedEmbeddedText = {
  text: string;
  removedCodePoints: number;
  removedPrivateUseCodePoints: number;
};

/**
 * Removes invalid text-map bytes and font-specific private-use glyphs from embedded PDF text.
 * Glyph placeholders (see glyphRepair.ts) are kept.
 */
export function sanitizeEmbeddedText(text: string): SanitizedEmbeddedText {
  let sanitized = '';
  let removedCodePoints = 0;
  let removedPrivateUseCodePoints = 0;
  for (const character of text) {
    const codePoint = character.codePointAt(0);
    if (character === CLUSTER_FILLER_MARK) {
      // Cluster-filler placeholder injected in-memory for Word 2021 non-space glyphs mapped to
      // U+0020 (see pdfToUnicodeRepair.ts); drops cleanly with no degradation.
      continue;
    }
    if (isGlyphPlaceholder(character) || isDevanagariMark(character)) {
      // Stands in for an unmapped glyph until it is repaired (see glyphRepair.ts), or for a ि or
      // reph that the line's text puts in reading order (see devanagariMarks.ts).
      sanitized += character;
    } else if (isUnsafeExtractedCodePoint(codePoint)) {
      removedCodePoints += 1;
    } else if (isPrivateUseCodePoint(codePoint)) {
      removedCodePoints += 1;
      removedPrivateUseCodePoints += 1;
    } else {
      sanitized += character;
    }
  }
  return { text: sanitized, removedCodePoints, removedPrivateUseCodePoints };
}

/** Returns whether embedded PDF text is safe to use as Unicode source text. */
export function isSafeEmbeddedText(text: string): boolean {
  return sanitizeEmbeddedText(text).removedCodePoints === 0;
}

/**
 * Whether a text transform `[a, b, c, d, e, f]` is horizontal on screen. Only `b` signals rotation:
 * synthetic italics set `c` alone (a horizontal shear), and their geometry is the same as upright
 * text, so they must not discard the page's text. Pass the transform combined with the page
 * viewport, so a page's `/Rotate` is taken into account.
 *
 * @param transform Text transform in viewport space (pt at scale 1).
 */
export function isHorizontalTextTransform(transform: readonly number[]): boolean {
  return Math.abs(transform[1] ?? 0) <= 0.001;
}

/**
 * Converts PDF.js `TextItem.width` to a line-box width at the scale-1 viewport used here.
 * PDF.js already reports this width in device space, so font-transform scale is intentionally
 * not applied a second time.
 */
export function textItemWidthPt(widthInDeviceSpace: number, fontHeightPt: number): number {
  return Math.max(fontHeightPt * 0.2, widthInDeviceSpace);
}

function ascentRatio(style: { ascent?: number; descent?: number }): number {
  if (typeof style.ascent === 'number' && Number.isFinite(style.ascent)) {
    return style.ascent;
  }
  if (typeof style.descent === 'number' && Number.isFinite(style.descent)) {
    return 1 + style.descent;
  }
  return 0.8;
}

/**
 * Extracts selectable text runs from an embedded (non-scanned) PDF page via PDF.js, converted
 * into reading-order line boxes in PDF points (top-left origin, same space as `OcrLine`).
 *
 * NUL/control/replacement characters from an incomplete PDF text map are stripped and the page
 * is marked `embedded-degraded`. This keeps its accurate boxes available for manual editing while
 * allowing cloud-assisted translation to replace the unreliable strings with image OCR first.
 * Font-specific private-use glyphs are omitted without degrading the page so icons remain in the
 * immutable raster background instead of turning into missing-glyph boxes when adjacent text is
 * edited.
 * Vertical or rotated runs are skipped because their geometry is unsupported; the rest of the
 * page is still returned. Italic (sheared) text is horizontal and is kept.
 *
 * With `convertLegacy`, runs set in a KrutiDev-family font (found by name, or by that font's text
 * reading as KrutiDev keystrokes) are converted to Unicode; runs in other fonts (URLs, numbers in
 * Arial) are left as they are.
 *
 * @param pdfBytes Full PDF file bytes.
 * @param pageIndex Zero-based page index.
 * @param options.convertLegacy Convert KrutiDev-family runs to Unicode.
 */
export async function extractEmbeddedTextLines(
  pdfBytes: Uint8Array,
  pageIndex: number,
  options: {
    convertLegacy?: boolean;
    /** Keep glyph placeholders in the text (for learning them) instead of dropping them. */
    keepGlyphPlaceholders?: boolean;
    /** Learned readings of unmapped glyphs, applied to each line. */
    glyphReadings?: ReadonlyMap<string, GlyphReading>;
    /** Filled with the page's Devanagari text by font (pdf.js loaded name), for font trust. */
    devanagariTextByFont?: Map<string, string>;
    /**
     * Reads text drawn as images (see pdfImageRects.ts): called once with the image rows the text
     * layer does not cover, in pt, and returns each row's text (null for none). The rows are added
     * as runs, so a word drawn as an image lands in its sentence.
     */
    readTextImages?: (rows: PtBox[]) => Promise<(string | null)[]>;
    /**
     * Reads small pictures beside labels (see formSymbols.ts): called once with the boxes, in pt,
     * and returns each one's symbol (○ ◉ ☐ ☑, null for none). Each symbol is added as a run, so a
     * radio button lands before its label.
     */
    readSymbols?: (boxes: PtBox[]) => Promise<(string | null)[]>;
    /**
     * Reads gaps in lines where shapes that are no form symbol are drawn (see drawnGlyphs.ts):
     * called once with the gaps, in pt, and returns English OCR's reading of each (null for
     * none). A currency sign drawn as shapes ("Rs.", ₹) is added as a run in its line.
     */
    readGlyphs?: (boxes: PtBox[]) => Promise<(string | null)[]>;
    /** Filled with the page's ruling segments (table borders), in editor space (pt, top-left origin). */
    rulings?: Ruling[];
    /** Filled with the page's coloured filled rectangles (shading, bands), in editor space (pt). */
    fills?: ColorBox[];
    /**
     * Filled with the rows of text drawn as images that the text layer does not cover (see
     * `textImageRows`), in editor space (pt), without reading them.
     */
    textImageRows?: PtBox[];
    /** Filled with the page's pictures (see `pictureBoxes`), in editor space (pt). */
    pictures?: PtBox[];
    /** Set to true when every drawn text glyph on the page is invisible (`3 Tr`) over a scan image. */
    invisibleOverScan?: { value: boolean };
  } = {},
): Promise<OcrLine[]> {
  const doc = await sharedPdfDocument(pdfBytes);
  const page = await doc.getPage(pageIndex + 1);
  try {
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    // Font names (Times-Bold, Cambria,BoldItalic, Hind…) are only available once the page's
    // operators have been parsed.
    const operators = await page.getOperatorList();
    // Scanners and mobile apps often embed an invisible (3 Tr) English-only OCR layer over a Hindi
    // scan. Ignore junk layers so the editor and PDF to Word read the scan with Hindi+English OCR.
    const rawPageText = textContent.items.map((item) => ('str' in item ? item.str : '')).join(' ');
    if (isJunkInvisibleOcrPage(operators.fnArray, operators.argsArray, rawPageText, viewport, OPS)) {
      return [];
    }
    if (
      options.invisibleOverScan &&
      isInvisibleTextOverScanImage(operators.fnArray, operators.argsArray, viewport, OPS)
    ) {
      options.invisibleOverScan.value = true;
    }
    const fontNameOf = (fontName: string): string | undefined => {
      try {
        return (page.commonObjs.get(fontName) as { name?: string } | undefined)?.name;
      } catch {
        return undefined;
      }
    };
    // Unmapped glyphs come out as U+0000; each becomes a placeholder for its font and glyph, so it
    // can be learned and repaired. Only when they line up one to one with the drawn glyphs.
    let unmapped = unmappedGlyphs(operators.fnArray, operators.argsArray, (name) => fontNameOf(name) ?? name);
    // Glyphs of fonts repaired from their own cmap (see pdfToUnicodeRepair.ts) carry marks for ि and
    // reph, which are drawn out of reading order.
    let itemTexts = textContent.items.map((item) => ('str' in item ? item.str : ''));
    // Items whose glyphs moved into another item's /ActualText: that item's run covers them.
    let absorbedInto: (number | null)[] = [];
    // Pages that draw their spaces (Chrome, Google Docs) break words only where a space is drawn.
    let spaceAfter: boolean[] | null = null;
    // Producers that draw complex scripts in visual order (Plan B exports, Chrome, Google Docs)
    // supply logical reading order in /ActualText marked spans: prefer it whenever present.
    const skia = await madeBySkia(pdfBytes);
    const hasMarkedContent = operators.fnArray.includes(OPS.beginMarkedContentProps);
    // Chrome output merged by other tools (no Skia producer left) shows as a map in drawing order:
    // it leaves gaps inside words but draws its spaces, so only drawn spaces break its Hindi words.
    const repairedFonts = (await drawingOrderFontsOf(pdfBytes)).length > 0;
    const repairedNames = new Set(await repairedFontsOf(pdfBytes));
    if (unmapped.length > 0 || skia || hasMarkedContent || repairedFonts) {
      // Skia pages without /ActualText (Chrome's Save as PDF) still give their drawn spaces.
      const fixed = await withActualText(pdfBytes, pageIndex, operators.fnArray, operators.argsArray, itemTexts, skia || repairedFonts);
      if (fixed && fixed.replaced.length === unmapped.length) {
        itemTexts = fixed.items;
        absorbedInto = fixed.into;
        if (fixed.drawsSpaces) spaceAfter = fixed.spaceAfter;
        unmapped = unmapped.filter((_, i) => !fixed.replaced[i]);
      }
    }
    // After /ActualText and drawn spaces are lined up with the drawn glyphs (one mark per glyph).
    itemTexts = itemTexts.map((text) => reorderDevanagariMarks(text, { keepUnresolved: true }));
    const NUL = String.fromCharCode(0);
    const nulls = itemTexts.reduce((count, text) => count + text.split(NUL).length - 1, 0);
    if (nulls > 0 && nulls === unmapped.length) {
      let next = 0;
      for (const [i, text] of itemTexts.entries()) {
        itemTexts[i] = text.split(NUL).reduce((out, part, k) => {
          if (k === 0) return part;
          const glyph = unmapped[next++];
          return out + glyphPlaceholder(pdfBytes, glyph.key, glyph.signature) + part;
        }, '');
      }
    }
    const itemStrings = textContent.items.map((item) => ('str' in item ? item.str : ''));
    const paintRuns = strokeRunsFromOperators(operators.fnArray, operators.argsArray, OPS);
    const itemStrokes = strokeEmPerItem(itemStrings, paintRuns);
    const itemFills = fillPerItem(itemStrings, paintRuns);
    const runs: EmbeddedTextRun[] = [];
    const runOfItem = new Map<number, EmbeddedTextRun>();
    let degraded = false;

    const legacyFonts = new Set<string>();
    // Each legacy font's text on the page, which judges its quote glyphs (see krutiDevToUnicode).
    const textByFont = new Map<string, string>();
    if (options.convertLegacy) {
      for (const item of textContent.items) {
        if ('str' in item) textByFont.set(item.fontName, `${textByFont.get(item.fontName) ?? ''} ${item.str}`);
      }
      for (const [fontName, text] of textByFont) {
        const name = fontNameOf(fontName) ?? '';
        if ((isLegacyDevanagariFontName(name) && /kruti|devlys/i.test(name)) || looksLikeLegacyDevanagariText(text)) {
          legacyFonts.add(fontName);
        }
      }
      // Sibling styles of a legacy family hold the same encoding even with too few words to judge.
      const names = new Map([...textByFont.keys()].map((fontName) => [fontName, fontNameOf(fontName) ?? fontName]));
      const siblings = legacyFontSiblings([...legacyFonts].map((fontName) => names.get(fontName) ?? fontName), [...names.values()]);
      for (const [fontName, name] of names) if (siblings.has(name)) legacyFonts.add(fontName);
    }

    for (const [itemIndex, item] of textContent.items.entries()) {
      if (!('str' in item)) continue;
      const str = itemTexts[itemIndex];
      const sanitized = sanitizeEmbeddedText(
        legacyFonts.has(item.fontName) ? krutiDevToUnicode(str, textByFont.get(item.fontName)) : str,
      );
      if (sanitized.removedCodePoints > sanitized.removedPrivateUseCodePoints) degraded = true;

      const normalized = sanitized.text.normalize('NFC').replace(/\s+/gu, ' ');
      const text = normalized.trim();
      if (text.length === 0) continue;
      if (options.devanagariTextByFont && /[\u0900-\u097F]/u.test(text)) {
        const byFont = options.devanagariTextByFont;
        byFont.set(item.fontName, `${byFont.get(item.fontName) ?? ''} ${text}`);
      }

      const style = textContent.styles[item.fontName];
      const [, , , , pdfX, pdfY] = item.transform;
      // Rotated or vertical runs (diagonal watermarks, sideways labels) are skipped on their own;
      // they must not discard the rest of the page's text layer.
      if (style?.vertical || !isHorizontalTextTransform(Util.transform(viewport.transform, item.transform))) {
        continue;
      }

      // PDF.js documents TextItem.width/height as device-space values. At a scale-1
      // viewport they are already PDF-point sizes; multiplying by the font transform again
      // creates the 10–15x-wide boxes this editor previously displayed.
      const fontHeightPt = Math.max(4, item.height * viewport.scale);
      let wPt = textItemWidthPt(item.width * viewport.scale, fontHeightPt);
      const [xPt, baselineY] = viewport.convertToViewportPoint(pdfX, pdfY);
      const yPt = baselineY - fontHeightPt * ascentRatio(style ?? {});
      // When a Word 2021 filler run contains a zero-width combining mark positioned left of its
      // base's right edge (e.g. ं over क in किंतु), pdf.js subtracts that negative TD from
      // item.width without moving prevTransform; the following whitespace item starts at the true
      // right edge (prevTransform), so use it when it lies slightly past xPt + wPt.
      if (str.includes(CLUSTER_FILLER_MARK)) {
        const nextItem = textContent.items[itemIndex + 1];
        if (nextItem && 'str' in nextItem && nextItem.str.trim().length === 0) {
          const [nextX, nextBaselineY] = viewport.convertToViewportPoint(nextItem.transform[4], nextItem.transform[5]);
          const delta = nextX - (xPt + wPt);
          if (Math.abs(nextBaselineY - baselineY) <= fontHeightPt * 0.25 && delta > 0 && delta <= fontHeightPt * 0.5) {
            wPt = nextX - xPt;
          }
        }
      }

      if (![xPt, yPt, wPt, fontHeightPt].every(Number.isFinite)) return [];

      const run: EmbeddedTextRun = {
        order: itemIndex,
        text,
        xPt,
        yPt: Math.max(0, yPt),
        wPt,
        hPt: fontHeightPt,
        hasEol: item.hasEOL,
        unmeasured: item.width === 0 && DEVANAGARI_LETTER.test(text),
        ...(repairedNames.has(fontNameOf(item.fontName) ?? '') ? { repaired: true } : {}),
        leadingSpace: /^\s/u.test(normalized),
        trailingSpace: /\s$/u.test(normalized) || Boolean(spaceAfter?.[itemIndex]),
        baselineYPt: baselineY,
        // Converted KrutiDev runs carry no usable style information (pdf.js guesses "serif");
        // Noto Sans is the closer look for them.
        font: withColor(
          legacyFonts.has(item.fontName)
            ? { serif: false, bold: false, italic: Math.abs(item.transform[2]) > 0.001 }
            : withStroke(
                fontHintFromPdfFont(fontNameOf(item.fontName), style?.fontFamily, Math.abs(item.transform[2]) > 0.001),
                itemStrokes[itemIndex],
              ),
          itemFills[itemIndex],
        ),
      };
      runs.push(run);
      runOfItem.set(itemIndex, run);
    }
    absorbedInto.forEach((target, itemIndex) => {
      const run = target === null ? undefined : runOfItem.get(target);
      const item = textContent.items[itemIndex];
      if (!run || !item || !('str' in item)) return;
      const [left] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
      const right = left + textItemWidthPt(item.width * viewport.scale, run.hPt);
      if (![left, right].every(Number.isFinite)) return;
      const end = Math.max(run.xPt + run.wPt, right);
      run.xPt = Math.min(run.xPt, left);
      run.wPt = end - run.xPt;
      run.hasEol = item.hasEOL;
    });

    // Lines, fills and pictures of the page itself; form fields are not page content.
    const drawn = pageContentOperators(operators.fnArray, operators.argsArray, OPS);
    // Table borders, in editor space: for table detection, and as walls text images are not
    // joined across.
    const rulings: Ruling[] = [];
    if (options.rulings || options.readTextImages || options.textImageRows) {
      for (const ruling of rulingsFromOperators(drawn.fnArray, drawn.argsArray, OPS)) {
        const ends = ruling.horizontal
          ? [viewport.convertToViewportPoint(ruling.from, ruling.at), viewport.convertToViewportPoint(ruling.to, ruling.at)]
          : [viewport.convertToViewportPoint(ruling.at, ruling.from), viewport.convertToViewportPoint(ruling.at, ruling.to)];
        const [[x1, y1], [x2, y2]] = ends;
        // Page rotation can turn a horizontal line vertical.
        const horizontal = Math.abs(y2 - y1) < Math.abs(x2 - x1);
        rulings.push(
          horizontal
            ? { horizontal, at: (y1 + y2) / 2, from: Math.min(x1, x2), to: Math.max(x1, x2) }
            : { horizontal, at: (x1 + x2) / 2, from: Math.min(y1, y2), to: Math.max(y1, y2) },
        );
      }
      options.rulings?.push(...rulings);
    }
    if (options.fills) {
      for (const fill of fillsFromOperators(drawn.fnArray, drawn.argsArray, OPS)) {
        const [x1, y1, x2, y2] = viewport.convertToViewportRectangle([fill.x1, fill.y1, fill.x2, fill.y2]);
        options.fills.push({ xPt: Math.min(x1, x2), yPt: Math.min(y1, y2), wPt: Math.abs(x2 - x1), hPt: Math.abs(y2 - y1), color: fill.color });
      }
    }
    const images =
      options.readTextImages || options.textImageRows || options.pictures || options.readSymbols
        ? imageRectsFromOperators(drawn.fnArray, drawn.argsArray, OPS).map((rect) => {
            const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(rect);
            return { xPt: Math.min(x1, x2), yPt: Math.min(y1, y2), wPt: Math.abs(x2 - x1), hPt: Math.abs(y2 - y1) };
          })
        : [];
    options.pictures?.push(...pictureBoxes(images, { widthPt: viewport.width, heightPt: viewport.height }));
    if (options.readSymbols) {
      // Radio buttons are drawn as pictures or as small circles.
      const circles = curvedShapesFromOperators(drawn.fnArray, drawn.argsArray, OPS).map((rect) => {
        const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(rect);
        return { xPt: Math.min(x1, x2), yPt: Math.min(y1, y2), wPt: Math.abs(x2 - x1), hPt: Math.abs(y2 - y1) };
      });
      const { symbols, unread } = await symbolRuns([...images, ...circles], runs, options.readSymbols);
      const glyphs = options.readGlyphs ? await glyphRuns(unread, runs, options.readGlyphs) : [];
      runs.push(...symbols, ...glyphs);
    }
    const isPureFullPageScan =
      runs.length === 0 && isPureScanImageLayout(operators.fnArray, operators.argsArray, viewport, OPS);
    if (!isPureFullPageScan && (options.readTextImages || options.textImageRows)) {
      const walls = rulings.filter((r) => !r.horizontal).map((r) => ({ x: r.at, y1: r.from, y2: r.to }));
      const rows = textImageRows(images, runs, walls);
      options.textImageRows?.push(...rows);
      const texts = rows.length > 0 && options.readTextImages ? await options.readTextImages(rows) : [];
      rows.forEach((row, i) => {
        const text = texts[i]?.trim();
        if (!text) return;
        runs.push({
          ...row,
          text,
          hasEol: false,
          leadingSpace: true,
          trailingSpace: true,
          // Images carry no baseline; most of a text line's height sits above it.
          baselineYPt: row.yPt + row.hPt * 0.8,
        });
      });
    }

    const lines = clusterRunsIntoLines(withUnmeasuredRunsJoined(withoutRepeatedRuns(runs)), { spacesDrawn: spaceAfter !== null }).map((line) => {
      const repaired = options.glyphReadings ? repairText(line.text, options.glyphReadings, isGlyphPlaceholder) : line.text;
      // Pieces by look hold the text as it was: they no longer apply once it changes.
      const withText = (text: string) => (text === line.text ? line : { ...line, text, spans: undefined });
      if (options.keepGlyphPlaceholders || !hasGlyphPlaceholder(repaired)) return withText(repaired);
      degraded = true;
      return withText([...repaired].filter((c) => !isGlyphPlaceholder(c)).join('').replace(/\s+/gu, ' ').trim());
    });
    // Producers that draw spaces split one font into subsets that each hold only pieces of words
    // (ि in one, its consonant in another), so their text is judged as a whole, by font family.
    if (spaceAfter !== null && options.devanagariTextByFont && options.devanagariTextByFont.size > 0) {
      const families = [...options.devanagariTextByFont.keys()].map((name) => (fontNameOf(name) ?? name).replace(/^[A-Z]{6}\+/u, ''));
      options.devanagariTextByFont.clear();
      options.devanagariTextByFont.set(
        `family:${[...new Set(families)].sort().join(',')}`,
        lines.filter((line) => /[\u0900-\u097F]/u.test(line.text)).map((line) => line.text).join(' '),
      );
    }
    return lines.map((line) => ({
      id: crypto.randomUUID(),
      text: line.text,
      xPt: line.xPt,
      yPt: line.yPt,
      wPt: line.wPt,
      hPt: line.hPt,
      source: degraded ? 'embedded-degraded' : 'embedded',
      ...(line.baselineYPt !== undefined ? { baselineYPt: line.baselineYPt } : {}),
      ...(line.font ? { font: line.font } : {}),
      ...(line.repaired ? { repaired: true as const } : {}),
      ...(line.spans ? { spans: line.spans } : {}),
      ...(line.fontSizePt !== undefined ? { fontSizePt: line.fontSizePt } : {}),
    }));
  } finally {
    page.cleanup();
  }
}

/**
 * Every glyph drawn without a Unicode value, in drawing order: its key (pdf.js's loaded font
 * name, unique per PDF font, and the glyph's code) and its signature (the font's real name and the
 * glyph's advance width), see glyphPlaceholder.
 *
 * @param fontName The font's real name, from pdf.js's loaded name.
 */
function unmappedGlyphs(
  fnArray: number[],
  argsArray: unknown[],
  fontName: (loadedName: string) => string,
): { key: string; signature: string }[] {
  const glyphs: { key: string; signature: string }[] = [];
  let loaded = '';
  fnArray.forEach((fn, i) => {
    const args = argsArray[i] as unknown[] | null;
    if (fn === OPS.setFont) loaded = String(args?.[0]);
    if (fn !== OPS.showText) return;
    for (const glyph of (args?.[0] as ({ unicode?: string; originalCharCode?: number; width?: number } | number | null)[]) ?? []) {
      if (glyph && typeof glyph === 'object' && glyph.unicode === '\u0000') {
        glyphs.push({
          key: `${loaded}:${glyph.originalCharCode}`,
          signature: `${fontName(loaded)}|${Math.round(glyph.width ?? 0)}`,
        });
      }
    }
  });
  return glyphs;
}

const skiaDocuments = new WeakMap<Uint8Array, Promise<boolean>>();

/**
 * Whether Chrome, Google Docs or another Skia-based producer made the file. Their pages need
 * /ActualText and drawn spaces read even without unmapped glyphs (see pdfActualText.ts); other
 * producers' marked content (Word tags every paragraph) is left alone, so their files are never
 * parsed a second time.
 */
function madeBySkia(pdfBytes: Uint8Array): Promise<boolean> {
  let made = skiaDocuments.get(pdfBytes);
  if (!made) {
    made = sharedPdfDocument(pdfBytes)
      .then((doc) => doc.getMetadata())
      .then(({ info }) => /skia/iu.test(String((info as { Producer?: unknown }).Producer ?? '')))
      .catch(() => false);
    skiaDocuments.set(pdfBytes, made);
  }
  return made;
}

/**
 * The page's text items with `/ActualText` put in place of unmapped glyphs (see pdfActualText.ts),
 * or null when the page has none or they cannot be lined up.
 *
 * @param pageIndex Zero-based page index.
 * @param drawnSpaces Also return the page's drawn spaces when it has no `/ActualText` (Skia pages).
 */
async function withActualText(
  pdfBytes: Uint8Array,
  pageIndex: number,
  fnArray: number[],
  argsArray: unknown[],
  items: string[],
  drawnSpaces: boolean,
): Promise<ActualTextResult | null> {
  try {
    // Pages without marked content have no /ActualText: no need to parse their content stream.
    const starts = fnArray.includes(OPS.beginMarkedContentProps)
      ? markedContentStarts(await pageContents(pdfBytes, pageIndex))
      : [];
    if (!drawnSpaces && !starts.some((start) => start.actualText !== null)) return null;
    const glyphs = drawnGlyphs(fnArray, argsArray, starts, OPS);
    return glyphs ? applyActualText(items, glyphs, starts.map((start) => start.actualText)) : null;
  } catch {
    // An unreadable content stream leaves the page as pdf.js read it (placeholders, then OCR).
    return null;
  }
}

/** A font hint with the text's fill colour, kept only when it is not black. */
function withColor(font: FontHint, fill: string | undefined): FontHint {
  return fill && fill !== '000000' ? { ...font, color: fill } : font;
}

/** Adds a faux-bold stroke to a font hint when the run was painted with one. */
function withStroke(font: FontHint, strokeEm: number): FontHint {
  return strokeEm > 0 ? { ...font, strokeEm } : font;
}

/**
 * Joins a Hindi run that pdf.js measured as zero width (Word draws प्र as its own run, with no
 * width) to the run drawn next on the same baseline when that run starts within an em of it:
 * otherwise the next run seems to start inside it and line grouping splits the word (प्र|माण).
 * Exported for tests.
 */
export function withUnmeasuredRunsJoined(runs: EmbeddedTextRun[]): EmbeddedTextRun[] {
  const out: EmbeddedTextRun[] = [];
  for (let i = 0; i < runs.length; i += 1) {
    const run = runs[i];
    const next = runs[i + 1];
    const sameBaseline = next && Math.abs((next.baselineYPt ?? next.yPt) - (run.baselineYPt ?? run.yPt)) < run.hPt * 0.25;
    if (run.unmeasured && !run.trailingSpace && next && sameBaseline && !next.leadingSpace && next.xPt >= run.xPt - 0.5 && next.xPt - run.xPt < run.hPt) {
      runs[i + 1] = {
        ...next,
        text: run.text.trimEnd() + next.text,
        xPt: run.xPt,
        wPt: next.xPt + next.wPt - run.xPt,
        leadingSpace: run.leadingSpace,
        ...(run.repaired || next.repaired ? { repaired: true } : {}),
      };
      continue;
    }
    out.push(run);
  }
  return out;
}

function shouldInsertSpace(previous: EmbeddedTextRun, current: EmbeddedTextRun, spacesDrawn: boolean): boolean {
  if (previous.trailingSpace || current.leadingSpace) return true;
  // A run that ends in a pre-base ि mark ends mid-word: the cluster it belongs to comes next.
  if (previous.text.endsWith(PRE_BASE_MARK)) return false;
  // Inside Devanagari only drawn spaces break words: clusters drawn in visual order leave gaps.
  // A space can be drawn after the next run of another script, so other boundaries use the gap.
  if (spacesDrawn && DEVANAGARI_LETTER.test(previous.text.at(-1) ?? '') && DEVANAGARI_LETTER.test(current.text.at(0) ?? '')) return false;
  const gap = current.xPt - (previous.xPt + previous.wPt);
  // After Hindi with no space drawn, pdf.js can measure a ligature too narrow (Chrome's Type 3
  // प्र), so only a gap of a whole em is a word break.
  const ratio = midDevanagariWord(previous, spacesDrawn) ? 1 : WORD_GAP_RATIO;
  return gap > Math.min(previous.hPt, current.hPt) * ratio;
}

/**
 * A run at most this share of its line's height, raised above its baseline, is a superscript
 * (Word sets them at about 0.65, browsers at 0.83).
 */
const SUPERSCRIPT_HEIGHT = 0.85;
/** How far above the line's baseline a superscript's baseline sits, at least, as a share of its height. */
const SUPERSCRIPT_RAISE = 0.12;
/** A superscript this close to the run before it (share of that run's height) belongs to its word. */
const SUPERSCRIPT_GAP = 0.3;
/** Superscripts are short (st, th, a footnote number); longer raised text is a caption of its own. */
const SUPERSCRIPT_MAX_CHARS = 4;
/** Whether a run is short enough, and of the right script, to be a superscript. */
const maySuperscript = (run: EmbeddedTextRun) =>
  [...run.text.trim()].length <= SUPERSCRIPT_MAX_CHARS && !DEVANAGARI_LETTER.test(run.text) && /[\p{L}\p{N}*]/u.test(run.text);

/**
 * Short Latin or digit runs of a line set small and raised above its baseline (the st of 1st, a
 * footnote mark). Devanagari runs are never superscripts: their signs are drawn small and high.
 */
function superscriptRuns(ordered: readonly EmbeddedTextRun[]): Set<EmbeddedTextRun> {
  const raised = new Set<EmbeddedTextRun>();
  const main = ordered.reduce((a, b) => (b.hPt > a.hPt || (b.hPt === a.hPt && b.wPt > a.wPt) ? b : a));
  const mainBaseline = main.baselineYPt ?? main.yPt + main.hPt;
  for (const run of ordered) {
    if (run === main || !maySuperscript(run)) continue;
    const baseline = run.baselineYPt ?? run.yPt + run.hPt;
    if (run.hPt <= SUPERSCRIPT_HEIGHT * main.hPt && baseline < mainBaseline - SUPERSCRIPT_RAISE * main.hPt) raised.add(run);
  }
  return raised;
}

/**
 * The baseline of the line each small raised run sits in (the st of 1st sits just after its
 * word, higher than the line): a short Latin or digit run at most `SUPERSCRIPT_HEIGHT` of a larger run's
 * height, its middle in the upper half of that run, touching it on the left or right.
 */
function superscriptHostBaselines(runs: readonly EmbeddedTextRun[]): Map<EmbeddedTextRun, number> {
  const hosts = new Map<EmbeddedTextRun, number>();
  for (const run of runs) {
    const baseline = run.baselineYPt;
    if (baseline === undefined || !maySuperscript(run)) continue;
    const middle = run.yPt + run.hPt / 2;
    const host = runs.find(
      (other) =>
        other !== run &&
        other.baselineYPt !== undefined &&
        run.hPt <= SUPERSCRIPT_HEIGHT * other.hPt &&
        middle >= other.yPt &&
        middle < other.yPt + other.hPt / 2 &&
        baseline < other.baselineYPt - SUPERSCRIPT_RAISE * other.hPt &&
        (Math.abs(run.xPt - (other.xPt + other.wPt)) < SUPERSCRIPT_GAP * other.hPt || Math.abs(other.xPt - (run.xPt + run.wPt)) < other.hPt),
    );
    if (host?.baselineYPt !== undefined) hosts.set(run, host.baselineYPt);
  }
  return hosts;
}

/**
 * Radio buttons and tick boxes drawn as pictures, as runs: each takes the line box, baseline and
 * look of the nearest text on its line, so it joins that line without changing its look.
 *
 * @param images Picture boxes in editor space, in pt.
 * @param runs The page's text runs, in pt.
 */
async function symbolRuns(
  images: readonly PtBox[],
  runs: readonly EmbeddedTextRun[],
  readSymbols: (boxes: PtBox[]) => Promise<(string | null)[]>,
): Promise<{ symbols: EmbeddedTextRun[]; unread: PtBox[] }> {
  const boxes = symbolCandidates(images, runs);
  if (boxes.length === 0) return { symbols: [], unread: [] };
  const symbols = await readSymbols(boxes);
  const unread = boxes.filter((_, i) => !symbols[i]);
  const read = boxes.flatMap((box, i) => {
    const symbol = symbols[i];
    const middle = box.yPt + box.hPt / 2;
    const distance = (run: EmbeddedTextRun) => Math.max(run.xPt - (box.xPt + box.wPt), box.xPt - (run.xPt + run.wPt), 0);
    const label = runs
      .filter((run) => middle >= run.yPt && middle <= run.yPt + run.hPt)
      .sort((a, b) => distance(a) - distance(b))[0];
    if (!symbol || !label) return [];
    return [
      {
        text: symbol,
        xPt: box.xPt,
        wPt: box.wPt,
        yPt: label.yPt,
        hPt: label.hPt,
        hasEol: false,
        leadingSpace: true,
        trailingSpace: true,
        ...(label.baselineYPt !== undefined ? { baselineYPt: label.baselineYPt } : {}),
        ...(label.font ? { font: label.font } : {}),
      },
    ];
  });
  return { symbols: read, unread };
}

/**
 * Currency signs a PDF draws as shapes in a gap of a line ("Rs.", ₹), as runs: each takes the gap's
 * box and the baseline and look of the text before it.
 *
 * @param shapes Shapes that read as no form symbol, in pt.
 * @param runs The page's text runs, in pt.
 */
async function glyphRuns(
  shapes: readonly PtBox[],
  runs: readonly EmbeddedTextRun[],
  readGlyphs: (boxes: PtBox[]) => Promise<(string | null)[]>,
): Promise<EmbeddedTextRun[]> {
  const gaps = glyphGaps(shapes, runs);
  if (gaps.length === 0) return [];
  const readings = await readGlyphs(gaps.map((gap) => gap.box));
  return gaps.flatMap(({ box, before, after }, i) => {
    const text = glyphText(readings[i], after.text);
    if (!text) return [];
    return [
      {
        text,
        ...box,
        hasEol: false,
        leadingSpace: true,
        trailingSpace: true,
        ...(before.baselineYPt !== undefined ? { baselineYPt: before.baselineYPt } : {}),
        ...(before.font ? { font: before.font } : {}),
      },
    ];
  });
}

/** Baselines this close (pt, or this share of the smaller run's height) are one baseline. */
const SAME_BASELINE_PT = 1;
const SAME_BASELINE_SHARE = 0.15;

/**
 * Runs sorted by baseline, with runs whose baselines differ by a fraction of a point put left to
 * right: a line's last words set 0.3 pt higher must not sort ahead of its first words.
 *
 * @param sorted Runs sorted by baseline (pt).
 */
function leftToRightWithinBaselines(sorted: EmbeddedTextRun[], baselineOf: (run: EmbeddedTextRun) => number): EmbeddedTextRun[] {
  const out: EmbeddedTextRun[] = [];
  let band: EmbeddedTextRun[] = [];
  const flush = () => out.push(...band.sort((a, b) => a.xPt - b.xPt));
  for (const run of sorted) {
    const previous = band[band.length - 1];
    const close =
      previous !== undefined &&
      baselineOf(run) - baselineOf(previous) <= Math.max(SAME_BASELINE_PT, SAME_BASELINE_SHARE * Math.min(run.hPt, previous.hPt));
    if (!close) {
      flush();
      band = [];
    }
    band.push(run);
  }
  flush();
  return out;
}

/** Runs look alike when they match in weight, slant and colour. */
const lookKey = (font: FontHint | undefined) => `${Boolean(font?.bold)}|${Boolean(font?.italic)}|${font?.color ?? ''}`;

/**
 * A line's runs grouped into pieces of one look, when the line mixes looks; undefined when it
 * has one look, or when the pieces do not rebuild the line's text exactly (Hindi reordered
 * across runs), so a mismatch never garbles the text.
 *
 * @param separators The text put before each run (a space or nothing).
 * @param lineText The line's finished text.
 */
function spansByLook(
  ordered: readonly EmbeddedTextRun[],
  separators: readonly string[],
  lineText: string,
  raised: ReadonlySet<EmbeddedTextRun>,
): TextSpan[] | undefined {
  const keyOf = (run: EmbeddedTextRun) => `${lookKey(run.font)}|${raised.has(run)}`;
  if (new Set(ordered.map(keyOf)).size < 2) return undefined;
  const spans: TextSpan[] = [];
  const keys: string[] = [];
  ordered.forEach((run, index) => {
    const last = spans[spans.length - 1];
    if (last && keys[keys.length - 1] === keyOf(run)) last.text += `${separators[index]}${run.text}`;
    else {
      // The space between two pieces goes with the plain one, never raised with a superscript.
      const lead = last?.superscript ? separators[index] : '';
      if (last && !last.superscript) last.text += separators[index];
      spans.push({ text: lead + run.text, ...(run.font ? { font: run.font } : {}), ...(raised.has(run) ? { superscript: true } : {}) });
      keys.push(keyOf(run));
    }
  });
  const cleaned = spans.map((span) => ({ ...span, text: span.text.normalize('NFC').replace(/\s+/gu, ' ') }));
  cleaned[0].text = cleaned[0].text.trimStart();
  cleaned[cleaned.length - 1].text = cleaned[cleaned.length - 1].text.trimEnd();
  return cleaned.map((span) => span.text).join('') === lineText ? cleaned.filter((span) => span.text.length > 0) : undefined;
}

/** On a page that draws its spaces, whether a run ends in Hindi with no space drawn after it. */
function midDevanagariWord(previous: EmbeddedTextRun, spacesDrawn: boolean): boolean {
  return spacesDrawn && !previous.trailingSpace && /[\u0900-\u097F]$/u.test(previous.text);
}

/**
 * Reading order of one line on a page that draws its spaces: Devanagari runs in drawing order
 * (their clusters are drawn in visual order, so left to right is wrong inside words), and every
 * other run placed among them by position (Chrome draws a line's runs font by font, so a comma
 * in a Latin font is drawn after the Hindi around it).
 */
function drawnLineOrder(group: readonly EmbeddedTextRun[]): EmbeddedTextRun[] {
  const hindi = group.filter((run) => DEVANAGARI_LETTER.test(run.text)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const others = group.filter((run) => !DEVANAGARI_LETTER.test(run.text)).sort((a, b) => a.xPt - b.xPt);
  const ordered = [...hindi];
  for (const run of others) {
    const before = ordered.findIndex((placed) => placed !== run && DEVANAGARI_LETTER.test(placed.text) && placed.xPt > run.xPt);
    if (before < 0) {
      ordered.push(run);
    } else {
      // After any non-Devanagari runs already placed just before that Hindi run, to keep their order.
      ordered.splice(before, 0, run);
    }
  }
  return ordered;
}

/** Groups adjacent PDF.js text runs into trustworthy line-level boxes. */
/** Positions closer than this, in PDF points, count as the same place. */
const SAME_PLACE_PT = 0.75;

/**
 * Drops runs painted again with the same text at the same place. Chrome prints stroked text
 * (`-webkit-text-stroke`) as a fill pass and a stroke pass, and some producers fake bold by
 * printing text twice; either way the text layer holds every line twice.
 */
export function withoutRepeatedRuns(runs: readonly EmbeddedTextRun[]): EmbeddedTextRun[] {
  let kept: EmbeddedTextRun[] = [];
  const letters = (run: EmbeddedTextRun) => run.text.replace(/\s+/gu, '');
  const end = (run: EmbeddedTextRun) => run.xPt + run.wPt;
  const sameLine = (a: EmbeddedTextRun, b: EmbeddedTextRun) => Math.abs(a.yPt - b.yPt) < SAME_PLACE_PT;
  const within = (inner: EmbeddedTextRun, outer: EmbeddedTextRun) =>
    sameLine(inner, outer) && inner.xPt > outer.xPt - SAME_PLACE_PT && end(inner) < end(outer) + SAME_PLACE_PT;
  for (const original of runs) {
    let run = original;
    const own = letters(run);
    const exact = kept.some(
      (other) =>
        other.text === run.text &&
        Math.abs(other.xPt - run.xPt) < SAME_PLACE_PT &&
        sameLine(other, run) &&
        Math.abs(other.wPt - run.wPt) < SAME_PLACE_PT * 2,
    );
    if (exact) continue;
    // Faux-bold passes that split or join the words differently (Skia paints "सार", then
    // "सार भारती", then "भारती"; or overlapping pairs "भारत का", "का लोक", "लोक सेवा").
    if (own.length > 0) {
      if (kept.some((other) => within(run, other) && letters(other).includes(own))) continue;
      kept = kept.filter((other) => !(within(other, run) && own.includes(letters(other))));
      const overlapped = kept.find(
        (other) => sameLine(other, run) && run.xPt > other.xPt + SAME_PLACE_PT && run.xPt < end(other) - SAME_PLACE_PT,
      );
      if (overlapped) {
        const before = overlapped.text.trim().split(/\s+/u);
        const words = run.text.trim().split(/\s+/u);
        let shared = 0;
        for (let n = Math.min(before.length, words.length); n > 0; n--) {
          if (before.slice(-n).join(' ') === words.slice(0, n).join(' ')) {
            shared = n;
            break;
          }
        }
        if (shared === words.length) continue;
        if (shared > 0) {
          const xPt = end(overlapped);
          run = { ...run, text: words.slice(shared).join(' '), xPt, wPt: Math.max(0, end(run) - xPt), leadingSpace: true };
        }
      }
    }
    kept.push(run);
  }
  return kept;
}

/**
 * Groups runs into lines (sizes in pt).
 *
 * @param options.spacesDrawn The page draws its spaces as glyphs (Chrome, Google Docs): a line's
 *   runs are joined in drawing order, which is reading order there (Devanagari is drawn in visual
 *   order, so left-to-right is not), and Devanagari words break only at drawn spaces.
 */
export function clusterRunsIntoLines(
  runs: readonly EmbeddedTextRun[],
  options: { spacesDrawn?: boolean } = {},
): EmbeddedTextRun[] {
  if (runs.length === 0) return [];

  // By baseline where known: runs of one line in fonts of different heights (Hindi and a Latin
  // comma) have different tops but one baseline.
  // A superscript sorts with the line it is raised in, not by its own higher baseline.
  const hosts = superscriptHostBaselines(runs);
  const baselineOf = (run: EmbeddedTextRun) => hosts.get(run) ?? run.baselineYPt ?? run.yPt + run.hPt;
  const sorted = leftToRightWithinBaselines(
    runs.slice().sort((a, b) => baselineOf(a) - baselineOf(b) || a.xPt - b.xPt),
    baselineOf,
  );
  const groups: EmbeddedTextRun[][] = [];

  for (const run of sorted) {
    const last = groups[groups.length - 1];
    if (!last) {
      groups.push([run]);
      continue;
    }
    const sample = last[0];
    const previous = last[last.length - 1];
    const yTolerance = Math.max(3, sample.hPt * LINE_Y_TOLERANCE_RATIO);
    const sameBaseline =
      Math.abs(run.yPt + run.hPt / 2 - (sample.yPt + sample.hPt / 2)) <= yTolerance ||
      (run.baselineYPt !== undefined &&
        sample.baselineYPt !== undefined &&
        Math.abs(run.baselineYPt - sample.baselineYPt) <= Math.max(1.5, 0.2 * Math.min(run.hPt, sample.hPt)));
    const horizontalGap = run.xPt - (previous.xPt + previous.wPt);
    const isSeparateColumn =
      horizontalGap >
      Math.max(previous.hPt, run.hPt) *
        (midDevanagariWord(previous, Boolean(options.spacesDrawn)) ? MID_WORD_COLUMN_GAP_RATIO : COLUMN_GAP_RATIO);
    const isHorizontalBacktrack =
      run.xPt < previous.xPt - Math.min(previous.hPt, run.hPt) * 0.25;

    // A run that starts with a vowel sign or virama, or follows a pre-base ि mark, continues the
    // word before it, however wide the gap pdf.js measured (CEN notices: 9 pt between क्र and ीमी).
    const continuesWord = (DEVANAGARI_SIGN_START.test(run.text) || previous.text.endsWith(PRE_BASE_MARK)) && !isHorizontalBacktrack;
    if (sameBaseline && (continuesWord || (!previous.hasEol && !isSeparateColumn && !isHorizontalBacktrack))) {
      last.push(run);
    } else {
      groups.push([run]);
    }
  }

  return groups.map((group) => {
    const ordered = options.spacesDrawn ? drawnLineOrder(group) : group.slice().sort((a, b) => a.xPt - b.xPt);
    const raised = superscriptRuns(ordered);
    const xPt = Math.min(...ordered.map((run) => run.xPt));
    const yPt = Math.min(...ordered.map((run) => run.yPt));
    const right = Math.max(...ordered.map((run) => run.xPt + run.wPt));
    const bottom = Math.max(...ordered.map((run) => run.yPt + run.hPt));
    const widest = ordered.reduce((a, b) => (b.wPt > a.wPt ? b : a));
    let text = ordered[0]?.text ?? '';
    const separators = [''];
    for (let index = 1; index < ordered.length; index += 1) {
      const [before, run] = [ordered[index - 1], ordered[index]];
      // A superscript right after its word (the st of 1st) is part of it, whatever pdf.js measured.
      const attached = raised.has(run) && run.xPt - (before.xPt + before.wPt) < SUPERSCRIPT_GAP * before.hPt;
      const separator = !attached && shouldInsertSpace(before, run, Boolean(options.spacesDrawn)) ? ' ' : '';
      separators.push(separator);
      text += `${separator}${ordered[index].text}`;
    }
    // No word starts with a vowel sign, virama or nukta: a space before one is a measuring gap.
    const lineText = reorderDevanagariMarks(text).normalize('NFC').replace(/\s+/gu, ' ').replace(DEVANAGARI_SIGN_AFTER_SPACE, '').trim();
    const spans = spansByLook(ordered, separators, lineText, raised);
    return {
      text: lineText,
      xPt,
      yPt,
      wPt: Math.max(4, right - xPt),
      hPt: Math.max(4, bottom - yPt),
      hasEol: ordered[ordered.length - 1]?.hasEol ?? false,
      leadingSpace: false,
      trailingSpace: false,
      baselineYPt: widest.baselineYPt,
      font: widest.font,
      ...(ordered.some((run) => run.repaired) ? { repaired: true } : {}),
      ...(spans ? { spans } : {}),
      ...(raised.size > 0 ? { fontSizePt: Math.max(...ordered.filter((run) => !raised.has(run)).map((run) => run.hPt)) } : {}),
    };
  }).sort((a, b) => {
    const centerDelta = a.yPt + a.hPt / 2 - (b.yPt + b.hPt / 2);
    const sameVisualLine =
      Math.abs(centerDelta) <= Math.max(3, Math.min(a.hPt, b.hPt) * LINE_Y_TOLERANCE_RATIO);
    return sameVisualLine ? a.xPt - b.xPt : a.yPt - b.yPt;
  });
}
