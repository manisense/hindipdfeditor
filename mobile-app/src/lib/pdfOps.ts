import { PDFDocument } from '@cantoo/pdf-lib';
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';

import { renderPage } from './pdfToImages';

/**
 * Reads a local file URI into a base64 string.
 */
async function readBase64(fileUri: string): Promise<string> {
  return await FileSystem.readAsStringAsync(fileUri, {
    encoding: FileSystem.EncodingType.Base64,
  });
}

/**
 * Reads a local file URI into a Uint8Array for @cantoo/pdf-lib.
 */
export async function uriToBytes(fileUri: string): Promise<Uint8Array> {
  const base64 = await readBase64(fileUri);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Saves PDF base64 string directly to a fresh unique output file in the sandboxed cache directory.
 */
export async function savePdfBase64ToCache(base64: string, prefix = 'output'): Promise<string> {
  const cacheDir = FileSystem.cacheDirectory;
  if (!cacheDir) throw new Error('File system cache directory unavailable');
  const targetUri = `${cacheDir}${prefix}-${Crypto.randomUUID()}.pdf`;

  await FileSystem.writeAsStringAsync(targetUri, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return targetUri;
}

/**
 * Saves PDF bytes to a fresh unique output file in the sandboxed cache directory.
 */
export async function savePdfBytesToCache(bytes: Uint8Array, prefix = 'output'): Promise<string> {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  const base64 = btoa(binary);
  return await savePdfBase64ToCache(base64, prefix);
}

/**
 * Loads a base64 source PDF for copying. The empty password opens files that are only locked
 * against changes; without it their pages are copied still encrypted and come out blank.
 * Throws when the file needs a password to open.
 */
async function loadSourcePdf(base64: string): Promise<PDFDocument> {
  return PDFDocument.load(base64, { password: '' });
}

/**
 * Merges multiple PDF files into one document in specified order.
 * Never mutates source documents.
 */
export async function mergePdfFiles(sourceUris: string[]): Promise<string> {
  if (sourceUris.length < 2) {
    throw new Error('Select at least two PDF files to merge');
  }

  const mergedDoc = await PDFDocument.create();
  for (const uri of sourceUris) {
    const base64 = await readBase64(uri);
    const srcDoc = await loadSourcePdf(base64);
    const copiedPages = await mergedDoc.copyPages(srcDoc, srcDoc.getPageIndices());
    for (const page of copiedPages) {
      mergedDoc.addPage(page);
    }
  }

  const outputBase64 = await mergedDoc.saveAsBase64();
  return await savePdfBase64ToCache(outputBase64, 'merged');
}

/**
 * Extracts specific 0-based page indices into a new PDF document.
 * Preserves the supplied page order, deduplicates indices, and validates bounds.
 *
 * @param sourceUri Local URI of the source PDF.
 * @param pageIndices 0-based page indices to extract (e.g. [0, 2, 4]).
 */
export async function extractPdfPages(sourceUri: string, pageIndices: number[]): Promise<string> {
  if (!pageIndices || pageIndices.length === 0) {
    throw new Error('extractPdfPages: at least one page index must be specified');
  }

  const base64 = await readBase64(sourceUri);
  const srcDoc = await loadSourcePdf(base64);
  const totalPages = srcDoc.getPageCount();

  const uniqueIndices: number[] = [];
  const seen = new Set<number>();
  for (const idx of pageIndices) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= totalPages) {
      throw new Error(`extractPdfPages: page index ${idx} is out of bounds (0..${totalPages - 1})`);
    }
    if (!seen.has(idx)) {
      seen.add(idx);
      uniqueIndices.push(idx);
    }
  }

  if (uniqueIndices.length === 0) {
    throw new Error('extractPdfPages: at least one unique valid page index must be specified');
  }

  const outDoc = await PDFDocument.create();
  const copiedPages = await outDoc.copyPages(srcDoc, uniqueIndices);
  for (const page of copiedPages) {
    outDoc.addPage(page);
  }

  const outputBase64 = await outDoc.saveAsBase64();
  return await savePdfBase64ToCache(outputBase64, 'split');
}

/** Render scale (px per PDF point) and JPEG quality (1 to 100, unitless) for compressed pages. */
export type CompressQuality = { scale: number; quality: number };

export type CompressedPdf = {
  uri: string;
  /** Size of the source file, in bytes; 0 when unknown. */
  originalBytes: number;
  /** Size of the new file, in bytes. */
  compressedBytes: number;
  /** True when the pages were only repacked, so their text can still be selected. */
  keepsText: boolean;
};

/**
 * Source size, in bytes, above which the lossless repack is skipped: it holds the whole file in
 * memory, while drawing pages one by one does not.
 */
const MAX_REPACK_BYTES = 40 * 1024 * 1024;

/** Size in bytes of the data a base64 string encodes (within 2 bytes). */
const base64Bytes = (base64: string) => Math.floor((base64.length * 3) / 4);

/**
 * The source saved again with its objects packed together. Null when it can't be parsed, or when
 * the pages found are not the `pageCount` pages the phone's renderer sees.
 */
async function repackPdf(sourceUri: string, pageCount: number): Promise<string | null> {
  try {
    const source = await loadSourcePdf(await readBase64(sourceUri));
    if (source.getPageCount() !== pageCount) return null;
    return await source.saveAsBase64();
  } catch (error) {
    console.warn('Could not repack the PDF; drawing its pages instead', error);
    return null;
  }
}

/**
 * Makes a smaller copy of a PDF: each page drawn as one JPEG, or the pages only repacked when
 * that is at least as small, because repacking keeps their text. Page sizes stay the same. The
 * copy can still be larger than the source, so compare the sizes before calling it smaller.
 *
 * @param pageCount Number of pages in the source.
 * @param onPage Called before each page is drawn, with its 1-based number. Throw from it to stop.
 */
export async function compressPdfFile(
  sourceUri: string,
  pageCount: number,
  { scale, quality }: CompressQuality,
  onPage?: (page: number) => void,
): Promise<CompressedPdf> {
  const info = await FileSystem.getInfoAsync(sourceUri);
  const originalBytes = info.exists && typeof info.size === 'number' ? info.size : 0;
  const repacked = originalBytes <= MAX_REPACK_BYTES ? await repackPdf(sourceUri, pageCount) : null;
  const limitBytes = repacked ? base64Bytes(repacked) : Infinity;

  const drawn = await drawPagesAsJpegs(
    sourceUri,
    pageCount,
    { scale, quality },
    limitBytes,
    onPage,
  );
  const keepsText = repacked !== null && (drawn === null || base64Bytes(drawn) >= limitBytes);
  const output = keepsText ? repacked : drawn;
  if (output === null) throw new Error('Compression produced no output');
  return {
    uri: await savePdfBase64ToCache(output, 'compressed'),
    originalBytes,
    compressedBytes: base64Bytes(output),
    keepsText,
  };
}

/** A PDF (base64) of page pictures; null as soon as the pictures pass `limitBytes` bytes. */
async function drawPagesAsJpegs(
  sourceUri: string,
  pageCount: number,
  { scale, quality }: CompressQuality,
  limitBytes: number,
  onPage?: (page: number) => void,
): Promise<string | null> {
  const outDoc = await PDFDocument.create();
  let drawnBytes = 0;
  for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
    onPage?.(pageIndex + 1);
    const image = await renderPage(sourceUri, pageIndex, scale, quality);
    const jpegBase64 = await readBase64(image.uri).finally(() =>
      FileSystem.deleteAsync(image.uri, { idempotent: true }).catch(() => undefined),
    );
    drawnBytes += base64Bytes(jpegBase64);
    if (drawnBytes > limitBytes) return null;
    const { widthPt, heightPt } = image;
    outDoc.addPage([widthPt, heightPt]).drawImage(await outDoc.embedJpg(jpegBase64), {
      x: 0,
      y: 0,
      width: widthPt,
      height: heightPt,
    });
  }
  return outDoc.saveAsBase64();
}
