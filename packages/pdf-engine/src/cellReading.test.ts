import { describe, expect, it } from 'vitest';

import { agreedCellNumber, cleanCellReading, mergeCellReadings, tidyCellDates, tidySerialHeading } from './cellReading';

it('drops unsure speckle words at the ends of a cell', () => {
  expect(cleanCellReading([
    { text: 'विज्ञान', confidence: 95 },
    { text: 'प्रदर्शनी', confidence: 94 },
    { text: 'का', confidence: 21 },
  ])).toMatchObject({ text: 'विज्ञान प्रदर्शनी', confidence: 94.5 });
  expect(cleanCellReading([{ text: '|', confidence: 80 }, { text: '10:00', confidence: 96 }, { text: '.', confidence: 30 }])?.text).toBe('10:00');
});

it('keeps sure short words and words in the middle', () => {
  expect(cleanCellReading([{ text: 'नाम', confidence: 90 }, { text: 'का', confidence: 88 }])?.text).toBe('नाम का');
  expect(cleanCellReading([{ text: 'अ', confidence: 90 }, { text: 'व', confidence: 20 }, { text: 'ब', confidence: 90 }])?.text).toBe('अ व ब');
});

it('returns null for a cell of speckle only', () => {
  expect(cleanCellReading([{ text: '०', confidence: 12 }, { text: ',', confidence: 50 }])).toBeNull();
  expect(cleanCellReading([])).toBeNull();
});

describe('mergeCellReadings', () => {
  const known = new Set(['शनिवार', 'सोमवार', 'मंगलवार', 'परीक्षा']);
  const isKnown = (word: string) => known.has(word);

  it('takes numbers from the English reading and known Hindi words from the Hindi one', () => {
    // A 100 dpi scan of a UPPSC exam calendar: Hindi drops the Latin "1", English makes the day junk.
    expect(mergeCellReadings('4.03.2026 (शनिवार)', '14.03.2026 (2fFaw)', 'eng', isKnown)).toEqual({ text: '14.03.2026 (शनिवार)', sure: true });
    expect(mergeCellReadings('30.03.2026 (सोमवार)', '30.03.2026 (THAR)', 'eng', isKnown)).toEqual({ text: '30.03.2026 (सोमवार)', sure: true });
  });

  it('keeps the winning reading for words neither model is sure of', () => {
    expect(mergeCellReadings('परीक्षा एबीसी', 'Pariksha ABC', 'eng', isKnown)).toEqual({ text: 'परीक्षा ABC', sure: false });
    expect(mergeCellReadings('परीक्षा एबीसी', 'Pariksha ABC', 'hin', isKnown)?.text).toBe('परीक्षा एबीसी');
  });

  it('keeps a real English cell English', () => {
    expect(mergeCellReadings('लेवल 1', 'Level 1', 'eng', isKnown)).toEqual({ text: 'Level 1', sure: false });
  });

  it('does not vouch for a cell from a short common word', () => {
    expect(mergeCellReadings('का', 'ka', 'hin', (w) => w === 'का')).toEqual({ text: 'का', sure: false });
    expect(mergeCellReadings('४', '1', 'eng', () => false)).toEqual({ text: '1', sure: false });
  });

  it('gives up when the readings split into different words', () => {
    expect(mergeCellReadings('14.03.2026 (शनिवार)', '14.03.2026 ( 2fFaw)', 'eng', isKnown)).toBeNull();
  });
});

describe('tidyCellDates', () => {
  it('joins a dd.mm.yyyy date OCR split with a space or a stray dot', () => {
    expect(tidyCellDates('22.03 2026 (रविवार)')).toBe('22.03.2026 (रविवार)');
    expect(tidyCellDates('08.04 .2026 (बुधवार)')).toBe('08.04.2026 (बुधवार)');
    expect(tidyCellDates('14 .03.2026')).toBe('14.03.2026');
  });

  it('leaves numbers that are not such a date alone', () => {
    expect(tidyCellDates('पद 12 2026 में')).toBe('पद 12 2026 में');
    expect(tidyCellDates('45/2001 03 मई 2000')).toBe('45/2001 03 मई 2000');
    expect(tidyCellDates('1.5 2026')).toBe('1.5 2026');
  });
});

describe('agreedCellNumber', () => {
  it('keeps a bare number both models read the same, in the English form', () => {
    expect(agreedCellNumber('6', '6')).toBe('6');
    expect(agreedCellNumber('२.', '2')).toBe('2');
    expect(agreedCellNumber('(12)', '(12)')).toBe('(12)');
  });

  it('refuses readings that differ, are not one bare number, or are empty', () => {
    expect(agreedCellNumber('8', '6')).toBeNull();
    expect(agreedCellNumber('रथ', '4')).toBeNull();
    expect(agreedCellNumber('6 7', '6 7')).toBeNull();
    expect(agreedCellNumber('I', '1')).toBeNull();
    expect(agreedCellNumber('', '')).toBeNull();
  });
});

it("keeps each kept word whole, boxes included, for the word merge", () => {
  const w = (text: string, x: number, confidence: number) => ({ text, x, y: 0, width: 30, height: 10, confidence });
  const cleaned = cleanCellReading([w("०", 0, 20), w("भवन", 40, 90), w("8ा५50", 80, 30), w(".", 120, 10)]);
  expect(cleaned?.words.map((word) => word.x)).toEqual([40, 80]);
});

describe('tidySerialHeading', () => {
  it('puts back the dots of क्र.सं. alone in a cell, and leaves other text', () => {
    expect(['क्रसं,', 'क्र सं', 'क्र.सं.', 'क्रसं.'].map(tidySerialHeading)).toEqual(['क्र.सं.', 'क्र.सं.', 'क्र.सं.', 'क्र.सं.']);
    expect(tidySerialHeading('क्रसं, 5 परीक्षा')).toBe('क्रसं, 5 परीक्षा');
  });
});
