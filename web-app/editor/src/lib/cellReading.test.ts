import { describe, expect, it } from 'vitest';

import { cleanCellReading, mergeCellReadings } from './cellReading';

it('drops unsure speckle words at the ends of a cell', () => {
  expect(cleanCellReading([
    { text: 'विज्ञान', confidence: 95 },
    { text: 'प्रदर्शनी', confidence: 94 },
    { text: 'का', confidence: 21 },
  ])).toEqual({ text: 'विज्ञान प्रदर्शनी', confidence: 94.5 });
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
    expect(mergeCellReadings('4.03.2026 (शनिवार)', '14.03.2026 (2fFaw)', 'eng', isKnown)).toBe('14.03.2026 (शनिवार)');
    expect(mergeCellReadings('30.03.2026 (सोमवार)', '30.03.2026 (THAR)', 'eng', isKnown)).toBe('30.03.2026 (सोमवार)');
  });

  it('keeps the winning reading for words neither model is sure of', () => {
    expect(mergeCellReadings('परीक्षा एबीसी', 'Pariksha ABC', 'eng', isKnown)).toBe('परीक्षा ABC');
    expect(mergeCellReadings('परीक्षा एबीसी', 'Pariksha ABC', 'hin', isKnown)).toBe('परीक्षा एबीसी');
  });

  it('keeps a real English cell English', () => {
    expect(mergeCellReadings('लेवल 1', 'Level 1', 'eng', isKnown)).toBe('Level 1');
  });

  it('gives up when the readings split into different words', () => {
    expect(mergeCellReadings('14.03.2026 (शनिवार)', '14.03.2026 ( 2fFaw)', 'eng', isKnown)).toBeNull();
  });
});
