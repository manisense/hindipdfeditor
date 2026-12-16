import { describe, expect, it } from 'vitest';

import { glyphGaps, glyphText } from './drawnGlyphs';

const run = (text: string, xPt: number, wPt: number) => ({ text, xPt, yPt: 87.7, wPt, hPt: 11.3 });

describe('glyphGaps', () => {
  // A CEN notice: "income is below Rs. 8 Lakh", with "Rs" drawn as two shapes and a dot too small
  // to be one.
  const before = run('family gross annual income is below', 92.4, 169.7);
  const after = run('8 Lakh (Rupees eight lakh) are to be identified', 287.6, 271.8);
  const shapes = [
    { xPt: 266.8, yPt: 87.9, wPt: 6.4, hPt: 8.2 },
    { xPt: 274.1, yPt: 89.8, wPt: 4.7, hPt: 6.5 },
  ];

  it('finds one gap, from the first shape to just before the next run', () => {
    const gaps = glyphGaps(shapes, [before, after]);
    expect(gaps).toHaveLength(1);
    expect(gaps[0].box.xPt).toBeCloseTo(265.8, 1);
    expect(gaps[0].box.wPt).toBeCloseTo(20.8, 1);
    expect(gaps[0].after).toBe(after);
  });

  it('leaves out shapes at the end of a line or before a wide gap', () => {
    expect(glyphGaps(shapes, [before])).toEqual([]);
    expect(glyphGaps(shapes, [before, run('far column', 400, 50)])).toEqual([]);
  });
});

describe('glyphText', () => {
  it('keeps a currency sign read, puts a rupee sign before an amount, and drops the rest', () => {
    expect(glyphText('Rs.', '8 Lakh')).toBe('Rs.');
    // Letters of the runs beside can be read with it.
    expect(glyphText('r Rs. ¢', '8 Lakh')).toBe('Rs.');
    expect(glyphText('%', '8 Lakh')).toBe('₹');
    expect(glyphText(null, '500/-')).toBe('₹');
    expect(glyphText('%', 'Lakh')).toBeNull();
    // A box read as a letter before a number is not a rupee sign.
    expect(glyphText('O', '1 year')).toBeNull();
    expect(glyphText('[ ]', '2 years')).toBeNull();
  });
});
