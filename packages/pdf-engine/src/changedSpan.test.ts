import { describe, expect, it } from 'vitest';

import { applyChangedSpans, changedSpan, isUnchangedReplacement } from './changedSpan';
import type { Edit } from './model';

// 1 pt per spacing character; Devanagari vowel signs and the virama take no width of their own,
// as in a real font. Lines are drawn at x=100 with their natural width.
const measure = (text: string) => [...text].filter((ch) => !/[\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962\u0963]/u.test(ch)).length;

describe('changedSpan', () => {
  it('returns null when nothing changed', () => {
    expect(changedSpan('आवेदन की तारीख', 'आवेदन की तारीख', 100, 14, measure)).toBeNull();
  });

  it('redraws only the edited word in the middle of a line', () => {
    // "जमा करने और थल्क भुगतान": fix the OCR slip थल्क → शुल्क only.
    const original = 'जमा करने और थल्क भुगतान';
    const span = changedSpan(original, 'जमा करने और शुल्क भुगतान', 100, measure(original), measure);
    expect(span).toEqual({ xPt: 100 + measure('जमा करने और '), wPt: measure('थल्क'), text: 'शुल्क' });
  });

  it('extends to the end of the line when the new word needs more room', () => {
    const original = 'name: Ram Kumar';
    const span = changedSpan(original, 'name: Ramchandra Kumar', 100, 15, measure);
    expect(span).toEqual({ xPt: 106, wPt: 9, text: 'Ramchandra Kumar' });
  });

  it('takes the rest of the line for a change at the end', () => {
    const span = changedSpan('Date: 03.05.2025', 'Date: 04.05.2025', 100, 16, measure);
    expect(span).toEqual({ xPt: 106, wPt: 10, text: '04.05.2025' });
  });

  it('scales measured widths to the original line width', () => {
    const span = changedSpan('ab cd', 'ab XY', 0, 10, measure);
    expect(span).toEqual({ xPt: 6, wPt: 4, text: 'XY' });
  });
});

describe('applyChangedSpans', () => {
  const mask: Edit = { type: 'mask', id: 'm', page: 0, xPt: 97, yPt: 50, wPt: 30, hPt: 12, color: '#fff', kind: 'replace' };
  const text = (value: string, extra: object = {}): Edit => ({
    type: 'text', id: 't', page: 0, xPt: 100, yPt: 50, fontSizePt: 10, text: value, color: '#000',
    fontFamily: 'Hind', widthPt: 40, maskId: 'm',
    original: { text: 'ab cd', xPt: 100, wPt: 5, editXPt: 100, fontSizePt: 10 }, ...extra,
  });
  const m = (_edit: unknown, value: string) => [...value].length;

  it('drops an unchanged replacement and its mask', () => {
    expect(applyChangedSpans([mask, text('ab cd')], m)).toEqual([]);
  });

  it('narrows the mask and the text to the changed word', () => {
    const [narrowMask, narrowText] = applyChangedSpans([mask, text('ab XY')], m);
    expect(narrowMask).toMatchObject({ xPt: 102.5, wPt: 3, yPt: 50, hPt: 12 });
    expect(narrowText).toMatchObject({ xPt: 103, text: 'XY' });
    expect(narrowText).not.toHaveProperty('widthPt');
  });

  it('snaps span edges to real word gaps on the page', () => {
    const gap = (_mask: unknown, x: number) => (x < 103.5 ? { startPt: 101.6, endPt: 102.4 } : null);
    const [snapMask, snapText] = applyChangedSpans([mask, text('ab XY')], m, gap);
    expect(snapMask).toMatchObject({ xPt: 102, wPt: 3.5 });
    expect(snapText).toMatchObject({ xPt: 102.4, text: 'XY' });
  });

  it('shrinks longer new words to the cleared span, keeping their baseline', () => {
    // Original "ab cd" (5 pt) followed by other text; "cd" → "XYZW" needs 4 pt but only 2 pt is clear.
    const [, fitted] = applyChangedSpans([mask, text('ab XYZW')], m, undefined, () => 1);
    expect(fitted).toMatchObject({ xPt: 103, text: 'XYZW' });
    expect((fitted as { fontSizePt: number }).fontSizePt).toBeCloseTo(7.5); // capped at 25 % smaller
    expect((fitted as { yPt: number }).yPt).toBeCloseTo(52.5); // baseline stays at yPt + 10
  });

  it('lets longer new words run into blank space after the line before shrinking them', () => {
    // "cd" → "XYZW" needs 4 pt, 2 pt is cleared; the page is blank up to x = 120.
    const free = (_mask: unknown, fromPt: number) => (fromPt <= 105.5 ? 120 : fromPt);
    const [grownMask, grown] = applyChangedSpans([mask, text('ab XYZW')], m, undefined, () => 1, free);
    expect(grown).toMatchObject({ xPt: 103, text: 'XYZW', fontSizePt: 10, yPt: 50 });
    expect(grownMask).toMatchObject({ xPt: 102.5, wPt: 5 }); // clears 102.5 → 107.5, not to 120
  });

  it('shrinks only by what the blank space after the line cannot hold', () => {
    const free = () => 106;
    const [, fitted] = applyChangedSpans([mask, text('ab XYZW')], m, undefined, () => 1, free);
    expect((fitted as { fontSizePt: number }).fontSizePt).toBeCloseTo(7.5); // 2.5 pt room for 4 pt, capped
    const roomy = () => 106.7; // 106.7 − 0.5 pad − 103 = 3.2 pt for 4 pt → 80 %
    const [, partly] = applyChangedSpans([mask, text('ab XYZW')], m, undefined, () => 1, roomy);
    expect((partly as { fontSizePt: number }).fontSizePt).toBeCloseTo(8);
  });

  it('puts words typed after the end of the line right after it, not past the blank that follows', () => {
    // "ab cd" ends at 105; the page is blank from there to 125, where the gap search would land.
    const gap = (_mask: unknown, x: number) => (x >= 104.5 ? { startPt: 105.2, endPt: 125 } : null);
    const [, appended] = applyChangedSpans([mask, text('ab cd X')], m, gap);
    expect(appended).toMatchObject({ text: ' X' });
    expect((appended as { xPt: number }).xPt).toBeCloseTo(105);
  });

  it('leaves a moved edit whole', () => {
    expect(applyChangedSpans([mask, text('ab XY', { xPt: 120 })], m)[1]).toMatchObject({ text: 'ab XY', xPt: 120 });
  });
});

describe('isUnchangedReplacement', () => {
  const edit = {
    type: 'text' as const,
    id: 't',
    page: 0,
    xPt: 10,
    yPt: 10,
    fontSizePt: 12,
    color: '#000',
    fontFamily: 'Caladea',
    text: 'Dear Sir,',
    maskId: 'm',
    original: { text: 'Dear Sir,', xPt: 10, wPt: 50, editXPt: 10, fontSizePt: 12 },
  };

  it('holds for a line opened and left as it was', () => {
    expect(isUnchangedReplacement(edit)).toBe(true);
  });

  it('fails once the text, place or size changes, or for new text', () => {
    expect(isUnchangedReplacement({ ...edit, text: 'Dear Madam,' })).toBe(false);
    expect(isUnchangedReplacement({ ...edit, xPt: 12 })).toBe(false);
    expect(isUnchangedReplacement({ ...edit, fontSizePt: 14 })).toBe(false);
    expect(isUnchangedReplacement({ ...edit, original: undefined })).toBe(false);
    expect(isUnchangedReplacement({ ...edit, maskId: undefined })).toBe(false);
  });
});

it('keeps a changed word on the slope of its line', () => {
  const text = 'one two six';
  const edits: Edit[] = [
    { type: 'mask', id: 'm', page: 0, xPt: 100, yPt: 0, wPt: 11, hPt: 12, color: '#ffffff', kind: 'replace' },
    { type: 'text', id: 't', page: 0, xPt: 100, yPt: 50, fontSizePt: 10, text: 'one ten six', color: '#000000', fontFamily: 'Tinos', slope: 0.05, maskId: 'm', original: { text, xPt: 100, wPt: 11, editXPt: 100, fontSizePt: 10 } },
  ];
  const word = applyChangedSpans(edits, (_, run) => measure(run)).find((edit) => edit.type === 'text');
  expect(word).toMatchObject({ text: 'ten', xPt: 104 });
  expect(word?.yPt).toBeCloseTo(50.2);
});
