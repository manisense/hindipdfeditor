import { detectAlignedTables } from './alignedTables';
import { tidySerialHeading } from './cellReading';
import { cellFills, cellPieces, missedRows } from './cellRows';
import { buildWordDocument, type WordDocumentOptions, type WordPage } from './pdfToWord';
import {
  isEnglishOcrJunk,
  isInvisibleTextOverScanImage,
  isPureScanImageLayout,
  isSparseInvisibleDevanagariSample,
} from './invisibleOcrLayer';
import { isHorizontalTextTransform } from './pdfTextExtract';
import { detectLegacyFonts, isConvertibleLegacyFont } from './legacyFontDetector';
import { detectTextLines, ocrPoolSize, readAreas } from './ocr';
import { tableCellSizes, withHeadingSizes } from './ocrLineGeometry';
import { mayShowText, type PtBox } from './pdfImageRects';
import { getPageCount, getPageSize, renderPage, renderPageCanvas, setPdfBytes } from './pdfToImages';
import type { ColorBox, Ruling } from './pdfRulings';
import { withoutPageFrames } from './pageFrames';
import { scannedPage } from './pageTables';
import {
  filterScanPictures,
  mapPageBoxToUpright,
  type OcrRotation,
} from './rotatedScanOcr';
import { detectRunningHeadersFooters } from './runningHeaders';
import { isColouredInk, overlaps, scanGraphics, withScanLooks, type PagePixels, type ScanPicture } from './scanGraphics';
import { withUnderlines } from './textUnderline';
import { missingGlyphPagesOf, sharedPdfDocument } from './sharedPdfDocument';
import { OPS, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { detectBoxes, detectTables, type DetectedTable } from './tableDetect';
import { pageBlocks, pageMargins, textBoxes, type WordPicture } from './wordLayout';
import type { OcrLine, PageState } from './model';

/** Scale pages are rendered at for reading, in px per PDF point (as the editor uses). */
const READ_PX_PER_PT = 2;

export type PdfToWordResult = {
  blob: Blob;
  pages: number;
  emptyPages: number;
  /**
   * Pages (1-based) that needed OCR but were not read (the OCR limit was reached, or OCR was off
   * for a legacy font or Hindi the PDF does not map to Unicode).
   */
  unreadPages: number[];
  /**
   * Pages (1-based) whose PDF draws some text as empty boxes (a font without those letters), so
   * that text is not in the file and is left out.
   */
  missingGlyphPages: number[];
};

/**
 * When pages are read with OCR. `auto`: only pages that need it (scans, text the PDF does not map
 * to Unicode, legacy fonts that cannot be converted). `off`: never; scanned pages come out empty.
 * `all`: every page, for PDFs whose text copies out garbled.
 */
export type OcrChoice = 'auto' | 'off' | 'all';

/** OCR settings for one conversion. */
export type PdfToWordOptions = {
  ocr: OcrChoice;
  /** Most pages read whole with OCR (see `ocrPageLimit`). */
  ocrPageLimit: number;
  /** Zero-based pages to convert, in order; all pages when absent. */
  pages?: readonly number[];
  /** Stops the conversion between pages (it then rejects with an `AbortError`). */
  signal?: AbortSignal;
  /**
   * Pages finished by an earlier, interrupted run of the same job (by position in the job), and
   * where to keep each newly finished page, so a stopped conversion can continue.
   */
  resume?: {
    saved: ReadonlyMap<number, { page: WordPage; unread: boolean }>;
    save: (slot: number, saved: { page: WordPage; unread: boolean }) => Promise<void>;
  };
};

/**
 * Pages of trusted Hindi fonts between OCR spot checks. The editor checks every 8th page; a long
 * conversion checks fewer, since a font has already matched OCR on its first pages.
 */
const CONVERSION_SPOT_CHECK_EVERY = 64;

/**
 * Converts a PDF to an editable Word file in the browser. Each page's text is read the way the
 * editor reads it: the PDF's own text where it is reliable (checked against OCR for Hindi, with
 * unmapped glyphs repaired and KrutiDev converted to Unicode), OCR for scans and for legacy fonts
 * that cannot be converted. Lines become paragraphs with their size, weight and alignment, and
 * tables become Word tables (ruled ones, and ones aligned by space), and pictures (logos, photos, stamps) are placed in reading
 * order. Exact positions are not kept.
 *
 * @param options When to use OCR, and how many pages it may read.
 * @param onProgress Called after each page with pages done and total.
 */
export async function convertPdfToWord(
  bytes: Uint8Array,
  options: PdfToWordOptions,
  onProgress: (done: number, total: number) => void,
): Promise<PdfToWordResult> {
  setPdfBytes(bytes);
  const pageCount = await getPageCount();
  const chosen = options.pages?.filter((index) => index >= 0 && index < pageCount) ?? Array.from({ length: pageCount }, (_, i) => i);
  const total = chosen.length;
  // Fails closed: an unreadable font table means every page is read from its image.
  const warnings = await detectLegacyFonts(bytes.slice()).catch(() => null);
  type RawPage = {
    widthPt: number;
    heightPt: number;
    lines: OcrLine[];
    tables: DetectedTable[];
    pictures: WordPicture[];
    /** Pictures laid at their place behind the text (stamps, signatures). */
    overlays: WordPicture[];
    /** Coloured filled rectangles (cell shading, bands), in pt. */
    fills: ColorBox[];
  };

  /** A page for the Word document from what was read on it, with `lines` as its body text. */
  const wordPageOf = (raw: RawPage, lines: OcrLine[]): WordPage => ({
    widthPt: raw.widthPt,
    heightPt: raw.heightPt,
    margins: pageMargins(lines, raw.tables, raw.widthPt, raw.heightPt),
    blocks: pageBlocks(lines, raw.widthPt, raw.tables, raw.pictures, raw.fills),
    ...(raw.overlays.length > 0 ? { overlays: raw.overlays } : {}),
  });

  // Pages are read side by side, one per OCR worker, and kept in page order.
  const pages: WordPage[] = new Array<WordPage>(total);
  const rawPages: (RawPage | null)[] = new Array<RawPage | null>(total).fill(null);
  let next = 0;
  let done = 0;
  let ocrPages = 0;
  const unread = new Set<number>();
  /** Takes one page from the OCR budget, or notes the page as unread when OCR is off or spent. */
  const allowPageOcr = (pageIndex: number) => (): boolean => {
    if (options.ocr !== 'off' && ocrPages < options.ocrPageLimit) {
      ocrPages += 1;
      return true;
    }
    unread.add(pageIndex);
    return false;
  };
  const readPage = async (pageIndex: number): Promise<RawPage> => {
    const size = await getPageSize(pageIndex, READ_PX_PER_PT);
    const page: PageState = {
      pageIndex,
      widthPt: size.pxWidth / READ_PX_PER_PT,
      heightPt: size.pxHeight / READ_PX_PER_PT,
      // Drawn only if the page needs OCR: digital pages are read from their text.
      backgroundImageUri: '',
      imagePxWidth: size.pxWidth,
      imagePxHeight: size.pxHeight,
      edits: [],
      ocrLines: [],
    };
    const legacy = warnings?.filter((warning) => warning.page === pageIndex) ?? [];
    const unconvertible = warnings === null || legacy.some((warning) => !isConvertibleLegacyFont(warning.fontName));
    const render = async () => {
      const image = await renderPage(pageIndex, READ_PX_PER_PT);
      return { backgroundImageUri: image.uri, imagePxWidth: image.pxWidth, imagePxHeight: image.pxHeight };
    };
    const rulings: Ruling[] = [];
    const fills: ColorBox[] = [];
    const pictureBoxes: PtBox[] = [];
    const allow = allowPageOcr(pageIndex);
    // Text in a legacy font that cannot be converted must not be used; without OCR the page is unread.
    if (unconvertible && !allow()) {
      return { widthPt: page.widthPt, heightPt: page.heightPt, lines: [], tables: [], pictures: [], overlays: [], fills: [] };
    }
    const forceOcr = unconvertible || (options.ocr === 'all' && allow());
    const detected = await detectTextLines(page, {
      forceOcr,
      ocr: options.ocr === 'off' ? 'off' : undefined,
      allowPageOcr: forceOcr ? undefined : allow,
      spotCheckEvery: CONVERSION_SPOT_CHECK_EVERY,
      convertLegacy: legacy.length > 0,
      render,
      readTextImages: true,
      readSymbols: true,
      rulings,
      fills,
      pictures: pictureBoxes,
    });
    // PDFs draw underlines as lines of their own: they are found from the rulings under the text.
    const lines = withUnderlines(detected, rulings);
    // Without OCR, Hindi the PDF does not map to Unicode is missing letters: list the page.
    if (options.ocr === 'off' && lines.some((line) => line.source === 'embedded-degraded')) unread.add(pageIndex);
    // Only a scanned page's own image is dropped; a designed page keeps its photos.
    const keptPictureBoxes =
      pictureBoxes.length > 0 && (await isScannedPage(bytes, pageIndex))
        ? filterScanPictures(pictureBoxes, lines, page)
        : pictureBoxes;
    let pictures = await cutPictures(pageIndex, keptPictureBoxes);
    let overlays: WordPicture[] = [];
    const rotation: OcrRotation | undefined =
      lines.length > 0 && lines.every((line) => line.rotation !== undefined && line.rotation === lines[0].rotation)
        ? lines[0].rotation
        : undefined;
    const layoutWidthPt = rotation ? page.heightPt : page.widthPt;
    const layoutHeightPt = rotation ? page.widthPt : page.heightPt;
    let pageLines = rotation
      ? lines.map((line) => ({
          ...line,
          ...mapPageBoxToUpright(line, page.widthPt, page.heightPt, rotation),
          ...(line.uprightBaselineYPt !== undefined ? { baselineYPt: line.uprightBaselineYPt } : {}),
        }))
      : lines;
    // A scan has no drawn lines to read: find its tables in the page image and read each cell.
    const drawn = detectTables(rulings);
    const scan =
      drawn.length === 0 && pageLines.length > 0 && pageLines.every((line) => line.source === 'ocr')
        ? await scannedPage(pageIndex, rotation)
        : undefined;
    let marks: PtBox[] = [];
    let tables = withoutPageFrames(scan?.tables ?? drawn, pageLines, layoutWidthPt, layoutHeightPt);
    if (scan) {
      // Its logos, photos and stamps are part of the same image: they are found in its pixels.
      if (!rotation) {
        const graphics = scanGraphics(scan.pixels, pageLines, scan.rulings, scan.boxes, tables);
        pageLines = graphics.lines;
        marks = graphics.pictures.filter((picture) => picture.mark);
        const floats = (picture: ScanPicture) => picture.mark || besideText(picture, pageLines, tables);
        const covers = (picture: ScanPicture) => [...pageLines, ...tables].some((box) => overlaps(picture, box));
        pictures = await cutPictures(pageIndex, graphics.pictures.filter((picture) => !floats(picture)));
        overlays = await cutPictures(
          pageIndex,
          graphics.pictures.filter(floats).map((picture) => ({ ...picture, overlay: picture.mark && covers(picture) ? ('mark' as const) : ('whole' as const) })),
        );
        const missed = await missedLines(pageIndex, scan.pixels, pageLines, tables, graphics.pictures, scan.rulings);
        pageLines = [...pageLines, ...missed].sort((a, b) => a.yPt - b.yPt);
      }
    }
    // Tesseract undersizes a short heading among smaller lines (see withHeadingSizes).
    pageLines = withHeadingSizes(pageLines);
    if (scan) {
      pageLines = withoutStampSizes(pageLines, marks);
      if (tables.length > 0) {
        pageLines = await withCellText(pageIndex, scan.pixels, pageLines, tables, rotation);
        // What is left of a page frame around a strip of paper is not a table.
        tables = tables.filter((table) => table.rows.length > 2 || pageLines.some((line) => overlaps(table, line)));
      }
      pageLines = withUnderlines(withScanLooks(scan.pixels, withBullets(pageLines)), scan.rulings);
      if (!rotation) fills.push(...cellFills(scan.pixels, tables.flatMap((table) => table.cells)));
    }
    // Boxes drawn around text (a framed note) keep their frame as a one-cell table.
    if (!rotation) tables = [...tables, ...textBoxes(detectBoxes(rulings), pageLines, tables, page.widthPt, page.heightPt)];
    // Tables without drawn lines, found from how their text lines up.
    tables = [...tables, ...detectAlignedTables(pageLines, tables)].sort((a, b) => a.yPt - b.yPt);
    return {
      widthPt: layoutWidthPt,
      heightPt: layoutHeightPt,
      lines: pageLines,
      tables,
      pictures: rotation ? [] : pictures,
      overlays,
      fills: rotation ? [] : fills,
    };
  };
  const lanes = Math.max(1, Math.min(total, ocrPoolSize()));
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      while (next < total) {
        options.signal?.throwIfAborted();
        const slot = next++;
        const kept = options.resume?.saved.get(slot);
        if (kept) {
          pages[slot] = kept.page;
          if (kept.unread) unread.add(chosen[slot]);
        } else {
          const raw = await readPage(chosen[slot]);
          rawPages[slot] = raw;
          if (options.resume) {
            const provisional = wordPageOf(raw, raw.lines);
            pages[slot] = provisional;
            await options.resume.save(slot, { page: provisional, unread: unread.has(chosen[slot]) });
          }
        }
        done += 1;
        onProgress(done, total);
      }
    }),
  );

  let docOptions: WordDocumentOptions | undefined;
  const allRaw = rawPages.every((raw): raw is RawPage => raw !== null);
  if (allRaw) {
    const running = detectRunningHeadersFooters(rawPages);
    for (let i = 0; i < total; i += 1) {
      const raw = rawPages[i];
      const omitted = running.omittedPerPage[i];
      const bodyLines = omitted.size > 0 ? raw.lines.filter((line) => !omitted.has(line)) : raw.lines;
      pages[i] = wordPageOf(raw, bodyLines);
    }
    if (running.header.length > 0 || running.footer.length > 0) {
      docOptions = { header: running.header, footer: running.footer };
    }
  } else {
    for (let i = 0; i < total; i += 1) {
      const raw = rawPages[i];
      if (raw && !pages[i]) {
        pages[i] = wordPageOf(raw, raw.lines);
      }
    }
  }

  const emptyPages = pages.filter((page) => page.blocks.length === 0).length;
  const missingGlyph = new Set(await missingGlyphPagesOf(bytes));
  return {
    blob: await buildWordDocument(pages, docOptions),
    pages: total,
    emptyPages,
    unreadPages: [...unread].sort((a, b) => a - b).map((index) => index + 1),
    missingGlyphPages: chosen.filter((index) => missingGlyph.has(index)).map((index) => index + 1),
  };
}

/** Render scale for pictures, in px per pt (144 dpi: sharp in Word, small files). */
const PICTURE_PX_PER_PT = 2;
/** JPEG quality for pictures. */
const PICTURE_QUALITY = 0.88;

/**
 * Cuts pictures out of one render of the page, as JPEGs, so masked and transparent images look
 * exactly as they do on the page (over white).
 *
 * Pictures laid behind the text (`overlay`) are PNGs with the paper clear; a stamp or signature
 * over other content (`mark`) keeps only its coloured ink, so text it covers is not repeated.
 *
 * @param boxes Picture boxes, in pt (top-left origin).
 */
async function cutPictures(pageIndex: number, boxes: readonly (PtBox & { overlay?: 'mark' | 'whole' })[]): Promise<WordPicture[]> {
  if (boxes.length === 0) return [];
  const canvas = await renderPageCanvas(pageIndex, PICTURE_PX_PER_PT);
  const pictures: WordPicture[] = [];
  for (const box of boxes) {
    const crop = document.createElement('canvas');
    crop.width = Math.max(1, Math.round(box.wPt * PICTURE_PX_PER_PT));
    crop.height = Math.max(1, Math.round(box.hPt * PICTURE_PX_PER_PT));
    const context = crop.getContext('2d');
    if (!context) continue;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, crop.width, crop.height);
    context.drawImage(canvas, box.xPt * PICTURE_PX_PER_PT, box.yPt * PICTURE_PX_PER_PT, crop.width, crop.height, 0, 0, crop.width, crop.height);
    if (box.overlay) {
      const pixels = context.getImageData(0, 0, crop.width, crop.height);
      clearPaper(pixels.data, box.overlay === 'mark');
      context.putImageData(pixels, 0, 0);
    }
    const blob = await new Promise<Blob | null>((resolve) => crop.toBlob(resolve, box.overlay ? 'image/png' : 'image/jpeg', PICTURE_QUALITY));
    if (!blob) continue;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const { xPt, yPt, wPt, hPt } = box;
    pictures.push({ xPt, yPt, wPt, hPt, ...(box.overlay ? { png: bytes } : { jpeg: bytes }) });
  }
  return pictures;
}

/** What OCR reads a round bullet as, at the start of an English line. */
const BULLET_MISREAD = /^[«¢©®°+*]\s*(?=[A-Z(])/u;

/**
 * A page's lines with misread bullets put right. Bullets come in lists: one such line alone is a
 * copyright notice or a footnote ("* Conditions apply") and keeps its sign.
 */
export function withBullets(lines: readonly OcrLine[]): OcrLine[] {
  if (lines.filter((line) => BULLET_MISREAD.test(line.text)).length < 2) return [...lines];
  return lines.map((line) => ({ ...line, text: line.text.replace(BULLET_MISREAD, '• ') }));
}

/** A line under a stamp this many times the page's usual size was sized by the stamp. */
const STAMPED_SIZE = 1.5;

/** Lines a stamp or signature touches, with a size it stretched brought back to the page's usual. */
function withoutStampSizes(lines: readonly OcrLine[], marks: readonly PtBox[]): OcrLine[] {
  const sizes = lines.flatMap((line) => line.fontSizePt ?? []).sort((a, b) => a - b);
  const usual = sizes[sizes.length >> 1];
  return lines.map((line) =>
    line.fontSizePt !== undefined && line.fontSizePt > STAMPED_SIZE * usual && marks.some((mark) => overlaps(mark, line))
      ? { ...line, fontSizePt: usual }
      : line,
  );
}

/** Whether a picture outside tables has text level with it: in the flow it would push that text down. */
function besideText(picture: PtBox, lines: readonly OcrLine[], tables: readonly DetectedTable[]): boolean {
  const [x, y] = [picture.xPt + picture.wPt / 2, picture.yPt + picture.hPt / 2];
  if (tables.some((t) => x >= t.xPt && x <= t.xPt + t.wPt && y >= t.yPt && y <= t.yPt + t.hPt)) return false;
  return lines.some((line) => {
    const middle = line.yPt + line.hPt / 2;
    return middle > picture.yPt && middle < picture.yPt + picture.hPt;
  });
}

/** Ink fainter than this (0–1) is the scan's off-white paper. */
const PAPER_ALPHA = 0.08;

/**
 * Makes the paper of a picture clear, keeping its ink's look over white.
 *
 * @param rgba Pixels, changed in place.
 * @param colouredOnly Clear black ink too.
 */
function clearPaper(rgba: Uint8ClampedArray, colouredOnly: boolean): void {
  for (let k = 0; k < rgba.length; k += 4) {
    const alpha = 1 - Math.min(rgba[k], rgba[k + 1], rgba[k + 2]) / 255;
    if (alpha < PAPER_ALPHA || (colouredOnly && !isColouredInk(rgba, k))) {
      rgba[k + 3] = 0;
      continue;
    }
    for (let c = 0; c < 3; c++) rgba[k + c] = Math.round((rgba[k + c] - 255 * (1 - alpha)) / alpha);
    rgba[k + 3] = Math.round(alpha * 255);
  }
}

/** How far inside its borders a cell is read, in pt, so border pixels are not read as text. */
const CELL_INSET_PT = 3;

/** Whether a page's images are a scan (see `isPureScanImageLayout`). */
async function isScannedPage(bytes: Uint8Array, pageIndex: number): Promise<boolean> {
  const page = await (await sharedPdfDocument(bytes)).getPage(pageIndex + 1);
  const operators = await page.getOperatorList();
  return isPureScanImageLayout(operators.fnArray, operators.argsArray, page.getViewport({ scale: 1 }), OPS);
}

/**
 * The page's lines with every line inside a table replaced by its cell's own reading: full-page
 * OCR runs a table row across its cells, while each cell read alone keeps its text in place. A
 * piece of a cell that reads as nothing on its own keeps the page's reading of it.
 */
async function withCellText(
  pageIndex: number,
  pixels: PagePixels,
  lines: readonly OcrLine[],
  tables: readonly DetectedTable[],
  rotation?: OcrRotation,
): Promise<OcrLine[]> {
  const inside = (line: OcrLine) => {
    const x = line.xPt + line.wPt / 2;
    const y = line.yPt + line.hPt / 2;
    return tables.some((t) => x >= t.xPt && x <= t.xPt + t.wPt && y >= t.yPt && y <= t.yPt + t.hPt);
  };
  // Each row of a cell is read on its own; blank cells are not read at all.
  const pieces = tables.flatMap((table, tableIndex) =>
    table.cells.flatMap((cell) => {
      const area = {
        xPt: cell.xPt + CELL_INSET_PT,
        yPt: cell.yPt + CELL_INSET_PT,
        wPt: Math.max(1, cell.wPt - 2 * CELL_INSET_PT),
        hPt: Math.max(1, cell.hPt - 2 * CELL_INSET_PT),
      };
      return cellPieces(pixels, area).map((ink) => ({ ink, tableIndex }));
    }),
  );
  const readSizes: (number | undefined)[] = [];
  const texts = await readAreas(
    pageIndex,
    pieces.map(({ ink }) => ink),
    rotation,
    readSizes,
    { english: readsEnglish(lines), tight: true, minConfidence: MIN_ROW_CONFIDENCE },
  );
  // Font sizes from each piece's own OCR rows, as body text gets them (see tableCellSizes).
  const sizes = tableCellSizes(pieces.map((_, i) => readSizes[i]), pieces.map(({ tableIndex }) => tableIndex));
  const cellLines = pieces.flatMap(({ ink }, i): OcrLine[] => {
    const read = texts[i]?.trim();
    if (!read) return [];
    const { xPt, yPt, wPt, hPt } = ink;
    const fontSizePt = sizes[i];
    return [
      {
        id: crypto.randomUUID(),
        text: tidySerialHeading(read),
        xPt,
        yPt,
        wPt,
        hPt,
        ...(fontSizePt !== undefined ? { fontSizePt } : {}),
        source: 'ocr',
      },
    ];
  });
  const unread = pieces.flatMap(({ ink }, i) => (texts[i]?.trim() ? [] : [ink]));
  return [...lines.filter((line) => !inside(line) || unread.some((ink) => readsPiece(line, ink))), ...cellLines];
}

/** Lowest confidence (0–100) at which the page's reading stands in for a cell that read as nothing. */
const MIN_STAND_IN_CONFIDENCE = 60;
/** Such a line is at most this many times the width of the cell's ink: wider ones ran across cells. */
const STAND_IN_WIDTH = 1.25;

/** Whether a line of the page's OCR is a sure reading of one piece of a cell, and of nothing else. */
export function readsPiece(line: OcrLine, ink: PtBox): boolean {
  const middle = { x: line.xPt + line.wPt / 2, y: line.yPt + line.hPt / 2 };
  return (
    (line.confidence ?? 0) >= MIN_STAND_IN_CONFIDENCE &&
    line.wPt <= STAND_IN_WIDTH * ink.wPt &&
    middle.x > ink.xPt &&
    middle.x < ink.xPt + ink.wPt &&
    middle.y > ink.yPt &&
    middle.y < ink.yPt + ink.hPt
  );
}

/** A page with this many lines read and no Hindi among them is English. */
const ENGLISH_PAGE_LINES = 8;

const readsEnglish = (lines: readonly OcrLine[]) =>
  lines.length >= ENGLISH_PAGE_LINES && !lines.some((line) => /[\u0904-\u0939]/u.test(line.text));

/**
 * Rows found by their ink are kept when read this surely (0–100): the ink is known to be a row of
 * text's height, so an unsure reading beats losing the row.
 */
const MIN_ROW_CONFIDENCE = 40;
/** How far around a ruled line its ink reaches, in pt. */
const RULING_COVER_PT = 2;
/** A row read where the page's OCR saw none has at least this many letters or digits. */
const MIN_MISSED_LETTERS = 4;

/** Lines of a scanned page that OCR of the whole page passed over, each read on its own. */
async function missedLines(
  pageIndex: number,
  pixels: PagePixels,
  lines: readonly OcrLine[],
  tables: readonly DetectedTable[],
  pictures: readonly ScanPicture[],
  rulings: readonly Ruling[],
): Promise<OcrLine[]> {
  const borders = rulings.map((r) => {
    const [along, across] = [r.to - r.from, 2 * RULING_COVER_PT];
    return r.horizontal
      ? { xPt: r.from, yPt: r.at - RULING_COVER_PT, wPt: along, hPt: across }
      : { xPt: r.at - RULING_COVER_PT, yPt: r.from, wPt: across, hPt: along };
  });
  const [marks, drawings] = [pictures.filter((picture) => picture.mark), pictures.filter((picture) => !picture.mark)];
  const rows = missedRows(pixels, lines, [...tables, ...drawings], [...borders, ...marks]);
  const sizes: (number | undefined)[] = [];
  const texts = await readAreas(pageIndex, rows, undefined, sizes, { english: readsEnglish(lines), tight: true, minConfidence: MIN_ROW_CONFIDENCE });
  return rows.flatMap((row, i): OcrLine[] => {
    const text = texts[i]?.trim() ?? '';
    if ((text.match(/[\p{L}\p{N}]/gu) ?? []).length < MIN_MISSED_LETTERS) return [];
    const fontSizePt = sizes[i];
    return [{ id: crypto.randomUUID(), text, ...row, ...(fontSizePt !== undefined ? { fontSizePt } : {}), source: 'ocr' }];
  });
}

/** What a quick look at a PDF's text layer found (see {@link sampleTextLayer}). */
export type TextLayerSample = {
  pages: number;
  sampled: number;
  /** Sampled pages with no text layer that show something to read (scans); blank pages are not counted. */
  withoutText: number;
};

/**
 * Looks at up to `samples` pages spread through the PDF for selectable text, so the screen can
 * say before converting how many pages will need OCR. Reads text only, no images: a few ms a page.
 *
 * @param samples Most pages looked at.
 */
export async function sampleTextLayer(bytes: Uint8Array, samples = 12): Promise<TextLayerSample> {
  const doc = await sharedPdfDocument(bytes);
  const pages = doc.numPages;
  const picks = [...new Set(Array.from({ length: Math.min(samples, pages) }, (_, i) => Math.floor((i * pages) / Math.min(samples, pages))))];
  let withoutText = 0;
  for (const index of picks) {
    const page = await doc.getPage(index + 1);
    const content = await page.getTextContent();
    const hasText = content.items.some((item) => 'str' in item && /\S/u.test(item.str));
    if (!hasText) {
      if (mayShowText((await page.getOperatorList()).fnArray, OPS)) withoutText += 1;
    } else {
      const text = content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
      const viewport = page.getViewport({ scale: 1 });
      let suspectInvisible = isEnglishOcrJunk(text);
      if (!suspectInvisible) {
        let horizontalWords = 0;
        for (const item of content.items) {
          if (!('str' in item) || !/\S/u.test(item.str)) continue;
          if (!isHorizontalTextTransform(Util.transform(viewport.transform, item.transform))) continue;
          horizontalWords += item.str.trim().split(/\s+/u).length;
        }
        suspectInvisible = isSparseInvisibleDevanagariSample(text, horizontalWords);
      }
      if (suspectInvisible) {
        const operators = await page.getOperatorList();
        if (isInvisibleTextOverScanImage(operators.fnArray, operators.argsArray, viewport, OPS)) {
          withoutText += 1;
        }
      }
    }
    page.cleanup();
  }
  return { pages, sampled: picks.length, withoutText };
}
