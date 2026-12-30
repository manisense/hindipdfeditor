import type { LineBand, OcrLine } from './model';

/** A rectangle in editor space, in PDF points (top-left origin). */
export type MaskRect = { xPt: number; yPt: number; wPt: number; hPt: number };

/**
 * Shrinks a replacement mask so it does not reach the lines directly above and below it. Masks are
 * padded for matras and loose OCR boxes; in tightly set text that padding covered the line above,
 * so its ink was wiped from the preview and its glyphs, whose centres then fell inside the mask,
 * were deleted from the exported page. The mask never shrinks inside the lines it replaces.
 *
 * A line counts as above or below when its vertical centre lies outside the replaced lines' span
 * and it overlaps the mask horizontally; lines on the same row are left alone.
 *
 * @param rect Padded mask, in pt (editor space).
 * @param replaced Lines the mask replaces, in pt.
 * @param lines Detected lines on the page, in pt; `replaced` may be among them.
 * @returns The clamped mask, in pt.
 */
export function clampMaskToNeighbours(rect: MaskRect, replaced: readonly OcrLine[], lines: readonly OcrLine[]): MaskRect {
  if (replaced.length === 0) return rect;
  const replacedIds = new Set(replaced.map((l) => l.id));
  const ownTop = Math.min(...replaced.map((l) => l.yPt));
  const ownBottom = Math.max(...replaced.map((l) => l.yPt + l.hPt));
  let top = rect.yPt;
  let bottom = rect.yPt + rect.hPt;
  for (const line of lines) {
    if (replacedIds.has(line.id)) continue;
    if (line.xPt >= rect.xPt + rect.wPt || line.xPt + line.wPt <= rect.xPt) continue;
    const centre = line.yPt + line.hPt / 2;
    if (centre < ownTop) top = Math.max(top, Math.min(line.yPt + line.hPt, ownTop));
    else if (centre > ownBottom) bottom = Math.min(bottom, Math.max(line.yPt, ownBottom));
  }
  return { xPt: rect.xPt, yPt: top, wPt: rect.wPt, hPt: bottom - top };
}

/** How far a patch over scanned lines reaches above and below them, in lines. */
const PICTURE_PAD_ABOVE = 0.4;
const PICTURE_PAD_BELOW = 0.35;

/** Whether a line was read from a picture (a scan, or text drawn as an image) rather than from the PDF's text. */
export function isPictureLine(line: OcrLine): boolean {
  return line.source !== 'embedded' && line.source !== 'embedded-degraded';
}

/**
 * The mask that replaces `replaced`, in pt. For lines of the PDF's text it is clamped to the
 * neighbouring lines, since the export deletes every glyph centred inside it. For lines read from
 * a picture it keeps its padding, so tall matras are covered, and carries the lines' place, so
 * cleaning erases only their ink and keeps the neighbours' matras that reach into it.
 *
 * @param rect Padded mask, in pt (editor space).
 * @param replaced Lines the mask replaces, in pt.
 * @param lines Detected lines on the page, in pt.
 */
export function replacementMask(
  rect: MaskRect,
  replaced: readonly OcrLine[],
  lines: readonly OcrLine[],
): MaskRect & { lineBand?: LineBand } {
  if (replaced.length === 0 || !replaced.every(isPictureLine)) return clampMaskToNeighbours(rect, replaced, lines);
  const slope = replaced[0].slope ?? 0;
  const middlePt = (l: OcrLine) => l.xPt + l.wPt / 2;
  const xPt = middlePt(replaced[0]);
  // On a sloping page each box is where its line is at its own middle: all are taken to one column.
  const levelTop = (l: OcrLine) => l.yPt - slope * (middlePt(l) - xPt);
  const topPt = Math.min(...replaced.map(levelTop));
  const bottomPt = Math.max(...replaced.map((l) => levelTop(l) + l.hPt));
  const lineHeightPt = Math.max(...replaced.map((l) => l.hPt));
  // Only the lines' own ink is erased, so the patch can safely reach past matras and the faint
  // edges a scan leaves around letters.
  const climb = Math.abs(slope) * Math.max(xPt - rect.xPt, rect.xPt + rect.wPt - xPt);
  const top = Math.max(0, Math.min(rect.yPt, topPt - lineHeightPt * PICTURE_PAD_ABOVE) - climb);
  const bottom = Math.max(rect.yPt + rect.hPt, bottomPt + lineHeightPt * PICTURE_PAD_BELOW) + climb;
  return { ...rect, yPt: top, hPt: bottom - top, lineBand: { topPt, bottomPt, lineHeightPt, ...(slope ? { tilt: { slope, xPt } } : {}) } };
}
