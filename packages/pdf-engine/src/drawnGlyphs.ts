/**
 * Letters a PDF draws as shapes inside a line of text: a rupee sign, or "Rs.", in a font turned to
 * outlines when the document was printed. The text layer has a gap there, so the sign would be
 * lost; PDF to Word reads the gap from the page render and puts the sign back in its line.
 */
import type { PtBox } from './pdfImageRects';

/** A gap is at most this many line heights wide (a word or a sign, not a column gutter). */
const MAX_GAP_HEIGHTS = 4;
/** Shapes and text this close (pt) still touch. */
const TOUCH_PT = 0.5;

/** A text run as the gap finder needs it: its box (pt) and its text. */
type TextBox = PtBox & { text: string };

/** A gap in a line of text where shapes are drawn, with the runs on each side. */
export type GlyphGap<T extends TextBox> = { box: PtBox; before: T; after: T };

/** Room left of the first shape and before the next run, in pt, so neither run's letters show. */
const EDGE_PT = 1;

/**
 * Gaps between two runs of one line that hold drawn shapes: each runs from its first shape to just
 * before the run on the right (a dot too small to be a shape is kept), as tall as the left run.
 *
 * @param shapes Boxes of shapes that read as no form symbol, in pt.
 * @param runs The page's text runs, in pt.
 */
export function glyphGaps<T extends TextBox>(shapes: readonly PtBox[], runs: readonly T[]): GlyphGap<T>[] {
  const gaps: GlyphGap<T>[] = [];
  for (const shape of shapes) {
    const middle = shape.yPt + shape.hPt / 2;
    const onLine = runs.filter((run) => run.text.trim() && middle >= run.yPt && middle <= run.yPt + run.hPt);
    const before = onLine
      .filter((run) => run.xPt + run.wPt <= shape.xPt + TOUCH_PT)
      .sort((a, b) => b.xPt + b.wPt - (a.xPt + a.wPt))[0];
    const after = onLine.filter((run) => run.xPt >= shape.xPt + shape.wPt - TOUCH_PT).sort((a, b) => a.xPt - b.xPt)[0];
    if (!before || !after) continue;
    if (after.xPt - (before.xPt + before.wPt) > MAX_GAP_HEIGHTS * before.hPt) continue;
    const from = Math.max(before.xPt + before.wPt, shape.xPt - EDGE_PT);
    const to = after.xPt - EDGE_PT;
    const same = gaps.find((gap) => gap.before === before && gap.after === after);
    if (same) {
      const left = Math.min(same.box.xPt, from);
      same.box = { ...same.box, xPt: left, wPt: to - left };
    } else if (to > from) {
      gaps.push({ box: { xPt: from, yPt: before.yPt, wPt: to - from, hPt: before.hPt }, before, after });
    }
  }
  return gaps;
}

/** What OCR reads for a drawn box or ring: letters and brackets that look like one. */
const BOX_LIKE = /^[\s0OoQDU[\]()|□○◯]+$/u;

/** What OCR reads for a drawn currency sign, as a word of its reading. */
const CURRENCY = /(?:^|\s)(Rs\.?|INR|₹|रु\.?|रू\.?)(?=\s|$)/iu;

/**
 * The text of a gap's drawn shapes: the currency sign in OCR's reading ("Rs."; a letter of the
 * runs beside may be read with it); otherwise a rupee sign when an amount follows (OCR has no ₹
 * and reads it as junk), unless OCR read a box or ring; else nothing.
 *
 * @param reading What OCR read in the gap, or null.
 * @param textAfter Text of the run right of the gap.
 */
export function glyphText(reading: string | null, textAfter: string): string | null {
  const read = reading?.trim() ?? '';
  const sign = CURRENCY.exec(read)?.[1];
  if (sign) return sign;
  // A box or ring OCR reads as a letter (an unclassified tick box before "1 year") is no sign.
  if (BOX_LIKE.test(read)) return null;
  return /^\d/u.test(textAfter.trim()) ? '₹' : null;
}
