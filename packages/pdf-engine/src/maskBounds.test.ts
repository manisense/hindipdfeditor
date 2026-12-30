import { expect, it } from 'vitest';

import { clampMaskToNeighbours, replacementMask } from './maskBounds';
import type { OcrLine } from './model';

/** A body line set at 11.04 pt with 12.9 pt leading, as in a Word-made tender form. */
function line(id: string, baselineYPt: number, xPt = 41, wPt = 500): OcrLine {
  const hPt = 11.04;
  return { id, text: id, xPt, yPt: baselineYPt - 0.95 * hPt, wPt, hPt, baselineYPt, source: 'embedded' };
}

const above = line('above', 310.7);
const own = line('own', 323.6);
const below = line('below', 336.5);
/** The tap-to-edit mask: 35% of the line height above it plus a 3 pt margin all round. */
const padded = { xPt: own.xPt - 3, yPt: own.yPt - 0.35 * own.hPt - 3, wPt: own.wPt + 6, hPt: own.hPt * 1.35 + 6 };

it('stops a padded mask at the bottom of the line above and the top of the line below', () => {
  const rect = clampMaskToNeighbours(padded, [own], [above, own, below]);
  expect(rect.yPt).toBeCloseTo(above.yPt + above.hPt);
  expect(rect.yPt + rect.hPt).toBeCloseTo(below.yPt);
  expect(rect.xPt).toBe(padded.xPt);
  expect(rect.wPt).toBe(padded.wPt);
});

it('keeps the glyph centres of the line above out of the mask, so export does not delete them', () => {
  const rect = clampMaskToNeighbours(padded, [own], [above, own, below]);
  // The remover deletes glyphs whose centre, 0.35 em above the baseline, lies in the mask.
  const aboveGlyphCentre = above.baselineYPt! - 0.35 * above.hPt;
  expect(rect.yPt).toBeGreaterThan(aboveGlyphCentre);
  const ownGlyphCentre = own.baselineYPt! - 0.35 * own.hPt;
  expect(rect.yPt).toBeLessThan(ownGlyphCentre);
});

it('never shrinks the mask inside the line it replaces', () => {
  const overlapping = line('overlapping', 318);
  const rect = clampMaskToNeighbours(padded, [own], [overlapping, own]);
  expect(rect.yPt).toBeCloseTo(own.yPt);
  expect(rect.yPt + rect.hPt).toBeGreaterThanOrEqual(own.yPt + own.hPt);
});

it('ignores lines beside the mask and lines on the same row', () => {
  const beside = line('beside', 312, 560, 30);
  const sameRow = line('sameRow', 323.6, 10, 40);
  const rect = clampMaskToNeighbours(padded, [own], [beside, sameRow, own]);
  expect(rect.yPt).toBeCloseTo(padded.yPt);
  expect(rect.hPt).toBeCloseTo(padded.hPt);
});

it('keeps every line of a paragraph edit inside the mask', () => {
  const next = line('next', 336.5);
  const rect = clampMaskToNeighbours(
    { ...padded, hPt: next.yPt + next.hPt + 3 - padded.yPt },
    [own, next],
    [above, own, next],
  );
  expect(rect.yPt).toBeCloseTo(above.yPt + above.hPt);
  expect(rect.yPt + rect.hPt).toBeCloseTo(next.yPt + next.hPt + 3);
});

it('clamps a mask over the PDF text but keeps the padding over a scanned line, with its place', () => {
  const above = (source: OcrLine['source']): OcrLine => ({ id: 'a', text: 'a', xPt: 10, yPt: 80, wPt: 200, hPt: 12, source });
  const own = (source: OcrLine['source']): OcrLine => ({ id: 'o', text: 'o', xPt: 10, yPt: 94, wPt: 200, hPt: 12, source });
  const padded = { xPt: 8, yPt: 88, wPt: 204, hPt: 20 };

  const digital = replacementMask(padded, [own('embedded')], [above('embedded'), own('embedded')]);
  expect(digital.yPt).toBeCloseTo(92);
  expect(digital.lineBand).toBeUndefined();

  const scanned = replacementMask(padded, [own('ocr')], [above('ocr'), own('ocr')]);
  expect(scanned.lineBand).toEqual({ topPt: 94, bottomPt: 106, lineHeightPt: 12 });
  expect(scanned.yPt).toBeCloseTo(88); // its own padding already reached 0.4 line above
  expect(scanned.yPt + scanned.hPt).toBeCloseTo(110.2); // 0.35 line below the line
});

it('makes room for the climb of a sloping line and takes a paragraph’s lines to one column', () => {
  const long: OcrLine = { id: 'a', text: 'a', xPt: 50, yPt: 100, wPt: 500, hPt: 12, source: 'ocr', slope: -0.02 };
  // The next line, half as long: its middle is 125 pt further left, where the page is 2.5 pt lower.
  const short: OcrLine = { ...long, id: 'b', yPt: 122.5, wPt: 250 };
  const rect = replacementMask({ xPt: 50, yPt: 100, wPt: 500, hPt: 34.5 }, [long, short], []);
  expect(rect.lineBand).toMatchObject({ topPt: 100, tilt: { slope: -0.02, xPt: 300 } });
  expect(rect.lineBand!.bottomPt).toBeCloseTo(132);
  expect(rect.yPt).toBeCloseTo(100 - 4.8 - 5);
  expect(rect.yPt + rect.hPt).toBeGreaterThan(132 + 5);
});
