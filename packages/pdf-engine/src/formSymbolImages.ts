/** Reads radio buttons and tick boxes from the page render (see formSymbols.ts). Browser only. */
import { symbolOfPixels } from './formSymbols';
import type { PtBox } from './pdfImageRects';
import { renderPageCanvas } from './pdfToImages';

/** Render scale for reading symbols, in px per pt: a 9 pt button is 36 px across. */
const SYMBOL_PX_PER_PT = 4;

/**
 * Each box's symbol (○ ◉ ☐ ☑), or null when it shows none, from one render of the page.
 *
 * @param pageIndex Zero-based page number.
 * @param boxes Symbol boxes in editor space, in pt.
 */
export async function readSymbolImages(pageIndex: number, boxes: readonly PtBox[]): Promise<(string | null)[]> {
  const canvas = await renderPageCanvas(pageIndex, SYMBOL_PX_PER_PT);
  const context = canvas.getContext('2d');
  if (!context) return boxes.map(() => null);
  return boxes.map((box) => {
    const x = Math.round(box.xPt * SYMBOL_PX_PER_PT);
    const y = Math.round(box.yPt * SYMBOL_PX_PER_PT);
    const width = Math.max(1, Math.min(canvas.width - x, Math.round(box.wPt * SYMBOL_PX_PER_PT)));
    const height = Math.max(1, Math.min(canvas.height - y, Math.round(box.hPt * SYMBOL_PX_PER_PT)));
    if (x < 0 || y < 0 || width < 4 || height < 4) return null;
    return symbolOfPixels(context.getImageData(x, y, width, height).data, width, height);
  });
}
