import { describe, expect, it } from 'vitest';

import type { OcrLine } from './model';
import { looksLikeForm, withFieldsRead, withLaterReading, withoutEditedLine, withSparseLines } from './sparseLines';

const line = (text: string, xPt: number, yPt: number, wPt: number, confidence = 95, hPt = 12): OcrLine => ({
  id: `${text}@${xPt}`,
  text,
  xPt,
  yPt,
  wPt,
  hPt,
  source: 'ocr',
  confidence,
});
const texts = (lines: OcrLine[]) => lines.map((each) => each.text);

describe('looksLikeForm', () => {
  it('sees rows of separate pieces', () => {
    expect(looksLikeForm([line('City', 20, 10, 20), line('Pune', 100, 10, 40), line('Name', 20, 40, 30), line('Asha', 100, 40, 40)])).toBe(true);
  });
  it('sees several unsure lines', () => {
    expect(looksLikeForm([line('AISq0IS', 20, 10, 60, 40), line('Sf', 20, 40, 20, 44)])).toBe(true);
  });
  it('sees blanks to fill', () => {
    expect(looksLikeForm([line('Name of Shop: ... Laxmi Stores...', 20, 10, 240), line('Date: ..........', 20, 40, 120)])).toBe(true);
  });
  it('leaves a page of paragraphs alone', () => {
    expect(looksLikeForm([line('City', 20, 10, 20, 40), { ...line('Pune', 100, 10, 40, 40), source: 'embedded' }])).toBe(false);
    expect(looksLikeForm([line('First line of a letter', 20, 10, 300), line('and its second line', 20, 26, 300), line('Page 1', 150, 60, 30)])).toBe(false);
  });
});

describe('withSparseLines', () => {
  it('replaces a label joined to its value by the two pieces', () => {
    const merged = withSparseLines([line('Company: __Asha Works', 20, 10, 300, 58)], [line('Company:', 20, 12, 90), line('Asha Works', 140, 10, 180, 92)]);
    expect(texts(merged)).toEqual(['Asha Works', 'Company:']);
  });
  it('adds a heading the page reading passed over', () => {
    expect(texts(withSparseLines([line('OF COMPLETION', 60, 60, 120)], [line('CERTIFICATE', 20, 10, 300, 95, 40)]))).toEqual(['CERTIFICATE', 'OF COMPLETION']);
  });
  it('keeps the surer of two readings of one line', () => {
    expect(texts(withSparseLines([line('City', 20, 10, 40, 96)], [line('Clty', 20, 10, 40, 80)]))).toEqual(['City']);
    expect(texts(withSparseLines([line('course Title', 20, 10, 80, 26)], [line('Course Title', 20, 10, 80, 96)]))).toEqual(['Course Title']);
  });
  it('drops marks read as letters and unsure pieces', () => {
    expect(withSparseLines([line('( Ve', 20, 10, 30, 48)], [line('Tw', 200, 10, 30, 26), line('-', 300, 10, 5, 95)])).toEqual([]);
  });
  it('keeps a doubtful line that holds a whole word or number', () => {
    expect(texts(withSparseLines([line('03.06.2016 Td WNR', 20, 10, 200, 53)], []))).toEqual(['03.06.2016 Td WNR']);
  });
  it('keeps a doubtful Hindi line when the pieces leave its label out', () => {
    expect(texts(withSparseLines([line('फोन : 0141-256', 20, 10, 100, 0)], [line('0141-256', 45, 10, 75, 85)]))).toEqual(['फोन : 0141-256']);
  });
  it('keeps Hindi lines, which the English pieces misread', () => {
    const hindi = [line('पंजीकरण संख्या', 20, 10, 120, 70), line('दिनांक', 20, 40, 60, 45)];
    expect(texts(withSparseLines(hindi, [line('dofipeur wear', 20, 10, 120, 90)]))).toEqual(['पंजीकरण संख्या', 'दिनांक']);
  });
});

it('does not offer a line being edited a second time', () => {
  const before = [line('Company: Asha', 20, 10, 200, 90), line('City', 20, 40, 40, 50)];
  const pieces = [line('Company:', 20, 10, 80), line('Asha', 140, 10, 80), line('City', 20, 40, 40)];
  expect(texts(withFieldsRead(before, before.slice(1), pieces))).toEqual(['City']);
});

describe('withoutEditedLine', () => {
  const row = line('Name Asha', 20, 10, 200);
  const below = line('City', 20, 40, 60);
  it('takes out the line being edited', () => {
    const touching = line('Asha', 100, 12, 60);
    expect(texts(withoutEditedLine([row, touching, below], row))).toEqual(['Asha', 'City']);
  });
  it('takes out pieces that replaced it while the edit was made', () => {
    expect(texts(withoutEditedLine([line('Name', 20, 10, 40), line('Asha', 100, 10, 50), below], row))).toEqual(['City']);
  });
});

describe('withLaterReading', () => {
  const [title, row, foot] = [line('Register', 20, 10, 100), line('Item Rate', 20, 40, 200), line('Page 1', 20, 90, 40)];
  const [item, rate] = [line('Item', 20, 40, 60), line('Rate', 150, 40, 60)];
  const read = [title, item, rate, foot];
  it('puts cells in place of the row they were read from', () => {
    expect(texts(withLaterReading([title, row, foot], [title, row, foot], read))).toEqual(['Register', 'Item', 'Rate', 'Page 1']);
  });
  it('offers nothing over a line taken to edit meanwhile, or before', () => {
    expect(texts(withLaterReading([title, row, foot], [title, foot], read))).toEqual(['Register', 'Page 1']);
    expect(texts(withLaterReading([title, foot], [title, foot], read, [row]))).toEqual(['Register', 'Page 1']);
  });
  it('keeps lines that came from elsewhere since', () => {
    expect(texts(withLaterReading([title, row], [title, row, foot], [title, item, rate]))).toEqual(['Register', 'Item', 'Rate', 'Page 1']);
  });
});

describe('a sure line the scattered reading has in pieces', () => {
  const inPieces = (text: string, gapPt: number) => {
    const whole = line(text, 20, 10, 200 + gapPt, 96);
    return texts(withSparseLines([whole], [line('goods received in', 20, 10, 100), line('good condition', 120 + gapPt, 10, 100)]));
  };
  it('stays whole when it is justified text', () => {
    expect(inPieces('goods received in good condition', 6)).toEqual(['goods received in good condition']);
  });
  it('is parted at a wide gap, or when it holds a label', () => {
    expect(inPieces('goods received in good condition', 20)).toHaveLength(2);
    expect(inPieces('goods received in: good condition', 6)).toHaveLength(2);
  });
});
