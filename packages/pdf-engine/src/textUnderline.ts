/**
 * Underlined text. PDFs draw an underline as a separate thin line (often one per word), not as a
 * text property, so it is found from the page's horizontal rulings under each text line.
 */

import type { OcrLine } from './model';
import type { Ruling } from './pdfRulings';

/** How far above and below the baseline an underline may sit, as a share of the line height. */
const ABOVE_BASELINE = 0.1;
const BELOW_BASELINE = 0.3;
/** Share of the line's width the rules under it must cover. */
const MIN_COVERAGE = 0.8;
/** How far past the line's ends the rules may run, as a share of the line height. */
const MAX_OVERHANG = 0.6;

/**
 * The lines with `font.underline` set where rules just under the baseline cover the line's width
 * without running past its ends (a table border under a cell's text runs past it).
 *
 * @param lines Detected lines; boxes in PDF points (top-left origin).
 * @param rulings The page's ruling segments, in the same space (pt, top-left origin).
 */
export function withUnderlines(lines: readonly OcrLine[], rulings: readonly Ruling[]): OcrLine[] {
  const horizontal = rulings.filter((ruling) => ruling.horizontal);
  return lines.map((line) => {
    const baseline = line.baselineYPt ?? line.yPt + line.hPt;
    const right = line.xPt + line.wPt;
    const under = horizontal
      .filter((r) => r.at >= baseline - ABOVE_BASELINE * line.hPt && r.at <= baseline + BELOW_BASELINE * line.hPt)
      .filter((r) => r.to > line.xPt && r.from < right)
      .sort((a, b) => a.from - b.from);
    if (under.length === 0) return line;
    const from = under[0].from;
    const to = Math.max(...under.map((r) => r.to));
    if (from < line.xPt - MAX_OVERHANG * line.hPt || to > right + MAX_OVERHANG * line.hPt) return line;
    // Covered width inside the line, with the rules' overlaps counted once.
    let covered = 0;
    let reach = line.xPt;
    for (const r of under) {
      const start = Math.max(r.from, reach);
      const end = Math.min(r.to, right);
      if (end > start) covered += end - start;
      reach = Math.max(reach, end);
    }
    if (covered < MIN_COVERAGE * line.wPt) return line;
    return { ...line, font: { serif: false, bold: false, italic: false, ...line.font, underline: true } };
  });
}
