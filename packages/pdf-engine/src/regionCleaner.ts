/**
 * Cleans the text out of one region of a page picture, for the edit preview and the export alike,
 * so the two always match.
 */
import { eraseInkKeepingLines } from './inkEraser';

/** A rectangle in page-picture px. */
export type PxRect = { x: number; y: number; w: number; h: number };

/** Where the edited lines are on a scan, in page-picture px (see {@link eraseInkKeepingLines}). */
export type PxLineBand = { topPx: number; bottomPx: number; lineHeightPx: number };

/** How far past the region the neighbouring lines are looked at, in lines. */
const CONTEXT_LINES = 1.2;

/**
 * What erasing the text ink in the region `rect` of `source` repaints, ruled lines kept, as a canvas
 * of the region's size. Pixels left as they were are transparent: opaque, the patch of one line
 * would paint back what the patch of the line above had erased. With `band`, only the edited lines' ink is erased: the picture is read a little
 * beyond the region so ink of the lines above and below is recognised and kept.
 *
 * @param source Page picture.
 * @param sourceSize Size of the page picture, in px.
 * @param rect Region to clean, in page-picture px.
 * @param band The edited lines, in page-picture px.
 */
export function cleanedRegionCanvas(
  source: CanvasImageSource,
  sourceSize: { widthPx: number; heightPx: number },
  rect: PxRect,
  band?: PxLineBand,
): HTMLCanvasElement {
  const x = Math.max(0, Math.round(rect.x));
  const y = Math.max(0, Math.round(rect.y));
  const width = Math.max(1, Math.min(sourceSize.widthPx - x, Math.round(rect.w)));
  const height = Math.max(1, Math.min(sourceSize.heightPx - y, Math.round(rect.h)));
  const margin = band ? Math.round(band.lineHeightPx * CONTEXT_LINES) : 0;
  const top = Math.max(0, y - margin);
  const bottom = Math.min(sourceSize.heightPx, y + height + margin);

  const work = document.createElement('canvas');
  work.width = width;
  work.height = bottom - top;
  const context = work.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable');
  context.drawImage(source, x, top, width, work.height, 0, 0, width, work.height);
  const pixels = context.getImageData(0, 0, width, work.height);
  const { repainted } = eraseInkKeepingLines(
    pixels.data,
    width,
    work.height,
    band && { topPx: band.topPx - top, bottomPx: band.bottomPx - top, lineHeightPx: band.lineHeightPx },
  );
  repainted.forEach((on, p) => {
    if (!on) pixels.data[p * 4 + 3] = 0;
  });
  context.putImageData(pixels, 0, 0);

  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const outContext = out.getContext('2d');
  if (!outContext) throw new Error('Canvas 2D context unavailable');
  outContext.drawImage(work, 0, y - top, width, height, 0, 0, width, height);
  return out;
}
