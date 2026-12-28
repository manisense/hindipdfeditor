import { PDFDocument } from '@cantoo/pdf-lib';
import * as Crypto from 'expo-crypto';
import * as Print from 'expo-print';
// expo-file-system's top-level `readAsStringAsync`/`getInfoAsync` are stubs that
// unconditionally throw in this SDK version (confirmed on a real device - see CHANGELOG) -
// the actual implementation now lives under the `/legacy` subpath.
import * as FileSystem from 'expo-file-system/legacy';

import { composeEditedPdf, type ComposedPage } from './composeEditedPdf';
import { documentHtml, type EmbeddedFontData } from './htmlCompositor';
import { PAGE_RASTER_SCALE, renderPage } from './pdfToImages';
import { isPageRendered, type DocumentState, type PageState } from '../state/editStore';

export type ExportProgress = {
  /** Number of isolated pages already printed and parse-back validated (unitless count). */
  completedPages: number;
  /** Total number of pages that will be printed (unitless count). */
  totalPages: number;
};

/**
 * Exports the edited document to a new PDF file. Never overwrites `doc.sourceUri` (AGENTS.md:
 * every export produces a new output file).
 *
 * Only edited and added pages go through Android's print pipeline (spec Section 8). The other
 * pages are copied from the source as they are, so their text stays sharp and searchable. If the
 * source can't be copied (some damaged files), every page is printed instead.
 *
 * @param doc Full in-memory document state. A printed page's own `widthPt`/`heightPt` is its
 *   size in the output.
 * @param embeddedFonts Validated base64 font data and exact CSS weight descriptors, keyed by
 *   family name and passed straight through to `documentHtml`.
 * @param onProgress Optional callback after each isolated page has been printed and validated.
 *   Both values are unitless page counts. It is never called before that page passes validation.
 * @returns `file://` URI of the newly written PDF, in the app cache.
 */
export async function exportPdf(
  doc: DocumentState,
  embeddedFonts: Record<string, EmbeddedFontData>,
  onProgress?: (progress: ExportProgress) => void,
): Promise<string> {
  if (doc.pages.length === 0) {
    throw new Error('exportPdf: document has no pages');
  }
  /** Printed page files by position in `doc.pages`; deleted once the output is written. */
  const printedUris = new Map<number, string>();
  const print = async (positions: number[]) => {
    const total = printedUris.size + positions.length;
    for (const position of positions) {
      printedUris.set(position, await printPage(doc, position, embeddedFonts));
      onProgress?.({ completedPages: printedUris.size, totalPages: total });
    }
  };
  const copied = (page: PageState) => page.sourcePageIndex !== undefined && page.edits.length === 0;

  try {
    const positions = doc.pages.map((_, position) => position);
    await print(positions.filter((position) => !copied(doc.pages[position])));

    if (doc.pages.some((page) => page.sourcePageIndex !== undefined)) {
      try {
        const composed = await Promise.all(
          doc.pages.map(async (page, position): Promise<ComposedPage> => {
            const uri = printedUris.get(position);
            if (uri === undefined) return { kind: 'source', sourceIndex: page.sourcePageIndex! };
            return {
              kind: 'printed',
              base64: await readBase64(uri),
              sourceIndex: page.sourcePageIndex,
            };
          }),
        );
        return await writeOutput(
          await composeEditedPdf(await readBase64(doc.sourceUri), composed),
          doc.pages.map((page) => (copied(page) ? null : page)),
        );
      } catch (error) {
        console.warn('exportPdf: the source could not be copied; printing every page', error);
      }
      await print(positions.filter((position) => !printedUris.has(position)));
    }

    const merged = await PDFDocument.create();
    for (const position of positions) {
      const source = await PDFDocument.load(await readBase64(printedUris.get(position)!));
      const [copiedPage] = await merged.copyPages(source, [0]);
      merged.addPage(copiedPage);
    }
    return await writeOutput(
      await merged.saveAsBase64(),
      doc.pages.map((page) => (isPageRendered(page) ? page : null)),
    );
  } finally {
    await Promise.all([...printedUris.values()].map(deleteQuietly));
  }
}

/**
 * Prints one page in an isolated WebView document and checks the result. A full-height multi-page
 * canvas plus page-break wrappers allowed WebView to allocate an extra sheet between real pages on
 * some documents and coupled every background image to one large HTML allocation. One page per
 * print has neither failure mode, supports mixed page sizes, and still delegates all text shaping
 * to Chromium/HarfBuzz.
 *
 * @param position Index into `doc.pages`.
 * @returns `file://` URI of a one-page PDF.
 */
async function printPage(
  doc: DocumentState,
  position: number,
  embeddedFonts: Record<string, EmbeddedFontData>,
): Promise<string> {
  let page = doc.pages[position];
  let ownRenderUri: string | null = null;
  try {
    if (!isPageRendered(page) && page.sourcePageIndex !== undefined) {
      const image = await renderPage(doc.sourceUri, page.sourcePageIndex, PAGE_RASTER_SCALE);
      ownRenderUri = image.uri;
      page = {
        ...page,
        widthPt: image.widthPt,
        heightPt: image.heightPt,
        backgroundImageUri: image.uri,
        imagePxWidth: image.pxWidth,
        imagePxHeight: image.pxHeight,
      };
    }
    const pageFontFamilies = new Set(
      page.edits.filter((edit) => edit.type === 'text').map((edit) => edit.fontFamily),
    );
    // Embed only fonts used on this isolated page. Besides reducing memory, this avoids
    // cross-font transparency-mask bugs observed when a static Devanagari face and an unused
    // variable face were embedded into the same Chromium print document.
    const pageEmbeddedFonts = Object.fromEntries(
      [...pageFontFamilies].map((family) => {
        const font = embeddedFonts[family];
        if (!font) throw new Error(`exportPdf: missing embedded font ${family}`);
        return [family, font];
      }),
    );
    const pageDoc: DocumentState = {
      ...doc,
      pageCount: 1,
      pages: [page],
      legacyFontWarnings: doc.legacyFontWarnings.filter(
        (warning) => warning.page === page.pageIndex,
      ),
    };
    const html = documentHtml(pageDoc, pageEmbeddedFonts, [await readBackgroundImageDataUrl(page)]);
    const { uri } = await Print.printToFileAsync({
      html,
      width: page.widthPt,
      height: page.heightPt,
    });
    try {
      await assertNonEmptyAndReopenable(uri, [page]);
    } catch (error) {
      await deleteQuietly(uri);
      throw error;
    }
    return uri;
  } finally {
    if (ownRenderUri) await deleteQuietly(ownRenderUri);
  }
}

/** Writes `base64` to a new cache file and checks it (`assertNonEmptyAndReopenable`). */
async function writeOutput(
  base64: string,
  expectedPages: readonly (PageState | null)[],
): Promise<string> {
  if (!FileSystem.cacheDirectory) {
    throw new Error('exportPdf: app cache directory is unavailable');
  }
  const uri = `${FileSystem.cacheDirectory}hindi-pdf-editor-${Crypto.randomUUID()}.pdf`;
  try {
    await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
    await assertNonEmptyAndReopenable(uri, expectedPages);
    return uri;
  } catch (error) {
    await deleteQuietly(uri);
    throw error;
  }
}

function readBase64(uri: string): Promise<string> {
  return FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
}

async function deleteQuietly(uri: string): Promise<void> {
  await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
}

/**
 * Reads a page's rasterized background image (`pdfToImages.ts`'s output - JPEG, see that
 * module's docstring) and returns it as a `data:` URI, so `htmlCompositor.ts` can inline it
 * directly. Confirmed on a real device that Android's print WebView renders a blank background
 * when given a `file://` URL - the same class of failure the font already had to work around
 * (spec Section 8) - so this can't be a plain path reference.
 */
async function readBackgroundImageDataUrl(page: PageState): Promise<string> {
  const base64 = await readBase64(page.backgroundImageUri);
  const mime = page.backgroundImageUri.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
  return `data:${mime};base64,${base64}`;
}

/**
 * Validates the exported file before the caller reports success (AGENTS.md: "a silently
 * corrupt export is worse than a visible error"). Confirms the file is non-empty and that
 * `@cantoo/pdf-lib` can re-parse it as a PDF - a basic parse-back check, not a full render.
 *
 * @param expectedPages One entry per page. A page's size (PDF points) is checked too; null is a
 *   page copied from the source, whose size is the source's own.
 */
async function assertNonEmptyAndReopenable(
  uri: string,
  expectedPages: readonly (PageState | null)[],
): Promise<void> {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists || info.size === 0) {
    throw new Error(`exportPdf: output file at ${uri} is missing or empty`);
  }
  const base64 = await readBase64(uri);
  try {
    const parsed = await PDFDocument.load(base64);
    if (parsed.getPageCount() !== expectedPages.length) {
      throw new Error(`expected ${expectedPages.length} page(s), found ${parsed.getPageCount()}`);
    }
    parsed.getPages().forEach((parsedPage, index) => {
      const expected = expectedPages[index];
      if (!expected) return;
      const actual = parsedPage.getSize();
      if (
        Math.abs(actual.width - expected.widthPt) > 1 ||
        Math.abs(actual.height - expected.heightPt) > 1
      ) {
        throw new Error(
          `page ${index + 1} size ${actual.width}x${actual.height} does not match ${expected.widthPt}x${expected.heightPt}pt`,
        );
      }
    });
  } catch (cause) {
    throw new Error(`exportPdf: output file at ${uri} could not be re-parsed as a PDF`, { cause });
  }
}
