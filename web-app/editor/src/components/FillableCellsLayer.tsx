import { ptSizeToDp, ptToDp } from '@hindipdfeditor/pdf-engine/coordinateMath';
import type { PtBox } from '@hindipdfeditor/pdf-engine/pdfImageRects';
import './FillableCellsLayer.css';

type Props = {
  /** Empty table cells (see `fillableCells`), in pt. */
  cells: readonly PtBox[];
  viewWidthPx: number;
  pageWidthPt: number;
  visible?: boolean;
};

/**
 * Empty table cells shown as fields to type into, like a fillable form's boxes.
 * `pointer-events: none` on the layer; taps go to `PdfPageViewer`, which opens a text box in the cell.
 */
export function FillableCellsLayer({ cells, viewWidthPx, pageWidthPt, visible = true }: Props) {
  if (!visible || cells.length === 0) return null;
  return (
    <div className="fillable-cells-layer" aria-hidden="true">
      {cells.map((cell) => {
        const { xDp, yDp } = ptToDp(cell.xPt, cell.yPt, viewWidthPx, pageWidthPt);
        const { wDp, hDp } = ptSizeToDp(cell.wPt, cell.hPt, viewWidthPx, pageWidthPt);
        return (
          <div
            key={`${cell.xPt},${cell.yPt}`}
            className="fillable-cells-layer__cell"
            style={{ left: xDp, top: yDp, width: wDp, height: hDp }}
          />
        );
      })}
    </div>
  );
}
