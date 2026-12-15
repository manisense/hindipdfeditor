type Rect = { left: number; top: number; bottom: number };
type Size = { width: number; height: number };

/**
 * Where a panel floats next to an anchor, in window CSS px: above it, left-aligned with it; below
 * it when there is no room between `topLimitPx` (the bottom of a sticky header) and the anchor;
 * always kept `gapPx` inside the window's left and right edges.
 *
 * @param anchor Anchor's box, in window CSS px.
 * @param panel Panel size, in CSS px.
 * @param viewport Window size, in CSS px.
 * @param topLimitPx Lowest window y covered by fixed content above the page, in CSS px.
 * @param gapPx Gap between panel and anchor and from the window edges, in CSS px.
 */
export function floatingPanelPosition(
  anchor: Rect,
  panel: Size,
  viewport: Size,
  topLimitPx: number,
  gapPx: number,
): { left: number; top: number } {
  const above = anchor.top - gapPx - panel.height;
  const top = above >= topLimitPx + gapPx ? above : anchor.bottom + gapPx;
  const maxLeft = viewport.width - gapPx - panel.width;
  const left = Math.max(gapPx, Math.min(anchor.left, maxLeft));
  return { left, top };
}
