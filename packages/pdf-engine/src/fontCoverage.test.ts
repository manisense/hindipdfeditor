import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { beforeAll, expect, it } from 'vitest';

import { fontCoverage, unicodeRange } from './fontCoverage';
import { parseTableDirectory } from './ttfMetrics';

/** The Times-Roman subset (TrueType, Identity-H) embedded in the repo's Devanagari fixture. */
let times: Uint8Array;

beforeAll(async () => {
  // Tests run from web-app/editor.
  const doc = await PDFDocument.load(readFileSync(resolve(process.cwd(), '../../mobile-app/fixtures/devanagari-fixture.pdf')));
  const fonts = doc.getPage(0).node.Resources()!.lookup(PDFName.of('Font'), PDFDict);
  const font = doc.context.lookup(fonts.get(PDFName.of('F16')), PDFDict);
  const cid = doc.context.lookup(font.lookup(PDFName.of('DescendantFonts'), PDFArray).get(0), PDFDict);
  const descriptor = cid.lookup(PDFName.of('FontDescriptor'), PDFDict);
  times = decodePDFRawStream(doc.context.lookup(descriptor.get(PDFName.of('FontFile2'))) as PDFRawStream).decode();
});

const has = (bytes: Uint8Array, text: string) => {
  const points = new Set(fontCoverage(bytes)?.codePoints);
  return [...text].every((ch) => points.has(ch.codePointAt(0)!));
};

function withFsType(bytes: Uint8Array, fsType: number): Uint8Array {
  const copy = bytes.slice();
  const os2 = parseTableDirectory(copy).get('OS/2')!;
  new DataView(copy.buffer).setUint16(os2.offset + 8, fsType);
  return copy;
}

it('lists the characters a subset font draws', () => {
  const coverage = fontCoverage(times);
  expect(coverage).not.toBeNull();
  expect(has(times, 'Diacdefghijlmnoprstuvwx0124')).toBe(true);
  expect(has(times, 'b')).toBe(false);
  expect(coverage?.weightClass).toBe(400);
  expect(coverage?.italic).toBe(false);
});

it('leaves out characters mapped to an empty glyph, so the browser falls back for them', () => {
  // Empty each glyph in turn (loca entry g + 1 = entry g) until "a" drops out: that glyph is "a"'s.
  const tables = parseTableDirectory(times);
  const head = tables.get('head')!;
  const loca = tables.get('loca')!;
  const long = new DataView(times.buffer, times.byteOffset).getInt16(head.offset + 50) === 1;
  let emptied: Uint8Array | null = null;
  for (let gid = 1; gid < loca.length / (long ? 4 : 2) - 1 && !emptied; gid++) {
    const copy = times.slice();
    const view = new DataView(copy.buffer);
    if (long) view.setUint32(loca.offset + (gid + 1) * 4, view.getUint32(loca.offset + gid * 4));
    else view.setUint16(loca.offset + (gid + 1) * 2, view.getUint16(loca.offset + gid * 2));
    if (!has(copy, 'a')) emptied = copy;
  }
  expect(emptied).not.toBeNull();
  expect(has(emptied!, 'cdef')).toBe(true);
});

it('refuses fonts whose licence does not allow editing', () => {
  expect(fontCoverage(withFsType(times, 0x0002))).toBeNull(); // restricted
  expect(fontCoverage(withFsType(times, 0x0004))).toBeNull(); // preview & print
  expect(fontCoverage(withFsType(times, 0x0008))).not.toBeNull(); // editable
  expect(fontCoverage(withFsType(times, 0x000c))).not.toBeNull(); // editable and printable
  expect(fontCoverage(withFsType(times, 0))).not.toBeNull(); // installable
});

it('refuses bytes that are not a TrueType font', () => {
  expect(fontCoverage(new Uint8Array([1, 2, 3]))).toBeNull();
});

it('writes code points as unicode-range runs', () => {
  expect(unicodeRange([0x20, 0x41, 0x42, 0x43, 0x61])).toBe('U+20, U+41-43, U+61');
  expect(unicodeRange([])).toBe('');
});

it('reads the fallback family from an own-font family name', async () => {
  const { cssFontStack, isSerifFamily, ownFontFallback } = await import('./fontAsset');
  expect(ownFontFallback('PdfOwn~Caladea~1a2b-3c')).toBe('Caladea');
  expect(ownFontFallback('PdfOwn~Evil~1a2b')).toBeNull();
  expect(ownFontFallback('Caladea')).toBeNull();
  expect(cssFontStack('PdfOwn~Caladea~1a2b-3c')).toBe("'PdfOwn~Caladea~1a2b-3c', 'Caladea', 'NotoSerifDevanagari', system-ui, sans-serif");
  expect(isSerifFamily('PdfOwn~Caladea~1a2b-3c')).toBe(true);
});
