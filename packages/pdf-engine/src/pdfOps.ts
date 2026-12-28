import { PDFDocument } from "@cantoo/pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { pdfjsDocumentParams } from './pdfjsParams';

import { validatePdfBytes } from "./pdfValidation";
import { downloadPdfBlob } from "./exportPdf";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

/** Reads a File into a Uint8Array for pdf-lib. */
export async function fileToBytes(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

/**
 * Loads a source PDF for copying. The empty password opens files that are only locked against
 * changes (common for government notices); without it their pages are copied still encrypted and
 * come out blank. Throws when the file needs a password to open.
 */
async function loadSourcePdf(bytes: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { password: "" });
}

/** Triggers a browser download for raw PDF bytes. */
export function downloadPdfBytes(bytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy], { type: "application/pdf" });
  downloadPdfBlob(blob, filename);
}

/**
 * Merges multiple PDF files into one document (page order follows input order).
 * Never mutates the source files.
 */
export async function mergePdfFiles(files: File[]): Promise<Uint8Array> {
  if (files.length < 2) {
    throw new Error("Select at least two PDF files to merge");
  }
  const merged = await PDFDocument.create();
  for (const file of files) {
    const src = await loadSourcePdf(await fileToBytes(file));
    const pages = await merged.copyPages(src, src.getPageIndices());
    for (const page of pages) merged.addPage(page);
  }
  const bytes = await merged.save();
  await validatePdfBytes(bytes, merged.getPageCount());
  return bytes;
}

/**
 * Copies the given pages of `file` into a new PDF, in the order given.
 *
 * @param pageIndices Zero-based page indices; at least one, all inside the document.
 */
export async function extractPdfPages(file: File, pageIndices: readonly number[]): Promise<Uint8Array> {
  const src = await loadSourcePdf(await fileToBytes(file));
  const pageCount = src.getPageCount();
  if (
    pageIndices.length === 0 ||
    pageIndices.some((index) => !Number.isInteger(index) || index < 0 || index >= pageCount)
  ) {
    throw new Error(`Pages must be between 1 and ${pageCount}`);
  }
  const out = await PDFDocument.create();
  for (const page of await out.copyPages(src, [...pageIndices])) out.addPage(page);
  const bytes = await out.save();
  await validatePdfBytes(bytes, pageIndices.length);
  return bytes;
}

/** Called after each page is drawn: `page` of `total`, both counts. */
export type PageProgress = (page: number, total: number) => void;

type RasterLevel = {
  /** JPEG quality, 0 to 1. */
  quality: number;
  /** Raster scale in px per PDF point. */
  scale: number;
};

/**
 * Rebuilds `file` with every page drawn as one JPEG; page sizes stay in PDF points.
 *
 * @param maxBytes Stops and returns null as soon as the pages drawn so far pass this many bytes.
 */
async function rasterizePdf(
  file: File,
  { quality, scale }: RasterLevel,
  onPage?: PageProgress,
  maxBytes = Infinity,
): Promise<{ bytes: Uint8Array; pageCount: number } | null> {
  const pdf = await pdfjs.getDocument(pdfjsDocumentParams(await fileToBytes(file))).promise;
  try {
    const out = await PDFDocument.create();
    let drawnBytes = 0;
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      const jpegBytes = dataUrlToBytes(canvas.toDataURL("image/jpeg", quality));
      // Frees the bitmap now; long files otherwise hold every page's pixels until collected.
      canvas.width = 0;
      page.cleanup();
      drawnBytes += jpegBytes.length;
      if (drawnBytes > maxBytes) return null;
      const embedded = await out.embedJpg(jpegBytes);
      // pdf.js viewport is in CSS pixels at the given scale; page size in points is viewport/scale.
      const width = viewport.width / scale;
      const height = viewport.height / scale;
      out.addPage([width, height]).drawImage(embedded, { x: 0, y: 0, width, height });
      onPage?.(i, pdf.numPages);
    }
    const bytes = await out.save();
    await validatePdfBytes(bytes, pdf.numPages);
    return { bytes, pageCount: pdf.numPages };
  } finally {
    await pdf.destroy();
  }
}

type CompressedPdf = {
  bytes: Uint8Array;
  pageCount: number;
  /** True when the pages were only repacked, so text can still be selected. */
  keepsText: boolean;
};

/** Saves `file` again with its objects packed together. Text, form fields and links stay. */
async function repackPdf(file: File): Promise<CompressedPdf> {
  const source = await loadSourcePdf(await fileToBytes(file));
  const pageCount = source.getPageCount();
  const bytes = await source.save();
  await validatePdfBytes(bytes, pageCount);
  return { bytes, pageCount, keepsText: true };
}

/**
 * Compresses a PDF by drawing each page as a JPEG, or by only repacking it when that is at least
 * as small. The result can still be larger than the source, so callers must compare the sizes
 * before calling it smaller.
 *
 * @param quality JPEG quality 0 to 1 (lower = smaller file).
 */
export async function compressPdfFile(
  file: File,
  quality = 0.72,
  onPage?: PageProgress,
): Promise<CompressedPdf> {
  const repacked = await repackPdf(file);
  const drawn = await rasterizePdf(file, { quality, scale: 1.5 }, onPage, repacked.bytes.length);
  return drawn && drawn.bytes.length < repacked.bytes.length ? { ...drawn, keepsText: false } : repacked;
}

/** Tried in order, sharpest first. Below the last one, body text stops being readable. */
const SIZE_LEVELS: readonly RasterLevel[] = [
  { scale: 2, quality: 0.75 },
  { scale: 1.5, quality: 0.72 },
  { scale: 1.5, quality: 0.5 },
  { scale: 1.25, quality: 0.45 },
  { scale: 1.1, quality: 0.35 },
];

export type CompressToSizeResult =
  /** The source already fits; nothing was made. */
  | { status: "already-fits" }
  | ({ status: "fits" } & CompressedPdf)
  /** Even the lowest readable quality is `smallestBytes` bytes. */
  | { status: "too-big"; smallestBytes: number };

/**
 * Makes `file` fit in `maxBytes` bytes at the best quality that does. Repacking the file without
 * touching its pages is tried first because it keeps text and form fields; drawing pages as
 * pictures comes after.
 */
export async function compressPdfToSize(
  file: File,
  maxBytes: number,
  onPage?: PageProgress,
): Promise<CompressToSizeResult> {
  if (file.size <= maxBytes) return { status: "already-fits" };

  const repacked = await repackPdf(file);
  if (repacked.bytes.length <= maxBytes) return { status: "fits", ...repacked };

  for (const level of SIZE_LEVELS) {
    const last = level === SIZE_LEVELS[SIZE_LEVELS.length - 1];
    // The last level always finishes, so a miss can report how small the file can get.
    const result = await rasterizePdf(file, level, onPage, last ? Infinity : maxBytes);
    if (result && result.bytes.length <= maxBytes) {
      return { status: "fits", ...result, keepsText: false };
    }
    if (last && result) {
      return { status: "too-big", smallestBytes: Math.min(result.bytes.length, repacked.bytes.length) };
    }
  }
  throw new Error("Compression stopped early");
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1] ?? "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Returns page count for a PDF file. */
export async function getPdfPageCount(file: File): Promise<number> {
  const src = await loadSourcePdf(await fileToBytes(file));
  return src.getPageCount();
}
