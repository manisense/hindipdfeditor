import { PDFArray, PDFDict, PDFDocument, PDFName, type PDFPage } from '@cantoo/pdf-lib';

import { UNKNOWN_ENCODING_FONT_NAME } from './legacyEditingPolicy';

/**
 * Detects pages set in a pre-Unicode legacy Devanagari font (spec Section 9): KrutiDev,
 * Shivaji, Chanakya, DevLys, Walkman-Chanakya, Agra, Amar, and Shree Lipi. These fonts map Latin
 * keystrokes to Devanagari *shapes* purely visually - the stored bytes are plain
 * ASCII/Latin, not Unicode Devanagari code points - so editing or masking a page using one
 * of these fonts without warning first risks building on top of a text layer that's
 * already fundamentally mismatched with what's visually displayed.
 *
 * Read-only: uses `@cantoo/pdf-lib` only to inspect embedded font names, never to draw text
 * (see ADR 0003, ADR 0001).
 */

/** Prefixes compared without case, spaces, hyphens or underscores. */
const LEGACY_FONT_NAME_PREFIXES = [
  'KrutiDev',
  'Shivaji',
  'Chanakya',
  'DevLys',
  'Walkman-Chanakya',
  'Agra',
  'Amar',
  'ShreeDev',
  'ShreeLipi',
];

/** PDF font subsetting prepends a 6-uppercase-letter tag + `+`, e.g. `ABCDEF+KrutiDev010`. */
const SUBSET_TAG_PATTERN = /^[A-Z]{6}\+/;

/** A font name compared without case, spaces, hyphens or underscores ("Kruti Dev 010"). */
const compactName = (name: string) =>
  name
    .replace(SUBSET_TAG_PATTERN, '')
    .replace(/[\s_-]+/g, '')
    .toLowerCase();

/** True if `fontName` (as found in the PDF, subset tag and all) is a known legacy Devanagari font. */
export function isLegacyDevanagariFontName(fontName: string): boolean {
  const name = compactName(fontName);
  return LEGACY_FONT_NAME_PREFIXES.some((prefix) => name.startsWith(compactName(prefix)));
}

/** Reads a font dict's true PostScript name, checking every place a viewer would look. */
function readFontName(fontDict: PDFDict, doc: PDFDocument): string | undefined {
  const baseFont = fontDict.lookupMaybe(PDFName.of('BaseFont'), PDFName);
  if (baseFont) {
    return baseFont.decodeText();
  }

  const descriptor = fontDict.lookupMaybe(PDFName.of('FontDescriptor'), PDFDict);
  const descriptorName = descriptor?.lookupMaybe(PDFName.of('FontName'), PDFName);
  if (descriptorName) {
    return descriptorName.decodeText();
  }

  // Type0 (composite/CID) fonts often carry BaseFont/FontDescriptor on the descendant
  // font dict instead of the top-level Type0 dict.
  const descendants = fontDict.lookupMaybe(PDFName.of('DescendantFonts'), PDFArray);
  const firstDescendantRef = descendants?.asArray()[0];
  if (firstDescendantRef) {
    const descendant = doc.context.lookup(firstDescendantRef, PDFDict);
    return readFontName(descendant, doc);
  }

  return undefined;
}

/** Every distinct font name in `page`'s resources, and whether any font there has no name. */
export function getPageFontNames(
  page: PDFPage,
  doc: PDFDocument,
): { names: string[]; unnamed: boolean } {
  const resources = page.node.Resources();
  const fontDict = resources?.lookupMaybe(PDFName.of('Font'), PDFDict);
  if (!fontDict) {
    return { names: [], unnamed: false };
  }

  let unnamed = false;
  const names = new Set<string>();
  for (const [, fontRef] of fontDict.entries()) {
    const resolvedFontDict = doc.context.lookup(fontRef, PDFDict);
    const name = readFontName(resolvedFontDict, doc);
    if (name) {
      names.add(name);
    } else {
      unnamed = true;
    }
  }
  return { names: [...names], unnamed };
}

export type LegacyFontWarning = { page: number; fontName: string };

/**
 * Loads `pdfBytes` and returns one warning per (page, font name) pair that matches a known
 * legacy Devanagari font pattern. An empty array means no legacy fonts were detected - it
 * does not mean the document is guaranteed Unicode-safe if `PDFDocument.load` itself failed;
 * per AGENTS.md, callers must treat a thrown error here as "unknown encoding," not "safe to
 * proceed," and surface `LegacyFontWarning.tsx` accordingly rather than swallowing it.
 *
 * @param pdfBytes Either raw PDF bytes, or a base64-encoded string of them - `@cantoo/pdf-lib`'s
 *   `PDFDocument.load` accepts both natively. `App.tsx` reads a picked document via
 *   `expo-file-system/legacy`'s `readAsStringAsync(..., { encoding: Base64 })` (the same pattern
 *   `exportPdf.ts` already uses for its own re-parse check), so passing that base64 string
 *   straight through avoids a separate decode step app-side.
 */
export async function detectLegacyFonts(
  pdfBytes: Uint8Array | string,
): Promise<LegacyFontWarning[]> {
  const doc = await PDFDocument.load(pdfBytes);
  const warnings: LegacyFontWarning[] = [];

  doc.getPages().forEach((page, pageIndex) => {
    const { names, unnamed } = getPageFontNames(page, doc);
    if (unnamed) warnings.push({ page: pageIndex, fontName: UNKNOWN_ENCODING_FONT_NAME });
    for (const fontName of names) {
      if (isLegacyDevanagariFontName(fontName)) {
        warnings.push({ page: pageIndex, fontName });
      }
    }
  });

  return warnings;
}
