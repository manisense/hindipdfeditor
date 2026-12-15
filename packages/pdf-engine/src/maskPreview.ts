import { cleanedRegionCanvas, type PxLineBand } from './regionCleaner';

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Failed to load page image for the edit preview'));
    image.src = dataUrl;
  });
}

/**
 * Cleans the text out of one region of the page background so the editor previews what export
 * produces (borders kept, text removed) instead of a flat patch.
 *
 * @param backgroundUri Page background data URL.
 * @param xPx Left edge, in background-image px.
 * @param yPx Top edge, in background-image px.
 * @param wPx Width, in background-image px.
 * @param hPx Height, in background-image px.
 * @param band On scans, where the edited lines are, in background-image px: only their ink is erased.
 * @returns A PNG data URL of the cleaned region.
 */
export async function cleanedRegionPreview(
  backgroundUri: string,
  xPx: number,
  yPx: number,
  wPx: number,
  hPx: number,
  band?: PxLineBand,
): Promise<string> {
  const image = await loadImage(backgroundUri);
  return cleanedRegionCanvas(
    image,
    { widthPx: image.naturalWidth, heightPx: image.naturalHeight },
    { x: xPx, y: yPx, w: wPx, h: hPx },
    band,
  ).toDataURL('image/png');
}
