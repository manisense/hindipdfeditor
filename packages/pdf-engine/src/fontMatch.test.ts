import { expect, it } from 'vitest';

import { fontHintFromPdfFont, replacementFontFor } from './fontMatch';

it('reads weight, style and family from real PDF font names', () => {
  expect(fontHintFromPdfFont('ABCDEE+Cambria,BoldItalic', 'serif', false)).toEqual({ serif: true, bold: true, italic: true, match: 'Caladea', family: 'Cambria' });
  expect(fontHintFromPdfFont('JAAAAA+Times-Bold', 'serif', false)).toEqual({ serif: true, bold: true, italic: false, match: 'Tinos', family: 'Times New Roman' });
  expect(fontHintFromPdfFont('LAAAAA+Arial-BoldMT', 'sans-serif', false)).toEqual({ serif: false, bold: true, italic: false, match: 'Arimo', family: 'Arial' });
  expect(fontHintFromPdfFont('ABCDEE+Hind', 'sans-serif', true)).toEqual({ serif: false, bold: false, italic: true, match: 'Hind' });
  expect(fontHintFromPdfFont('ABCDEE+Calibri', 'sans-serif', false).match).toBe('Carlito');
  expect(fontHintFromPdfFont('ABCDEE+ArialUnicodeMS', 'sans-serif', false).match).toBeUndefined();
  expect(fontHintFromPdfFont('EAAAAA+Verdana', 'sans-serif', false).match).toBeUndefined();
  expect(fontHintFromPdfFont('ABCDEE+NotoSerifDevanagari-Regular', 'sans-serif', false).serif).toBe(true);
  expect(fontHintFromPdfFont('CIDFont+F1', 'serif', false).serif).toBe(true);
});

it('maps a hint to the bundled replacement font', () => {
  expect(replacementFontFor({ serif: true, bold: true, italic: true })).toEqual({
    fontFamily: 'NotoSerifDevanagari',
    fontWeight: 'bold',
    fontStyle: 'italic',
  });
  expect(replacementFontFor(undefined)).toEqual({ fontFamily: 'NotoSansDevanagari', fontWeight: 'normal' });
  expect(replacementFontFor({ serif: true, bold: false, italic: false, match: 'Tinos' }).fontFamily).toBe('Tinos');
});

it('names the original family the way Word does, only for common fonts', () => {
  const family = (name: string) => fontHintFromPdfFont(name, undefined, false).family;
  expect(family('BCEBEE+TimesNewRomanPS-BoldMT')).toBe('Times New Roman');
  expect(family('BCDFEE+BookAntiqua-BoldItalic')).toBe('Book Antiqua');
  expect(family('BCDMEE+Arial-ItalicMT')).toBe('Arial');
  expect(family('BCEKEE+Tahoma')).toBe('Tahoma');
  expect(family('BCDPEE+Georgia-Italic')).toBe('Georgia');
  expect(family('ABCDEE+Mangal')).toBe('Mangal');
  expect(family('ABCDEE+NirmalaUI-Bold')).toBe('Nirmala UI');
  expect(family('Helvetica')).toBe('Arial');
  expect(family('CIDFont+F1')).toBeUndefined();
  expect(family('ABCDEE+Kruti_Dev_010')).toBeUndefined();
});
