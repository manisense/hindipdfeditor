/**
 * Edits in the document's own font. When a line drawn with an embedded TrueType font is replaced,
 * that font program is registered with the browser for the characters it can draw, so the edit is
 * previewed and exported in the original typeface instead of a look-alike. Characters the subset
 * lacks fall back per character to the bundled family. The source PDF is only read.
 *
 * Devanagari is left to the bundled fonts: subset fonts often drop the shaping rules (GSUB) that
 * conjuncts and matras need, and a shaping error here would not show up as an error anywhere.
 */
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFStream,
  type PDFDocument,
} from '@cantoo/pdf-lib';

import { fontCoverage, unicodeRange } from './fontCoverage';
import {
  baselineOffsetRatio,
  loadFontFor,
  measureTextWidthPt,
  type DevanagariFontFamily,
  type MatchedFontFamily,
  type OwnFontFamily,
} from './fontAsset';
import type { FontWeight } from './fontWeight';

/** Font resource names of a page, without the slash. */
export function pageFontNames(doc: PDFDocument, pageIndex: number): string[] {
  try {
    const fonts = doc.getPage(pageIndex).node.Resources()?.lookupMaybe(PDFName.of('Font'), PDFDict);
    return fonts ? fonts.keys().map((key) => key.decodeText()) : [];
  } catch {
    return [];
  }
}

/** A TrueType program embedded in a PDF. */
export type EmbeddedProgram = { bytes: Uint8Array };

function streamBytes(doc: PDFDocument, ref: unknown): Uint8Array | null {
  const stream = doc.context.lookup(ref as PDFRef);
  if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode();
  if (stream instanceof PDFStream) return stream.getContents();
  return null;
}

/**
 * The TrueType program of a page's font resource: a simple TrueType font, or a Type0 font whose
 * descendant is CIDFontType2, embedded as `FontFile2` (or as `FontFile3` of subtype OpenType).
 *
 * @param doc Loaded source document (only read).
 * @param pageIndex Zero-based page index.
 * @param resourceName Font resource name on that page, without the slash (e.g. `F1`).
 * @returns The program, or null when there is none to use.
 */
export function embeddedFontProgram(doc: PDFDocument, pageIndex: number, resourceName: string): EmbeddedProgram | null {
  try {
    const fonts = doc.getPage(pageIndex).node.Resources()?.lookupMaybe(PDFName.of('Font'), PDFDict);
    let font = fonts?.lookupMaybe(PDFName.of(resourceName), PDFDict);
    if (!font) return null;
    if (font.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() === 'Type0') {
      const descendant = font.lookupMaybe(PDFName.of('DescendantFonts'), PDFArray)?.lookup(0);
      if (!(descendant instanceof PDFDict)) return null;
      font = descendant;
    }
    const descriptor = font.lookupMaybe(PDFName.of('FontDescriptor'), PDFDict);
    if (!descriptor) return null;
    const file2 = descriptor.get(PDFName.of('FontFile2'));
    const file3 = descriptor.get(PDFName.of('FontFile3'));
    const opentype =
      file3 instanceof PDFRef &&
      doc.context.lookup(file3) instanceof PDFStream &&
      (doc.context.lookup(file3) as PDFStream).dict.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() === 'OpenType';
    const ref = file2 ?? (opentype ? file3 : undefined);
    if (!(ref instanceof PDFRef)) return null;
    const bytes = streamBytes(doc, ref);
    return bytes && bytes.byteLength >= 12 ? { bytes } : null;
  } catch {
    return null;
  }
}

const isDevanagari = (codePoint: number) =>
  (codePoint >= 0x0900 && codePoint <= 0x097f) ||
  (codePoint >= 0xa8e0 && codePoint <= 0xa8ff) ||
  (codePoint >= 0x1cd0 && codePoint <= 0x1cff) ||
  codePoint === 0x200c ||
  codePoint === 0x200d ||
  codePoint === 0x25cc;

/**
 * Characters of a font program the editor may draw with it: those it has outlines for, except
 * Devanagari (left to the bundled fonts, which shape it). Null when the font cannot be used.
 *
 * @param bytes sfnt font program.
 */
export function ownFontCharacters(bytes: Uint8Array): { codePoints: number[]; weightClass: number; italic: boolean } | null {
  const coverage = fontCoverage(bytes);
  if (!coverage) return null;
  const codePoints = coverage.codePoints.filter((codePoint) => !isDevanagari(codePoint));
  return codePoints.some((codePoint) => codePoint > 0x20) ? { ...coverage, codePoints } : null;
}

const registered = new Map<string, Promise<OwnFontFamily | null>>();

/** FNV-1a hash of a font program: the same program in any file registers once, others never collide by name. */
function fingerprint(bytes: Uint8Array): string {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193);
  return `${(hash >>> 0).toString(16)}-${bytes.byteLength.toString(16)}`;
}

/**
 * Registers an embedded font program with the browser and returns its family name, or null when
 * the font cannot be used. Each program is registered once per session.
 *
 * @param program Program from {@link embeddedFontProgram}.
 * @param fallback Bundled family for the characters the program lacks.
 */
export function registerOwnFont(
  program: EmbeddedProgram,
  fallback: DevanagariFontFamily | MatchedFontFamily,
): Promise<OwnFontFamily | null> {
  const cacheKey = `${fingerprint(program.bytes)}|${fallback}`;
  const cached = registered.get(cacheKey);
  if (cached) return cached;
  const pending = (async (): Promise<OwnFontFamily | null> => {
    const characters = ownFontCharacters(program.bytes);
    if (!characters || typeof FontFace === 'undefined' || typeof document === 'undefined') return null;
    // Named after the program, so a kept draft finds the same font when the file is opened again.
    const family: OwnFontFamily = `PdfOwn~${fallback}~${fingerprint(program.bytes)}`;
    try {
      const face = new FontFace(family, program.bytes.slice().buffer, {
        unicodeRange: unicodeRange(characters.codePoints),
        weight: String(characters.weightClass),
        style: characters.italic ? 'italic' : 'normal',
      });
      await face.load();
      document.fonts.add(face);
      return family;
    } catch (error) {
      console.warn('The PDF’s own font could not be loaded; using the bundled match', error);
      return null;
    }
  })();
  registered.set(cacheKey, pending);
  return pending;
}

/** Horizontal scales this close to 1 are dropped (unitless). */
const SCALE_EPSILON = 0.005;

/**
 * A replacement's geometry redone for the document's own font: the baseline stays where the
 * bundled family put it (on the original's), and the horizontal scale is adjusted so `sample`
 * keeps the width it had (the original line's width).
 *
 * @param text Replacement style; `fontSizePt` and `yPt` (box top) in pt, `scaleX` unitless.
 * @param own Registered own-font family.
 * @param sample The original line's text.
 */
export async function inOwnFont(
  text: { fontFamily: string; fontWeight: FontWeight; fontStyle?: 'italic'; fontSizePt: number; yPt: number; scaleX?: number },
  own: OwnFontFamily,
  sample: string,
): Promise<{ fontFamily: OwnFontFamily; yPt: number; scaleX?: number }> {
  await loadFontFor(sample, own, text.fontWeight, text.fontStyle);
  const before = await baselineOffsetRatio(text.fontFamily, text.fontWeight, text.fontStyle, sample);
  const after = await baselineOffsetRatio(own, text.fontWeight, text.fontStyle, sample);
  const yPt = before !== undefined && after !== undefined ? text.yPt + (before - after) * text.fontSizePt : text.yPt;
  const oldWidth = measureTextWidthPt(sample, text.fontFamily, text.fontWeight, text.fontSizePt);
  const newWidth = measureTextWidthPt(sample, own, text.fontWeight, text.fontSizePt);
  const scaleX = newWidth > 0 && oldWidth > 0 ? (text.scaleX ?? 1) * (oldWidth / newWidth) : text.scaleX;
  return {
    fontFamily: own,
    yPt,
    ...(scaleX !== undefined && Math.abs(scaleX - 1) > SCALE_EPSILON ? { scaleX } : {}),
  };
}
