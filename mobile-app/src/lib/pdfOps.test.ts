import { randomBytes } from 'node:crypto';

import {
  decodePDFRawStream,
  PDFArray,
  PDFDocument,
  PDFRawStream,
  StandardFonts,
} from '@cantoo/pdf-lib';

const mockReadAsStringAsync = jest.fn<Promise<string>, [string, unknown?]>();
const mockGetInfoAsync = jest.fn();
const mockWriteAsStringAsync = jest.fn();
const mockDeleteAsync = jest.fn().mockResolvedValue(undefined);

jest.mock('expo-file-system/legacy', () => ({
  readAsStringAsync: (...args: [string, unknown?]) => mockReadAsStringAsync(...args),
  getInfoAsync: (...args: unknown[]) => mockGetInfoAsync(...args),
  writeAsStringAsync: (...args: unknown[]) => mockWriteAsStringAsync(...args),
  deleteAsync: (...args: unknown[]) => mockDeleteAsync(...args),
  cacheDirectory: 'file:///cache/',
  EncodingType: { Base64: 'base64' },
}));

jest.mock('expo-crypto', () => ({ randomUUID: () => 'test-uuid-123' }));

jest.mock('./pdfToImages', () => ({
  renderPage: jest.fn().mockResolvedValue({
    uri: 'file:///cache/rendered-page.jpg',
    pxWidth: 800,
    pxHeight: 1200,
    widthPt: 595,
    heightPt: 842,
  }),
}));

/* eslint-disable import/first */
import { compressPdfFile, extractPdfPages, mergePdfFiles } from './pdfOps';
import { renderPage } from './pdfToImages';

async function createTestPdfBase64(pageCount: number): Promise<string> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    doc.addPage([595, 842]);
  }
  return doc.saveAsBase64();
}

async function lockedPdfBase64(userPassword = ''): Promise<string> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([300, 300]).drawText('LOCKED', { x: 20, y: 100, font });
  doc.encrypt({ ownerPassword: 'owner', userPassword });
  return Buffer.from(await doc.save({ useObjectStreams: false })).toString('base64');
}

/** True when page 1 of the PDF last written by the code under test still draws text. */
async function writtenPageDrawsText(): Promise<boolean> {
  const calls = mockWriteAsStringAsync.mock.calls;
  const doc = await PDFDocument.load(calls[calls.length - 1][1] as string);
  const contents = doc.getPage(0).node.Contents();
  const streams =
    contents instanceof PDFArray
      ? contents.asArray().map((ref) => doc.context.lookup(ref))
      : [contents];
  return streams.some(
    (stream) =>
      stream instanceof PDFRawStream &&
      Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1').includes('Tj'),
  );
}

describe('pdfOps', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWriteAsStringAsync.mockResolvedValue(undefined);
    mockGetInfoAsync.mockResolvedValue({ exists: true, size: 50000 });
  });

  describe('mergePdfFiles', () => {
    it('throws when fewer than 2 files are provided', async () => {
      await expect(mergePdfFiles(['file:///single.pdf'])).rejects.toThrow(
        'Select at least two PDF files to merge',
      );
    });

    it('merges multiple PDF files into one output PDF', async () => {
      const pdf1Base64 = await createTestPdfBase64(2);
      const pdf2Base64 = await createTestPdfBase64(3);

      mockReadAsStringAsync.mockImplementation((uri) => {
        if (uri.includes('pdf1')) return Promise.resolve(pdf1Base64);
        return Promise.resolve(pdf2Base64);
      });

      const outputUri = await mergePdfFiles(['file:///path/pdf1.pdf', 'file:///path/pdf2.pdf']);

      expect(outputUri).toBe('file:///cache/merged-test-uuid-123.pdf');
      expect(mockWriteAsStringAsync).toHaveBeenCalledWith(
        'file:///cache/merged-test-uuid-123.pdf',
        expect.any(String),
        { encoding: 'base64' },
      );
    });
  });

  describe('extractPdfPages', () => {
    it('throws when pageIndices is empty', async () => {
      await expect(extractPdfPages('file:///path/doc.pdf', [])).rejects.toThrow(
        'extractPdfPages: at least one page index must be specified',
      );
    });

    it('throws when any page index is out of bounds', async () => {
      const pdfBase64 = await createTestPdfBase64(3);
      mockReadAsStringAsync.mockResolvedValue(pdfBase64);

      await expect(extractPdfPages('file:///path/doc.pdf', [-1])).rejects.toThrow(
        'extractPdfPages: page index -1 is out of bounds (0..2)',
      );
      await expect(extractPdfPages('file:///path/doc.pdf', [0, 3])).rejects.toThrow(
        'extractPdfPages: page index 3 is out of bounds (0..2)',
      );
    });

    it('extracts arbitrary non-contiguous pages and deduplicates indices', async () => {
      const pdfBase64 = await createTestPdfBase64(5);
      mockReadAsStringAsync.mockResolvedValue(pdfBase64);

      // User selects page index 0 and 4, with duplicate 0
      const outputUri = await extractPdfPages('file:///path/doc.pdf', [0, 4, 0]);

      expect(outputUri).toBe('file:///cache/split-test-uuid-123.pdf');
      expect(mockWriteAsStringAsync).toHaveBeenCalledWith(
        'file:///cache/split-test-uuid-123.pdf',
        expect.any(String),
        { encoding: 'base64' },
      );
    });
  });

  describe('compressPdfFile', () => {
    // Smallest valid 1x1 JPEG.
    const JPEG =
      '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    const LEVEL = { scale: 2, quality: 70 };

    /** Reads the source as `pdf` and every page picture as `jpeg` (both base64). */
    function mockFiles(pdf: string, jpeg: string) {
      mockReadAsStringAsync.mockImplementation((uri: string) =>
        Promise.resolve(uri.endsWith('.jpg') ? jpeg : pdf),
      );
    }

    /** One page holding random bytes that packing can't shrink. */
    async function heavyPdfBase64(): Promise<string> {
      const doc = await PDFDocument.create();
      doc.addPage([595, 842]);
      await doc.attach(randomBytes(20_000), 'data.bin');
      return doc.saveAsBase64();
    }

    it('draws the pages when that is smaller, and deletes each page picture', async () => {
      const source = await heavyPdfBase64();
      mockFiles(source, JPEG);
      const result = await compressPdfFile('file:///path/source.pdf', 1, LEVEL);

      expect(result.uri).toBe('file:///cache/compressed-test-uuid-123.pdf');
      expect(result.keepsText).toBe(false);
      expect(result.compressedBytes).toBeLessThan(5000);
      expect(renderPage).toHaveBeenCalledWith('file:///path/source.pdf', 0, 2, 70);
      expect(mockDeleteAsync).toHaveBeenCalledWith('file:///cache/rendered-page.jpg', {
        idempotent: true,
      });
      // The mock returns 800x1200 px for a 595x842 pt page: px / scale would give 400x600 pt.
      const output = await PDFDocument.load(mockWriteAsStringAsync.mock.calls.at(-1)?.[1]);
      expect(output.getPage(0).getSize()).toEqual({ width: 595, height: 842 });
    });

    it('keeps the pages as they are when pictures would be bigger, and stops drawing', async () => {
      mockFiles(await createTestPdfBase64(3), randomBytes(50_000).toString('base64'));
      const result = await compressPdfFile('file:///path/source.pdf', 3, LEVEL);

      expect(result.keepsText).toBe(true);
      expect(result.compressedBytes).toBeLessThan(5000);
      expect(renderPage).toHaveBeenCalledTimes(1);
    });

    it('still draws the pages of a file that cannot be parsed', async () => {
      mockFiles('bm90IGEgcGRm', JPEG);
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      const result = await compressPdfFile('file:///path/source.pdf', 2, LEVEL);
      warn.mockRestore();

      expect(result.keepsText).toBe(false);
      expect(renderPage).toHaveBeenCalledTimes(2);
    });

    it('stops at the next page, writing nothing, when onPage throws', async () => {
      mockFiles(await heavyPdfBase64(), JPEG);
      await expect(
        compressPdfFile('file:///path/source.pdf', 3, LEVEL, (page) => {
          if (page === 2) throw new Error('cancelled');
        }),
      ).rejects.toThrow('cancelled');
      expect(renderPage).toHaveBeenCalledTimes(1);
      expect(mockWriteAsStringAsync).not.toHaveBeenCalled();
    });
  });

  describe('owner-locked PDFs', () => {
    it('merge keeps their pages', async () => {
      mockReadAsStringAsync.mockResolvedValue(await lockedPdfBase64());
      await mergePdfFiles(['file:///a.pdf', 'file:///b.pdf']);
      expect(await writtenPageDrawsText()).toBe(true);
    });

    it('extract keeps their pages', async () => {
      mockReadAsStringAsync.mockResolvedValue(await lockedPdfBase64());
      await extractPdfPages('file:///a.pdf', [0]);
      expect(await writtenPageDrawsText()).toBe(true);
    });

    it('refuses a PDF that needs a password to open', async () => {
      mockReadAsStringAsync.mockResolvedValue(await lockedPdfBase64('user'));
      await expect(mergePdfFiles(['file:///a.pdf', 'file:///b.pdf'])).rejects.toThrow(/password/i);
    });
  });
});
