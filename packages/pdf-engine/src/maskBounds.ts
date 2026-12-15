import type { OcrLine } from './model';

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
