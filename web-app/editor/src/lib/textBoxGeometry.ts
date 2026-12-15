/** Geometry of moving, resizing and duplicating a text box on a page. All values in PDF pt, top-left origin. */

type PageSize = { widthPt: number; heightPt: number };
type Box = { xPt: number; yPt: number; wPt: number; hPt: number };

/** Narrowest a text box can be dragged, in em of its font size. */
const MIN_WIDTH_EM = 2;
/** Gap between a box and its duplicate, in pt. */
const DUPLICATE_GAP_PT = 6;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

/**
 * Where a box lands after being dragged by (`dxPt`, `dyPt`), kept whole on the page.
 *
 * @param box Box before the drag, in pt.
 * @param dxPt Horizontal pointer travel, in pt.
 * @param dyPt Vertical pointer travel, in pt.
 */
export function movedTextBox(box: Box, dxPt: number, dyPt: number, page: PageSize): { xPt: number; yPt: number } {
  return {
    xPt: clamp(box.xPt + dxPt, 0, page.widthPt - box.wPt),
    yPt: clamp(box.yPt + dyPt, 0, page.heightPt - box.hPt),
  };
}

/**
 * A box's left edge and wrap width after one side is dragged by `dxPt`. The other side stays put.
 *
 * @param box Left edge and width before the drag, and font size, in pt.
 * @param dxPt Pointer travel, in pt.
 */
export function resizedTextBox(
  box: { xPt: number; wPt: number; fontSizePt: number },
  side: 'left' | 'right',
  dxPt: number,
  page: PageSize,
): { xPt: number; widthPt: number } {
  const minWidth = box.fontSizePt * MIN_WIDTH_EM;
  const right = box.xPt + box.wPt;
  if (side === 'right') {
    return { xPt: box.xPt, widthPt: clamp(box.wPt + dxPt, minWidth, page.widthPt - box.xPt) };
  }
  const xPt = clamp(box.xPt + dxPt, 0, right - minWidth);
  return { xPt, widthPt: right - xPt };
}

/**
 * Where a duplicate of `box` goes: just below it, or just above when the page ends first.
 *
 * @param box The original box, in pt.
 */
export function duplicatePlacement(box: Box, page: PageSize): { xPt: number; yPt: number } {
  const below = box.yPt + box.hPt + DUPLICATE_GAP_PT;
  const yPt = below + box.hPt <= page.heightPt ? below : Math.max(0, box.yPt - box.hPt - DUPLICATE_GAP_PT);
  return { xPt: box.xPt, yPt };
}
