/**
 * The part of a removed glyph that lies outside its mask. The export deletes every glyph whose
 * centre lies in a mask, so the whole glyph goes, including a matra that hangs below the box; the
 * preview patch covers only the box, so that tail stayed on screen. The spill is the area around
 * the box, painted only where removing the glyphs changed the page.
 */

/** A rectangle in px of the rendered area. */
export type PxBox = { x: number; y: number; w: number; h: number };

/** A pixel differs when a channel moves by more than this, out of 255 (both renders are identical elsewhere). */
const CHANGE_THRESHOLD = 6;
/** Changed areas grow by this much, in px, so the glyph's faint anti-aliased edge goes too. */
const EDGE_PX = 1;

/**
 * Pixels of `removed` where it differs from `original` outside `inner`, fully transparent
 * elsewhere, or null when nothing outside `inner` changed.
 *
 * @param original The area rendered with all its glyphs, RGBA.
 * @param removed The same area rendered without the removed glyphs, RGBA.
 * @param widthPx Width of the area, in px.
 * @param heightPx Height of the area, in px.
 * @param inner The mask inside the area, in px; the mask's own patch already covers it.
 */
export function spillPixels(
  original: Uint8ClampedArray,
  removed: Uint8ClampedArray,
  widthPx: number,
  heightPx: number,
  inner: PxBox,
): Uint8ClampedArray<ArrayBuffer> | null {
  const out = new Uint8ClampedArray(widthPx * heightPx * 4);
  const x0 = Math.round(inner.x);
  const y0 = Math.round(inner.y);
  const x1 = Math.round(inner.x + inner.w);
  const y1 = Math.round(inner.y + inner.h);
  const changed = new Uint8Array(widthPx * heightPx);
  for (let p = 0; p < changed.length; p++) {
    const i = p * 4;
    changed[p] =
      Math.abs(original[i] - removed[i]) > CHANGE_THRESHOLD ||
      Math.abs(original[i + 1] - removed[i + 1]) > CHANGE_THRESHOLD ||
      Math.abs(original[i + 2] - removed[i + 2]) > CHANGE_THRESHOLD
        ? 1
        : 0;
  }
  const near = (x: number, y: number) => {
    for (let yy = Math.max(0, y - EDGE_PX); yy <= Math.min(heightPx - 1, y + EDGE_PX); yy++) {
      for (let xx = Math.max(0, x - EDGE_PX); xx <= Math.min(widthPx - 1, x + EDGE_PX); xx++) {
        if (changed[yy * widthPx + xx]) return true;
      }
    }
    return false;
  };
  let any = false;
  for (let y = 0; y < heightPx; y++) {
    for (let x = 0; x < widthPx; x++) {
      if (x >= x0 && x < x1 && y >= y0 && y < y1) continue;
      if (!near(x, y)) continue;
      const i = (y * widthPx + x) * 4;
      out[i] = removed[i];
      out[i + 1] = removed[i + 1];
      out[i + 2] = removed[i + 2];
      out[i + 3] = 255;
      any = true;
    }
  }
  return any ? out : null;
}
