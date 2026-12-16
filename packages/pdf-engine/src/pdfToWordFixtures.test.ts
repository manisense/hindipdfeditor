/**
 * PDF to Word on the repo's fixtures, through the digital path the converter takes (the PDF's own
 * text, rulings, fills, tables, running headers): checks what the Word file keeps of each page's
 * look. OCR and pictures need a browser and are checked with web-app/scripts/pdf-to-word-preview.mjs.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { strFromU8, unzipSync } from 'fflate';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';

import { detectAlignedTables } from './alignedTables';
import { RADIO_OFF, RADIO_ON } from './formSymbols';
import type { OcrLine } from './model';
import type { PtBox } from './pdfImageRects';
import { extractEmbeddedTextLines } from './pdfTextExtract';
import type { ColorBox, Ruling } from './pdfRulings';
import { buildWordDocument } from './pdfToWord';
import { detectRunningHeadersFooters } from './runningHeaders';
import { detectBoxes, detectTables } from './tableDetect';
import { withUnderlines } from './textUnderline';
import { pageBlocks, pageMargins, textBoxes } from './wordLayout';

const FIXTURES = path.join(__dirname, '../../../mobile-app/fixtures');

/** The Word document's body and footer XML for a fixture, converted page by page. */
async function convertFixture(file: string): Promise<{ body: string; footer: string }> {
  const bytes = readFileSync(path.isAbsolute(file) ? file : path.join(FIXTURES, file));
  const document = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const raw = [];
  for (let pageIndex = 0; pageIndex < document.numPages; pageIndex++) {
    const viewport = (await document.getPage(pageIndex + 1)).getViewport({ scale: 1 });
    const rulings: Ruling[] = [];
    const fills: ColorBox[] = [];
    // Pictures are read from the page render in the browser; here each symbol box reads as the
    // fixture draws them, an empty button then a chosen one.
    const readSymbols = async (boxes: PtBox[]) => boxes.map((_, i) => (i % 2 === 0 ? RADIO_OFF : RADIO_ON));
    const lines: OcrLine[] = withUnderlines(
      await extractEmbeddedTextLines(new Uint8Array(bytes), pageIndex, { rulings, fills, readSymbols }),
      rulings,
    );
    const ruled = [...detectTables(rulings)];
    ruled.push(...textBoxes(detectBoxes(rulings), lines, ruled, viewport.width, viewport.height));
    const tables = [...ruled, ...detectAlignedTables(lines, ruled)].sort((a, b) => a.yPt - b.yPt);
    raw.push({ widthPt: viewport.width, heightPt: viewport.height, lines, tables, fills });
  }
  await document.destroy();
  const running = detectRunningHeadersFooters(raw);
  const pages = raw.map((page, i) => {
    const lines = page.lines.filter((line) => !running.omittedPerPage[i].has(line));
    return {
      widthPt: page.widthPt,
      heightPt: page.heightPt,
      margins: pageMargins(lines, page.tables, page.widthPt, page.heightPt),
      blocks: pageBlocks(lines, page.widthPt, page.tables, [], page.fills),
    };
  });
  const blob = await buildWordDocument(pages, { header: running.header, footer: running.footer });
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  return { body: strFromU8(files['word/document.xml']), footer: files['word/footer1.xml'] ? strFromU8(files['word/footer1.xml']) : '' };
}

/** Each paragraph's text (tabs as ⇥) with its XML, in document order. */
function paragraphs(xml: string): { text: string; xml: string }[] {
  return [...xml.matchAll(/<w:p>[\s\S]*?<\/w:p>|<w:p [\s\S]*?<\/w:p>/gu)].map(([p]) => ({
    xml: p,
    text: [...p.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>|<w:tab\/>/gu)].map((m) => m[1] ?? '⇥').join(''),
  }));
}

const paragraphWith = (xml: string, text: string) => paragraphs(xml).find((p) => p.text.includes(text));

describe('PDF to Word on the tender form fixture', async () => {
  const { body, footer } = await convertFixture('tender-form-fixture.pdf');

  it('keeps the red underlined heading and the red title', () => {
    expect(paragraphWith(body, 'Annexure-6')?.xml).toMatch(/<w:color w:val="E00000"\/>[\s\S]*<w:u w:val="single"\/>|<w:u w:val="single"\/>[\s\S]*<w:color w:val="E00000"\/>/u);
    expect(paragraphWith(body, 'Supply and installation')?.xml).toContain('<w:jc w:val="center"/>');
  });

  it('keeps the blue band and the green cells as shading', () => {
    expect(body).toMatch(/w:fill="B8CCE4"/u);
    expect(body).toMatch(/w:fill="CCFFCC"/u);
  });

  it('keeps the address block beside the name fields, line by line, and the gap under the greeting', () => {
    for (const line of ['Purchase Department', 'Example Rural Power Ltd.', 'Station Road, Example City-110001']) {
      expect(paragraphs(body).some((p) => p.text === line)).toBe(true);
    }
    const all = paragraphs(body);
    const after = all[all.findIndex((p) => p.text === 'Dear Sir,') + 1];
    expect(after.text).toMatch(/^We are furnishing/u);
    expect(Number(after.xml.match(/w:before="(\d+)"/u)?.[1])).toBeGreaterThan(400);
  });

  it('keeps superscripts, and bold and plain words in one paragraph', () => {
    const value = paragraphWith(body, 'Value of existing commitments');
    expect(value?.text).toContain('as on the 1st date of the quarter in which the bids are opened, as on 1st date');
    expect(value?.xml.match(/<w:vertAlign w:val="superscript"\/>/gu)).toHaveLength(2);
    // 10.5 pt, though the line's box takes in the raised st.
    expect(value?.xml.match(/<w:sz w:val="(\d+)"\/>/u)?.[1]).toBe('21');
    // The bold label ends at "of the quarter"; "in which the bids are opened" is plain.
    expect(value?.xml).toMatch(/<w:b\/>[\s\S]*<w:t xml:space="preserve"> date of the quarter <\/w:t>[\s\S]*?<w:b w:val="false"\/>[\s\S]*?<w:t xml:space="preserve">in which the bids are opened/u);
  });

  it('keeps the Hindi sentence and the numbered remarks', () => {
    expect(paragraphWith(body, 'हम घोषणा करते हैं')?.text).toBe('हम घोषणा करते हैं कि ऊपर दी गई जानकारी सही है और भुगतान ऊपर बताए गए बैंक खाते में किया जाए।');
    expect(paragraphWith(body, 'Remarks:')?.xml).toContain('<w:u w:val="single"/>');
    expect(paragraphWith(body, 'proprietary firm')?.text).toMatch(/every page attached to it\.$/u);
  });

  it('writes the radio buttons drawn as pictures as characters before their labels', () => {
    expect(body).toContain('Type of Account: ○ Saving Account ◉ Current Account');
  });

  it('puts the page numbers in the footer, not the text', () => {
    expect(body).not.toMatch(/Page \d of 3/u);
    expect(footer).toContain('PAGE');
    expect(footer).toContain(' of 3');
  });

  it('lines up the signature labels on a tab stop', () => {
    expect(paragraphWith(body, 'Printed Name')?.text).toBe('Date :⇥Printed Name :');
    expect(paragraphWith(body, 'Printed Name')?.xml).toMatch(/<w:tab w:val="left" w:pos="\d+"\/>/u);
  });
});

describe('PDF to Word on the two-column fixture', async () => {
  const { body } = await convertFixture('two-column-structure-fixture.pdf');

  it('joins the wrapped lines of each short column', () => {
    expect(paragraphWith(body, 'Regional engineering offices')?.text).toBe(
      'Regional engineering offices maintain archival PDF copies of technical notices, field bulletins, and bilingual inspection reports for public verification across all zones.',
    );
  });

  it('keeps the Hindi text and the table', () => {
    expect(body).toContain('धर्म और क्षेत्र में गुरुजी ने ज्ञान दिया।');
    expect(paragraphWith(body, 'North Division')).toBeDefined();
  });
});

describe('PDF to Word on the form fixture', async () => {
  const { body } = await convertFixture('form-fixture.pdf');

  it('does not take the form fields boxes for a table', () => {
    expect(body).not.toContain('<w:tbl>');
    expect(paragraphWith(body, 'Full name')).toBeDefined();
  });
});

describe('PDF to Word on the digital notice', async () => {
  const { body } = await convertFixture(path.join(__dirname, '../../../web-app/benchmark/notice-digital.pdf'));

  it('keeps the frame around the sample note as a one-cell ruled table', () => {
    const table = body.match(/<w:tbl>[\s\S]*?<\/w:tbl>/u)?.[0] ?? '';
    expect(table).toContain('नमूना दस्तावेज़');
    expect(table).toContain('w:val="single"');
    expect(table.match(/<w:tc>/gu)).toHaveLength(1);
  });
});
