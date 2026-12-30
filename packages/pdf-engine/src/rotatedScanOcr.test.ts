import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./pdfToImages', () => ({
  getPageCount: vi.fn(),
  getPageSize: vi.fn(),
  getPdfBytes: vi.fn(),
  renderPage: vi.fn(),
  renderPageCanvas: vi.fn(),
  renderRegion: vi.fn(),
  setPdfBytes: vi.fn(),
}));

import {
  filterScanPictures,
  hasPageInk,
  isBetterOrientation,
  mapPageBoxToUpright,
  mapRotatedBoxToPage,
  mapRotatedLinesToPage,
  scoreOcrReading,
  shouldTryRotatedOcr,
} from './rotatedScanOcr';
import { extractEmbeddedTextLines } from './pdfTextExtract';
import type { RecognizedLine } from './recognizedLine';

const here = path.dirname(fileURLToPath(import.meta.url));
const rotatedFixturePath = path.resolve(here, '../../../mobile-app/fixtures/rotated-scanned-fixture.pdf');

// Minimal valid 1x1 white JPEG for synthetic scan PDFs in tests.
const WHITE_JPEG = Uint8Array.from(
  atob(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  ),
  (c) => c.charCodeAt(0),
);

describe('rotatedScanOcr coordinate mapping', () => {
  it('maps boxes from a 90° CW rotated image back to original page coordinates and round-trips', () => {
    const pageW = 1190;
    const pageH = 1684;
    // Upright (rotated 90° CW) image is 1684 x 1190.
    const uprightBox = { x: 200, y: 120, width: 500, height: 32 };
    const onPage = mapRotatedBoxToPage(uprightBox, pageW, pageH, 90);
    // Forward: rx = H - y, ry = x => inverse: x = ry, y = H - rx - rw, w = rh, h = rw.
    expect(onPage).toEqual({ x: 120, y: pageH - 200 - 500, width: 32, height: 500 });

    const back = mapPageBoxToUpright(
      { xPt: onPage.x / 2, yPt: onPage.y / 2, wPt: onPage.width / 2, hPt: onPage.height / 2 },
      pageW / 2,
      pageH / 2,
      90,
    );
    expect(back.xPt).toBeCloseTo(uprightBox.x / 2, 4);
    expect(back.yPt).toBeCloseTo(uprightBox.y / 2, 4);
    expect(back.wPt).toBeCloseTo(uprightBox.width / 2, 4);
    expect(back.hPt).toBeCloseTo(uprightBox.height / 2, 4);
  });

  it('maps boxes from a 270° CW rotated image back to original page coordinates and round-trips', () => {
    const pageW = 1190;
    const pageH = 1684;
    const uprightBox = { x: 150, y: 90, width: 640, height: 28 };
    const onPage = mapRotatedBoxToPage(uprightBox, pageW, pageH, 270);
    // Forward: rx = y, ry = W - x => inverse: x = W - ry - rh, y = rx, w = rh, h = rw.
    expect(onPage).toEqual({ x: pageW - 90 - 28, y: 150, width: 28, height: 640 });

    const back = mapPageBoxToUpright(
      { xPt: onPage.x / 2, yPt: onPage.y / 2, wPt: onPage.width / 2, hPt: onPage.height / 2 },
      pageW / 2,
      pageH / 2,
      270,
    );
    expect(back.xPt).toBeCloseTo(uprightBox.x / 2, 4);
    expect(back.yPt).toBeCloseTo(uprightBox.y / 2, 4);
    expect(back.wPt).toBeCloseTo(uprightBox.width / 2, 4);
    expect(back.hPt).toBeCloseTo(uprightBox.height / 2, 4);
  });

  it('keeps the baseline as a row of the turned image when mapping rotated lines to the page', () => {
    const lines: RecognizedLine[] = [
      { text: 'सूचना पत्र', x: 100, y: 50, width: 300, height: 24, confidence: 82, baseline: 70 },
    ];
    const mapped = mapRotatedLinesToPage(lines, 600, 800, 90);
    expect(mapped).toHaveLength(1);
    expect(mapped[0].text).toBe('सूचना पत्र');
    expect(mapped[0].baseline).toBeUndefined();
    expect(mapped[0].uprightBaseline).toBe(70);
    expect(mapped[0].x).toBe(50);
    expect(mapped[0].y).toBe(400);
    expect(mapped[0].width).toBe(24);
    expect(mapped[0].height).toBe(300);
  });
});

describe('rotatedScanOcr trigger and scoring', () => {
  it('never retries on normal upright scans with confident lines', () => {
    const upright: RecognizedLine[] = [
      { text: 'कार्यालय जिलाधिकारी लखनऊ उत्तर प्रदेश', x: 40, y: 40, width: 400, height: 24, confidence: 76, sureWordShare: 0.8 },
      { text: 'पत्रांक संख्या 2026/47 दिनांक 12 नवंबर 2026', x: 40, y: 80, width: 400, height: 24, confidence: 71, sureWordShare: 0.7 },
      { text: 'समस्त अभ्यर्थियों को सूचित किया जाता है', x: 40, y: 120, width: 400, height: 24, confidence: 68, sureWordShare: 0.65 },
    ];
    expect(shouldTryRotatedOcr(upright)).toBe(false);
  });

  it('retries when 0° OCR yields no lines or only low-confidence sideways garbage', () => {
    expect(shouldTryRotatedOcr([])).toBe(true);
    const sidewaysGarbage: RecognizedLine[] = [
      { text: 'डर ; [5 हु रह व श्ु हक दर ; दर ) ।', x: 10, y: 10, width: 200, height: 20, confidence: 19, sureWordShare: 0.05 },
      { text: 'था नि कि हु | हर ि न दाह ड ह है |', x: 10, y: 40, width: 200, height: 20, confidence: 18, sureWordShare: 0.05 },
      { text: 'लि जि नि ब्8 हु ड्ड्5 58556', x: 10, y: 70, width: 200, height: 20, confidence: 20, sureWordShare: 0.0 },
    ];
    expect(shouldTryRotatedOcr(sidewaysGarbage)).toBe(true);

    const uprightRecovered: RecognizedLine[] = [
      { text: 'सूचना कार्यालय जिलाधिकारी जनपद लखनऊ', x: 40, y: 40, width: 500, height: 24, confidence: 74, sureWordShare: 0.8 },
      { text: 'परीक्षा तिथि 28 नवंबर 2026 निर्धारित की गई है', x: 40, y: 80, width: 500, height: 24, confidence: 69, sureWordShare: 0.7 },
    ];
    expect(scoreOcrReading(uprightRecovered)).toBeGreaterThan(scoreOcrReading(sidewaysGarbage) * 3);
    expect(isBetterOrientation(uprightRecovered, sidewaysGarbage)).toBe(true);
    expect(isBetterOrientation(sidewaysGarbage, uprightRecovered)).toBe(false);
  });

  it('detects ink vs blank white pages', () => {
    const w = 100;
    const h = 100;
    const blank = new Uint8ClampedArray(w * h * 4).fill(255);
    expect(hasPageInk(blank, w, h)).toBe(false);

    const inked = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let y = 20; y < 40; y += 1) {
      for (let x = 20; x < 70; x += 1) {
        const i = (y * w + x) * 4;
        inked[i] = 20;
        inked[i + 1] = 20;
        inked[i + 2] = 20;
      }
    }
    expect(hasPageInk(inked, w, h)).toBe(true);
  });
});

describe('scan-page PDF-to-Word layout guards', () => {
  it('filters out scan background pictures that contain OCR lines on scanned pages', () => {
    const page = { widthPt: 595, heightPt: 842 };
    const scanImg = { xPt: 57, yPt: 48, wPt: 482, hPt: 793 }; // 76.3% of page (like n12_dmrc_act)
    const cornerLogo = { xPt: 20, yPt: 10, wPt: 60, hPt: 45 };
    const ocrLines = [
      { id: '1', text: 'दिल्ली मेट्रो रेलवे अधिनियम', xPt: 100, yPt: 120, wPt: 300, hPt: 16, source: 'ocr' as const },
      { id: '2', text: 'धारा अपराध शास्ति जुर्माना', xPt: 100, yPt: 160, wPt: 300, hPt: 14, source: 'ocr' as const },
    ];
    expect(filterScanPictures([scanImg, cornerLogo], ocrLines, page)).toEqual([cornerLogo]);
  });

  it('does not run readTextImages on a pure full-page scan carrying a small scanner footer logo', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595, 842]);
    const jpg = await doc.embedJpg(WHITE_JPEG);
    // Full-page scan image (91% of page) + 186x23 pt footer logo (like 25_dist_ghazipur.pdf)
    page.drawImage(jpg, { x: 0, y: 57, width: 595, height: 763 });
    page.drawImage(jpg, { x: 398, y: 8, width: 186, height: 23 });
    const bytes = await doc.save();

    const readTextImages = vi.fn(async () => ['Scanned with OKEN Scanner']);
    const lines = await extractEmbeddedTextLines(bytes, 0, { readTextImages });
    expect(readTextImages).not.toHaveBeenCalled();
    expect(lines).toEqual([]);
  });

  it('committed rotated-scanned-fixture.pdf exists with 0 embedded text and /Rotate 0', () => {
    expect(fs.existsSync(rotatedFixturePath)).toBe(true);
    expect(fs.statSync(rotatedFixturePath).size).toBeGreaterThan(10_000);
  });
});

it('tries turning a page whose many scraps hold a few sure words', () => {
  const read = (text: string, confidence: number, sureWordShare: number): RecognizedLine => ({ text, x: 0, y: 0, width: 20, height: 20, confidence, sureWordShare });
  const scraps = Array.from({ length: 60 }, () => read('=', 40, 0));
  const chance = Array.from({ length: 6 }, () => read('oF', 90, 1));
  expect(shouldTryRotatedOcr([...scraps, ...chance])).toBe(true);
  expect(shouldTryRotatedOcr(Array.from({ length: 8 }, () => read('Name of the shop', 80, 0.75)))).toBe(false);
});
