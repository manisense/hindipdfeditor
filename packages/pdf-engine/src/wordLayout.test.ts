import { describe, expect, it } from 'vitest';

import type { DetectedTable } from './tableDetect';
import { fontSizePtOf, pageBlocks, pageMargins, paragraphsFromLines, textBoxes } from './wordLayout';
import type { OcrLine } from './model';

const line = (text: string, xPt: number, yPt: number, wPt: number, hPt = 12, bold = false): OcrLine => ({
  id: text, text, xPt, yPt, wPt, hPt, baselineYPt: yPt + hPt * 0.8, font: { serif: false, bold, italic: false },
});

describe('paragraphsFromLines', () => {
  it('joins the lines of one paragraph and starts a new one after a gap', () => {
    const paragraphs = paragraphsFromLines(
      [
        line('पहली पंक्ति जो पूरी चौड़ाई', 72, 100, 450),
        line('तक जाती है।', 72, 116, 120),
        line('नया अनुच्छेद', 72, 160, 140),
      ],
      600,
    );
    expect(paragraphs.map((p) => p.text)).toEqual(['पहली पंक्ति जो पूरी चौड़ाई तक जाती है।', 'नया अनुच्छेद']);
    expect(paragraphs[1].spaceBeforePt).toBeGreaterThan(10);
  });

  it('joins scanned lines whose baselines jitter, and keeps the next paragraph apart', () => {
    // A scanned notice: 12.3 pt text, tight 11.5 pt boxes, a short last line read 3 pt low.
    const ocr = (text: string, yPt: number, wPt: number, baselineYPt: number): OcrLine => ({
      id: text, text, xPt: 54.5, yPt, wPt, hPt: 11.5, baselineYPt, fontSizePt: 12.3, source: 'ocr',
    });
    const paragraphs = paragraphsFromLines(
      [
        ocr('सभी अभिभावकों को सूचित किया जाता है कि विद्यालय का वार्षिक कार्यक्रम', 193, 477, 203.4),
        ocr('से आयोजित होगा। कार्यक्रम में छात्र-छात्राओं की प्रस्तुतियाँ और पुरस्कार वितरण', 211.5, 478, 222),
        ocr('होगा।', 233, 23, 244),
        ocr('कक्षा ९ से १२ के विद्यार्थी अपना पहचान पत्र साथ लाएँ।', 263, 471.5, 272.1),
      ],
      595,
    );
    expect(paragraphs.map((p) => p.text.split(' ').pop())).toEqual(['होगा।', 'लाएँ।']);
  });

  it('joins a short last line that OCR sizes apart from its paragraph', () => {
    // The scanned notice: "समय पर पहुँचें।" reads as 13.6 pt by row height but 8.5 pt by its band.
    const ocr = (text: string, yPt: number, wPt: number, hPt: number, fontSizePt: number): OcrLine => ({
      id: text, text, xPt: 57, yPt, wPt, hPt, baselineYPt: yPt + hPt - 1, fontSizePt, source: 'ocr',
    });
    const paragraphs = paragraphsFromLines(
      [
        ocr('अधिक जानकारी के लिए श्री राजेंद्र प्रसाद त्रिपाठी (प्रधानाचार्य) से फ़ोन पर', 429.5, 453, 11, 11.9),
        ocr('ज़रूरी सूचनाएँ विद्यालय की वेबसाइट और WhatsApp समूह पर भी दी जाएँगी। कृपया', 448.5, 456, 11.5, 11.5),
        ocr('समय पर पहुँचें।', 472, 65.5, 8.5, 13.6),
      ],
      595,
      54,
      540,
    );
    expect(paragraphs).toHaveLength(1);
  });

  it('joins the paragraphs of a narrow block in the middle of a wide page, not centring them', () => {
    // A portrait notice scanned onto a landscape page and turned upright: text 252–589 pt of 842.
    const ocr = (text: string, xPt: number, yPt: number, wPt: number): OcrLine => ({
      id: text, text, xPt, yPt, wPt, hPt: 8, baselineYPt: yPt + 7, fontSizePt: 8.9, source: 'ocr',
    });
    const paragraphs = paragraphsFromLines(
      [
        ocr('सूचना', 405.5, 71.5, 27.5),
        ocr('सभी अभिभावकों को सूचित किया जाता है कि विद्यालय का वार्षिक कार्यक्रम शुक्रवार को', 252.5, 130, 331),
        ocr('से आयोजित होगा। कार्यक्रम में छात्र-छात्राओं की सांस्कृतिक प्रस्तुतियाँ होंगी।', 253, 142.5, 317.5),
        ocr('अधिक जानकारी के लिए श्री राजेंद्र प्रसाद त्रिपाठी से फ़ोन पर संपर्क करें।', 255, 293.5, 314),
        ocr('ज़रूरी सूचनाएँ विद्यालय की वेबसाइट और समूह पर भी दी जाएँगी।', 254.5, 307, 316),
      ],
      842,
      84,
      758,
    );
    expect(paragraphs.map((p) => [p.align, p.text.split(' ')[0]])).toEqual([
      ['center', 'सूचना'],
      ['left', 'सभी'],
      ['left', 'अधिक'],
    ]);
  });

  it('keeps headings separate, with their size and weight', () => {
    const [heading, body] = paragraphsFromLines([line('Title', 72, 60, 120, 24, true), line('Body text', 72, 100, 300)], 600);
    expect(heading).toMatchObject({ text: 'Title', bold: true });
    expect(heading.fontSizePt).toBeGreaterThan(body.fontSizePt);
  });

  it('centres a short line in the middle of the page', () => {
    const [centred] = paragraphsFromLines([line('शीर्षक', 250, 60, 100)], 600);
    expect(centred.align).toBe('center');
  });

  it('keeps the colour and family of the original font, and does not join lines of another colour', () => {
    const red = { serif: true, bold: true, italic: false, family: 'Cambria', color: 'ff0000' };
    const paragraphs = paragraphsFromLines(
      [
        { ...line('Drone patrolling of various lines under', 72, 100, 450), font: red },
        { ...line('Black text right below', 72, 114, 300) },
      ],
      600,
    );
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]).toMatchObject({ color: 'ff0000', family: 'Cambria', serif: true });
    expect(paragraphs[1].color).toBeUndefined();
  });

  it('reads lines top to bottom, left to right', () => {
    const paragraphs = paragraphsFromLines([line('दूसरी', 72, 200, 100), line('पहली', 72, 100, 100)], 600);
    expect(paragraphs.map((p) => p.text)).toEqual(['पहली', 'दूसरी']);
  });
});

describe('paragraphsFromLines keeps the shape of forms and headings', () => {
  // Attachment-6 of a tender: content from 48 pt to 575 pt, headings centred on it, not the page.
  const page = (lines: OcrLine[]) => paragraphsFromLines(lines, 595, 48, 575);

  it('keeps short lines (an address) as lines of their own', () => {
    const paragraphs = page([
      line('Contract Services', 400, 100, 80, 11),
      line('Power Grid Corporation of India Ltd.', 400, 116, 168, 11),
      line('Regional Head Quarter, Plot No.54,', 400, 132, 160, 11),
    ]);
    expect(paragraphs.map((p) => p.text)).toEqual(['Contract Services', 'Power Grid Corporation of India Ltd.', 'Regional Head Quarter, Plot No.54,']);
  });

  it('still joins a line that wrapped at the right edge', () => {
    const paragraphs = page([
      line('We are furnishing the following details of Statutory Registration Numbers and details of Bank for electronic', 48, 300, 478, 11),
      line('payment.', 48, 314, 36, 11),
    ]);
    expect(paragraphs).toHaveLength(1);
  });

  it('judges wrapping against the text’s own right edge when a table runs wider', () => {
    const paragraphs = page([
      line('We hereby declare that the above information are true and correct and we agree that the payment on account', 48, 300, 498, 10),
      line('of thisContract, in the event of award, be made in the above account maintained in the above mentioned', 48, 313, 490, 10),
      line('Bank.', 48, 326, 24, 10),
    ]);
    expect(paragraphs).toHaveLength(1);
  });

  it('centres a wide heading line with the centred line it wraps into', () => {
    const red = { serif: true, bold: true, italic: false, color: 'ff0000' };
    const paragraphs = page([
      { ...line('Drone (UAV)-based patrolling of various 765 kV and 400 kV transmission lines under different', 51, 90, 520, 13), font: red },
      { ...line('TLM offices of WR-II', 256, 105, 111, 13), font: red },
    ]);
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0]).toMatchObject({ align: 'center', indentPt: 0, text: expect.stringContaining('different TLM') });
  });

  it('right-aligns a line at the right edge', () => {
    const [attachment] = page([line('Attachment-6', 504, 50, 71, 13, true), line('Body', 48, 90, 400)]);
    expect(attachment.align).toBe('right');
  });

  it('justifies a paragraph whose full lines end at one edge', () => {
    const [cell] = paragraphsFromLines(
      [
        line('[Declaration of Micro/ Small/ Medium Enterprise under Micro/', 2, 10, 284, 11),
        line('Small & Medium Enterprises Development Act 2006, if', 2, 24, 284.5, 11),
        line('applicable]', 2, 38, 50, 11),
      ],
      290,
      0,
    );
    expect(cell).toMatchObject({ align: 'both', text: expect.stringContaining('if applicable]') });
  });

  it('keeps pieces of a row that sit apart with a tab stop', () => {
    const [name, address] = page([line('Name', 48, 200, 26, 11, true), line(':', 97, 200, 3, 11, true), line('Address', 48, 214, 40, 11, true), line(':', 97, 214, 3, 11, true)]);
    expect(name).toMatchObject({ text: 'Name\t:', tabStopsPt: [49] });
    expect(address.text).toBe('Address\t:');
  });

  it('lets the wrapped lines of a numbered paragraph join its tabbed first line', () => {
    const paragraphs = page([
      line('1.', 48, 300, 9, 11),
      line('We confirm that the declarations made in our bid, particularly Attachment-3 (QR) regarding', 84, 300, 480, 11),
      line('eligibility/qualification data and documents submitted in our bid in support of the declarations, are true', 48, 314, 520, 11),
    ]);
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0].text).toMatch(/^1\.\tWe confirm .* regarding eligibility/u);
  });

  it('keeps a list item’s wrapped lines under its text with a hanging indent', () => {
    const paragraphs = page([
      line('A.', 48, 300, 10, 11),
      line('Maximum value of Transmission & Distribution (T&D) works (including substation, Transmission lines,', 72, 300, 490, 11),
      line('distribution for all verticals), executed in any one financial year during the last 5 financial years taking', 72, 314, 495, 11),
      line('into account the completed as well as the works in progress. (T)', 72, 328, 300, 11),
    ]);
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0]).toMatchObject({ align: 'left', indentPt: 24, firstLineIndentPt: -24, tabStopsPt: [24] });
  });

  it('does not centre a wrapped line that sits under the text of a list item', () => {
    const paragraphs = page([
      line('B.', 48, 300, 10, 11, true),
      line('Value of existing commitments and ongoing similar works yet to be completed as on the 1st date', 72, 300, 495, 11, true),
      line('of quarter of the financial year in which the bids are opened(B) as on 1st date of the Quarter in', 72, 314, 480, 11, true),
    ]);
    expect(paragraphs.map((p) => p.align)).toEqual(['left']);
  });

  it('keeps a line’s bold and plain pieces and its superscripts as runs, and continues in the last look', () => {
    const bold = { serif: true, bold: true, italic: false };
    const plain = { serif: true, bold: false, italic: false };
    const paragraphs = page([
      {
        ...line('of quarter of the financial year in which the bids are opened(B) as on 1st date of the Quarter in', 72, 314, 480, 11),
        font: bold,
        spans: [
          { text: 'of quarter of the financial year in which the bids are opened(B) ', font: bold },
          { text: 'as on 1', font: plain },
          { text: 'st', font: plain, superscript: true },
          { text: ' date of the Quarter in', font: plain },
        ],
      },
      { ...line('which First Envelope Bids are to be opened.', 72, 328, 220, 11), font: plain },
    ]);
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0].runs?.map((run) => [run.text, run.bold, Boolean(run.superscript)])).toEqual([
      ['of quarter of the financial year in which the bids are opened(B) ', true, false],
      ['as on 1', false, false],
      ['st', false, true],
      [' date of the Quarter in which First Envelope Bids are to be opened.', false, false],
    ]);
  });

  it('puts the space after a closing superscript in plain text when the next line joins', () => {
    const plain = { serif: true, bold: false, italic: false };
    const paragraphs = page([
      { ...line('the work shall be finished on the 1st', 72, 314, 480, 11), font: plain, spans: [{ text: 'the work shall be finished on the 1', font: plain }, { text: 'st', font: plain, superscript: true }] },
      { ...line('of every month without fail.', 72, 328, 160, 11), font: plain },
    ]);
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0].runs?.map((run) => [run.text, Boolean(run.superscript)])).toEqual([
      ['the work shall be finished on the 1', false],
      ['st', true],
      [' of every month without fail.', false],
    ]);
  });

  it('ignores pieces by look that no longer spell the line’s text', () => {
    const [paragraph] = page([{ ...line('Changed text', 48, 100, 100, 11), spans: [{ text: 'Old ', font: { serif: false, bold: true, italic: false } }, { text: 'text' }] }]);
    expect(paragraph.runs).toBeUndefined();
    expect(paragraph.text).toBe('Changed text');
  });

  it('joins the spread-out words of a justified line with spaces, not tabs', () => {
    const [cell] = paragraphsFromLines(
      [line('Small', 2, 24, 30, 11), line('&', 42, 24, 8, 11), line('Medium', 60, 24, 40, 11), line('Act 2006, if', 110, 24, 176, 11)],
      290,
      0,
    );
    expect(cell.text).toBe('Small & Medium Act 2006, if');
  });
});

describe('paragraphsFromLines with a row split into pieces', () => {
  it('joins pieces of one visual row, left to right, before grouping', () => {
    const ocr = (l: OcrLine): OcrLine => ({ ...l, source: 'ocr' });
    const paragraphs = paragraphsFromLines([ocr(line('conjunct + े', 300, 100, 200)), ocr(line('धर्म → reph', 72, 101, 200))], 600);
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0].text).toBe('धर्म → reph conjunct + े');
  });
});

describe('pageBlocks', () => {
  const table: DetectedTable = {
    xPt: 50,
    yPt: 200,
    wPt: 300,
    hPt: 40,
    columns: [50, 200, 350],
    rows: [200, 220, 240],
    cells: [
      { row: 0, col: 0, rowSpan: 2, colSpan: 1, xPt: 50, yPt: 200, wPt: 150, hPt: 40 },
      { row: 0, col: 1, rowSpan: 1, colSpan: 1, xPt: 200, yPt: 200, wPt: 150, hPt: 20 },
      { row: 1, col: 1, rowSpan: 1, colSpan: 1, xPt: 200, yPt: 220, wPt: 150, hPt: 20 },
    ],
  };

  it('puts lines in their cells and keeps paragraphs above and below in order', () => {
    const blocks = pageBlocks(
      [
        line('Heading above', 50, 100, 200),
        line('आरक्षक / रसोइया', 55, 214, 80),
        line('अनारक्षित', 205, 204, 60),
        line('14', 205, 224, 20),
        line('Text below', 50, 300, 200),
      ],
      595,
      [table],
    );
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'table', 'paragraph']);
    // The gap above the table is kept as space after the paragraph before it.
    expect(blocks[0].kind === 'paragraph' && blocks[0].paragraph.spaceAfterPt).toBe(88);
    const grid = blocks[1].kind === 'table' ? blocks[1].table : null;
    expect(grid?.columnWidthsPt).toEqual([150, 150]);
    expect(grid?.rows.map((row) => row.cells.map((c) => [c.col, c.rowSpan, c.paragraphs.map((p) => p.text).join('|')]))).toEqual([
      [
        [0, 2, 'आरक्षक / रसोइया'],
        [1, 1, 'अनारक्षित'],
      ],
      [[1, 1, '14']],
    ]);
    expect(grid?.rows[0].cells[0].paragraphs[0].indentPt).toBe(5);
  });

  it('keeps text set beside a table on a scan: left of it before the table, right of it after', () => {
    const ocr = (text: string, xPt: number, yPt: number, wPt: number): OcrLine => ({
      ...line(text, xPt, yPt, wPt), source: 'ocr', fontSizePt: 12,
    });
    const blocks = pageBlocks(
      [
        ocr('Heading above', 50, 100, 200),
        ocr('Above, right', 400, 150, 60),
        ocr('अनारक्षित', 205, 204, 60),
        ocr('Note to the right', 400, 214, 120),
        ocr('Text below', 50, 300, 200),
      ],
      595,
      [{ ...table, xPt: 150, columns: [150, 200, 350], cells: table.cells.map((c) => (c.col === 0 ? { ...c, xPt: 150, wPt: 50 } : c)) }],
    );
    const texts = blocks.map((b) => (b.kind === 'paragraph' ? b.paragraph.text : b.kind));
    expect(texts).toEqual(['Heading above', 'Above, right', 'table', 'Note to the right', 'Text below']);
  });

  it('keeps text set left of a table before it, and beside a picture', () => {
    const ocr = (text: string, xPt: number, yPt: number, wPt: number): OcrLine => ({
      ...line(text, xPt, yPt, wPt), source: 'ocr', fontSizePt: 12,
    });
    const picture = { xPt: 50, yPt: 300, wPt: 80, hPt: 80, jpeg: new Uint8Array() };
    const blocks = pageBlocks(
      [ocr('Side label', 10, 210, 30), ocr('अनारक्षित', 205, 204, 60), ocr('₹ 500 fee', 200, 330, 100)],
      595,
      [table],
      [picture],
    );
    const texts = blocks.map((b) => (b.kind === 'paragraph' ? b.paragraph.text : b.kind));
    expect(texts).toEqual(['Side label', 'table', 'picture', '₹ 500 fee']);
  });

  it('is plain paragraphs when the page has no tables', () => {
    const blocks = pageBlocks([line('One', 50, 100, 100), line('Two', 50, 200, 100)], 595, []);
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'paragraph']);
  });

  it('places pictures by their top edge, and a picture inside a table in its cell', () => {
    const jpeg = new Uint8Array([1, 2, 3]);
    const blocks = pageBlocks(
      [line('Heading above', 50, 100, 200), line('अनारक्षित', 205, 204, 60), line('Text below', 50, 400, 200)],
      595,
      [table],
      [
        { xPt: 60, yPt: 300, wPt: 80, hPt: 60, jpeg },
        { xPt: 60, yPt: 205, wPt: 30, hPt: 30, jpeg },
      ],
    );
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'table', 'picture', 'paragraph']);
    const picture = blocks[2].kind === 'picture' ? blocks[2] : null;
    expect(picture?.indentPt).toBe(10);
    const grid = blocks[1].kind === 'table' ? blocks[1].table : null;
    expect(grid?.rows[0].cells[0].pictures).toHaveLength(1);
  });

  it('reads two-column digital pages column by column around a full-width table', () => {
    const colTable: DetectedTable = {
      xPt: 50,
      yPt: 300,
      wPt: 495,
      hPt: 40,
      columns: [50, 295, 545],
      rows: [300, 340],
      cells: [
        { row: 0, col: 0, rowSpan: 1, colSpan: 1, xPt: 50, yPt: 300, wPt: 245, hPt: 40 },
        { row: 0, col: 1, rowSpan: 1, colSpan: 1, xPt: 295, yPt: 300, wPt: 250, hPt: 40 },
      ],
      ruled: true,
    };
    const blocks = pageBlocks(
      [
        line('Full Width Title', 50, 60, 480, 18, true),
        line('Left column first line', 50, 120, 220),
        line('Right column first line', 320, 120, 220),
        line('Left column second line', 50, 136, 210),
        line('Right column second line', 320, 136, 210),
        line('Cell A', 60, 312, 80),
        line('Cell B', 305, 312, 80),
        line('Closing note below table', 50, 380, 300),
      ],
      595,
      [colTable],
    );
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'table', 'table', 'paragraph']);
    const texts = blocks.filter((b) => b.kind === 'paragraph').map((b) => b.paragraph.text);
    expect(texts).toEqual(['Full Width Title', 'Closing note below table']);
    // The columns sit side by side in one borderless row, each cell read top to bottom.
    const columns = blocks[1].kind === 'table' ? blocks[1].table : null;
    expect(columns?.borders).toBe(false);
    expect(columns?.rows).toHaveLength(1);
    expect(columns?.rows[0].cells.map((cell) => cell.paragraphs.map((p) => p.text))).toEqual([
      // Short columns keep their lines.
      ['Left column first line', 'Left column second line'],
      ['Right column first line', 'Right column second line'],
    ]);
    // Right column paragraphs are indented from the right column's own edge.
    expect(columns?.rows[0].cells[1].paragraphs[0].indentPt).toBe(0);
    expect(columns?.columnWidthsPt[0]).toBe(270);
  });

  it('reads two columns of running text one after the other, so the text flows', () => {
    const column = (x: number) =>
      Array.from({ length: 12 }, (_, k) => line(`${x === 50 ? 'Left' : 'Right'} article line ${k + 1} goes on and on`, x, 100 + k * 14, 220, 12));
    const blocks = pageBlocks([...column(50), ...column(320)], 595, []);
    expect(blocks.every((block) => block.kind === 'paragraph')).toBe(true);
    const texts = blocks.map((block) => (block.kind === 'paragraph' ? block.paragraph.text : ''));
    expect(texts[0]).toMatch(/^Left article line 1 /u);
    expect(texts[texts.length - 1]).toMatch(/Right article line 12 goes on and on$/u);
  });

  it('joins the wrapped lines of a short column of running text set beside another', () => {
    const left = [
      line('1. Digital Archive Standards', 50, 149, 166, 12.5, true),
      line('Regional engineering offices maintain archival', 50, 170.5, 214, 10.5),
      line('PDF copies of technical notices, field bulletins,', 50, 185.5, 216, 10.5),
      line('and bilingual inspection reports for public', 50, 200.5, 190, 10.5),
      line('verification across all zones.', 50, 215.5, 131, 10.5),
    ];
    const right = [
      line('3. Column Layout Verification', 320, 149, 176, 12.5, true),
      line('Multi-column bulletins must read strictly down', 320, 170.5, 211, 10.5),
      line('the left column before moving to the right', 320, 185.5, 190, 10.5),
      line('column so independent sections never merge', 320, 200.5, 212, 10.5),
      line('across the central gutter.', 320, 215.5, 116, 10.5),
    ];
    const blocks = pageBlocks([...left, ...right], 595, []);
    const columns = blocks[0].kind === 'table' ? blocks[0].table : null;
    expect(columns?.rows[0].cells.map((cell) => cell.paragraphs.map((p) => p.text))).toEqual([
      ['1. Digital Archive Standards', 'Regional engineering offices maintain archival PDF copies of technical notices, field bulletins, and bilingual inspection reports for public verification across all zones.'],
      ['3. Column Layout Verification', 'Multi-column bulletins must read strictly down the left column before moving to the right column so independent sections never merge across the central gutter.'],
    ]);
  });

  it('keeps an address beside the name fields, and the greeting below both', () => {
    const blocks = pageBlocks(
      [
        line('Bidder’s Name and Address :', 48, 170, 150, 11, true),
        line('To:', 400, 170, 16, 11, true),
        line('Contract Services', 400, 188, 80, 11),
        line('Name', 48, 205, 26, 11, true),
        line('Power Grid Corporation of India Ltd.', 400, 205, 168, 11),
        line('Address', 48, 220, 40, 11, true),
        line('Regional Head Quarter, Plot No.54,', 400, 220, 160, 11),
        line('Dear Sir,', 48, 260, 40, 11),
        line('We are furnishing the following details of Statutory Registration Numbers and details of Bank.', 48, 310, 500, 11),
      ],
      595,
      [],
    );
    expect(blocks.map((b) => b.kind)).toEqual(['table', 'paragraph', 'paragraph']);
    // The gap under the greeting, read in a part of the page of its own, is kept.
    expect(blocks[2].kind === 'paragraph' && blocks[2].paragraph.spaceBeforePt).toBe(39);
    const columns = blocks[0].kind === 'table' ? blocks[0].table : null;
    expect(columns?.rows[0].cells.map((cell) => cell.paragraphs.map((p) => p.text))).toEqual([
      ['Bidder’s Name and Address :', 'Name', 'Address'],
      ['To:', 'Contract Services', 'Power Grid Corporation of India Ltd.', 'Regional Head Quarter, Plot No.54,'],
    ]);
    expect(blocks[1].kind === 'paragraph' && blocks[1].paragraph).toMatchObject({ text: 'Dear Sir,', spaceBeforePt: 29 });
  });

  it('shades table cells the PDF fills, and turns a coloured band with text into a shaded box', () => {
    const blocks = pageBlocks(
      [
        line('(Information for E-payment, PF details and declaration)', 71, 135, 470, 11, true),
        line('अनारक्षित', 205, 204, 60),
      ],
      595,
      [{ ...table, ruled: true }],
      [],
      [
        { xPt: 48, yPt: 130, wPt: 519, hPt: 28, color: 'b8cce3' },
        // Green over the right column's lower cell only.
        { xPt: 200, yPt: 219, wPt: 150, hPt: 21, color: 'ccffcc' },
      ],
    );
    expect(blocks.map((b) => b.kind)).toEqual(['table', 'table']);
    const band = blocks[0].kind === 'table' ? blocks[0].table : null;
    expect(band).toMatchObject({ borders: false, xPt: 48, columnWidthsPt: [519] });
    expect(band?.rows[0]).toMatchObject({ heightPt: 28, cells: [{ shading: 'b8cce3' }] });
    expect(band?.rows[0].cells[0].paragraphs[0]).toMatchObject({ align: 'center' });
    const grid = blocks[1].kind === 'table' ? blocks[1].table : null;
    expect(grid?.rows.flatMap((row) => row.cells.map((cell) => cell.shading))).toEqual([undefined, undefined, 'ccffcc']);
  });

  it('places a cell number in the middle of a tall cell when the PDF does', () => {
    const tall: DetectedTable = {
      xPt: 50, yPt: 200, wPt: 300, hPt: 120, columns: [50, 100, 350], rows: [200, 320], ruled: true,
      cells: [
        { row: 0, col: 0, rowSpan: 1, colSpan: 1, xPt: 50, yPt: 200, wPt: 50, hPt: 120 },
        { row: 0, col: 1, rowSpan: 1, colSpan: 1, xPt: 100, yPt: 200, wPt: 250, hPt: 120 },
      ],
    };
    const blocks = pageBlocks([line('3b.', 60, 254, 14, 11), line('Are you a MSE owned by SC/ST', 104, 203, 200, 11)], 595, [tall]);
    const grid = blocks[0].kind === 'table' ? blocks[0].table : null;
    expect(grid?.rows[0].cells.map((cell) => cell.verticalAlign)).toEqual(['center', undefined]);
  });
});

describe('fontSizePtOf', () => {
  it('takes a text-layer line’s height as its size, and most of an OCR box’s height', () => {
    expect(fontSizePtOf({ hPt: 10 })).toBe(10);
    expect(fontSizePtOf({ hPt: 10, source: 'embedded' })).toBe(10);
    expect(fontSizePtOf({ hPt: 15, source: 'ocr' })).toBe(12);
  });

  it('takes the size a line carries when its box also holds superscripts', () => {
    expect(fontSizePtOf({ hPt: 12.9, source: 'embedded', fontSizePt: 10.5 })).toBe(10.5);
  });
});

describe('pageMargins', () => {
  it('puts the margins at the content edges, within what Word prints', () => {
    const margins = pageMargins([line('Attachment-6', 504, 50, 71), line('Body text', 48, 90, 300), line('Page 1 of 3', 480, 800, 50, 8)], [], 595, 842);
    expect(margins).toEqual({ leftPt: 48, rightPt: 20, topPt: 50, bottomPt: 34 });
  });

  it('keeps half an inch on an empty page', () => {
    expect(pageMargins([], [], 595, 842)).toEqual({ leftPt: 36, rightPt: 36, topPt: 36, bottomPt: 36 });
  });
});

describe('textBoxes', () => {
  const box = (xPt: number, yPt: number, wPt: number, hPt: number): DetectedTable => ({
    xPt, yPt, wPt, hPt, columns: [xPt, xPt + wPt], rows: [yPt, yPt + hPt], cells: [{ row: 0, col: 0, rowSpan: 1, colSpan: 1, xPt, yPt, wPt, hPt }], ruled: true,
  });

  it('keeps a box around a note and leaves out a page frame and an empty box', () => {
    const note = line('नमूना दस्तावेज़ — केवल परीक्षण के लिए', 56, 72, 220, 9);
    const body = line('सभी अभिभावकों को सूचित किया जाता है', 56, 200, 400);
    const kept = textBoxes([box(54, 70, 226, 13), box(20, 20, 555, 800), box(300, 300, 100, 60)], [note, body], [], 595, 842);
    expect(kept.map((b) => b.yPt)).toEqual([70]);
  });

  it('leaves out a box beside other text', () => {
    const photo = line('Recent Passport Size Photograph', 480, 115, 60, 9);
    const body = line('Certificate No.: ........ Date: ........', 68, 115, 330, 9);
    expect(textBoxes([box(471, 110, 75, 65)], [photo, body], [], 595, 842)).toEqual([]);
  });

  it('leaves out a box that text runs across', () => {
    const across = line('Label: value written over the box edge', 56, 72, 300, 9);
    expect(textBoxes([box(54, 70, 120, 13)], [across], [], 595, 842)).toEqual([]);
  });
});

describe('paragraphsFromLines on a scan', () => {
  const ocr = (text: string, xPt: number, yPt: number, wPt: number): OcrLine => ({ ...line(text, xPt, yPt, wPt, 8), fontSizePt: 8, source: 'ocr' });

  it("joins a list item's wrapped lines and starts the next item anew", () => {
    const paragraphs = paragraphsFromLines(
      [
        ocr('a) Loading at store, unloading at site and transportation of all', 50, 100, 450),
        ocr('necessary materials for the job shall be in the scope of vendor.', 70, 112, 300),
        ocr('b) Gang evaluation, screening and medical test of all workers in', 50, 124, 450),
        ocr('scope of vendor.', 70, 136, 80),
      ],
      595,
      50,
      500,
    );
    expect(paragraphs.map((paragraph) => paragraph.text.slice(0, 2))).toEqual(['a)', 'b)']);
  });
});
