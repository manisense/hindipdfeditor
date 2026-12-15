import type { Matrix, UserRect } from './contentStreamText';

/** A rectangle in editor space: PDF points, top-left origin, page rotation applied. */
export type EditorRect = { xPt: number; yPt: number; wPt: number; hPt: number };

/** Inverse of an affine matrix `[a, b, c, d, e, f]` (unitless; translation in the same units). */
export function invertMatrix(m: Matrix): Matrix {
  const det = m[0] * m[3] - m[1] * m[2];
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det,
  ];
}

/**
 * Applies an affine matrix to a point.
 *
 * @param x Horizontal coordinate, in the matrix's source space (pt here).
 * @param y Vertical coordinate, in the matrix's source space (pt here).
 */
export function applyMatrix(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/**
 * The PDF user-space bounds of an editor-space rectangle.
 *
 * @param editorToUser Inverse of the page's scale-1 pdf.js viewport transform.
 * @param rect Rectangle in editor space, in pt.
 * @returns Bounds in PDF user space, in pt.
 */
export function toUserRect(editorToUser: Matrix, rect: EditorRect): UserRect {
  const corners = [
    applyMatrix(editorToUser, rect.xPt, rect.yPt),
    applyMatrix(editorToUser, rect.xPt + rect.wPt, rect.yPt),
    applyMatrix(editorToUser, rect.xPt, rect.yPt + rect.hPt),
    applyMatrix(editorToUser, rect.xPt + rect.wPt, rect.yPt + rect.hPt),
  ];
  return {
    x0: Math.min(...corners.map(([x]) => x)),
    y0: Math.min(...corners.map(([, y]) => y)),
    x1: Math.max(...corners.map(([x]) => x)),
    y1: Math.max(...corners.map(([, y]) => y)),
  };
}
