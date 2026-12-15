import { PDFDict, PDFDocument, PDFName, PDFNumber, StandardFonts } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, it } from 'vitest';

import { pageWithoutTextIn } from './removalPreview';

const FONT_SIZE_PT = 11;
/** Baseline-to-baseline step of a tightly set paragraph, in pt. */
const LEADING_PT = 12.9;
const LINES = ['First line of the paragraph', 'Second line of the paragraph', 'Third line of the paragraph'];

/** A Latin-only page with three tightly set lines; baselines in PDF user space (pt). */
async function tightParagraph(): Promise<{ doc: PDFDocument; baselines: number[] }> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const baselines = LINES.map((_, i) => 200 - i * LEADING_PT);
  LINES.forEach((text, i) => page.drawText(text, { x: 40, y: baselines[i], size: FONT_SIZE_PT, font }));
  // Standard 14 fonts carry no /Widths, which the remover needs to walk glyphs; real PDFs do.
  const codes = Array.from({ length: 95 }, (_, i) => 32 + i);
  const widths = codes.map((code) => font.widthOfTextAtSize(String.fromCharCode(code), 1000));
  await font.embed();
  const dict = doc.context.lookup(font.ref, PDFDict);
  dict.set(PDFName.of('FirstChar'), PDFNumber.of(32));
  dict.set(PDFName.of('LastChar'), PDFNumber.of(126));
  dict.set(PDFName.of('Widths'), doc.context.obj(widths));
  // Opened files are parsed from bytes, as here.
  return { doc: await PDFDocument.load(await doc.save()), baselines };
}

async function textOf(bytes: Uint8Array): Promise<string> {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const content = await (await doc.getPage(1)).getTextContent();
  await doc.destroy();
  return content.items.map((item) => ('str' in item ? item.str : '')).join('\n');
}

it('removes only the edited line, even when its mask reaches into the line above', async () => {
  const { doc, baselines } = await tightParagraph();
  // The tap-to-edit mask: from above the ascender of line 2 (into line 1's descenders) to just
  // below line 2's baseline.
  const rect = { x0: 37, x1: 300, y0: baselines[1] - 3, y1: baselines[1] + FONT_SIZE_PT + 4 };
  expect(rect.y1).toBeGreaterThan(baselines[0] - 3);

  const result = await pageWithoutTextIn(doc, 0, rect);

  expect(result.removed).toBe(true);
  expect(result.mainFont).toMatch(/\S/u);
  const text = await textOf(result.bytes);
  expect(text).toContain(LINES[0]);
  expect(text).not.toContain(LINES[1]);
  expect(text).toContain(LINES[2]);
  // The source document is untouched.
  expect(await textOf(await doc.save())).toContain(LINES[1]);
});

it('reports nothing removed when the rectangle holds no text', async () => {
  const { doc } = await tightParagraph();
  const result = await pageWithoutTextIn(doc, 0, { x0: 40, x1: 300, y0: 20, y1: 60 });
  expect(result.removed).toBe(false);
  expect(result.mainFont).toBeNull();
});
