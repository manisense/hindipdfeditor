/**
 * Ruled tables from a page's ruling segments: crossing horizontal and vertical lines form a
 * grid; a missing inner border merges the cells on both sides of it. Tables aligned by space
 * alone are found by `detectAlignedTables`.
 */

import type { Ruling } from './pdfRulings';

/** One cell of a detected table; its box in pt (editor space, top-left origin). */
export type TableCell = { row: number; col: number; rowSpan: number; colSpan: number; xPt: number; yPt: number; wPt: number; hPt: number };

/**
 * A table: its column and row edges in pt (editor space), its cells in reading order, and
 * whether its borders are drawn (ruled) or it is aligned by space alone (see `alignedTables.ts`).
 */
export type DetectedTable = { xPt: number; yPt: number; wPt: number; hPt: number; columns: number[]; rows: number[]; cells: TableCell[]; ruled: boolean };

/** Positions closer than this (pt) are one line. */
const SNAP_PT = 2;
/**
 * Grid lines closer than this (pt) are one edge: a frame drawn just outside a table, or a border
 * scanned double, must not add a sliver of a column.
 */
const EDGE_SNAP_PT = 4;
/** A border counts as drawn when segments cover this share of it. */
const BORDER_COVERAGE = 0.7;

/** Joins segments on one line whose spans touch or overlap. */
function mergeCollinear(rulings: readonly Ruling[]): Ruling[] {
  const sorted = [...rulings].sort((a, b) => a.at - b.at || a.from - b.from);
  const out: Ruling[] = [];
  for (const r of sorted) {
    const same = out.find((o) => o.horizontal === r.horizontal && Math.abs(o.at - r.at) <= SNAP_PT && r.from <= o.to + SNAP_PT && r.to >= o.from - SNAP_PT);
    if (same) {
      same.from = Math.min(same.from, r.from);
      same.to = Math.max(same.to, r.to);
    } else out.push({ ...r });
  }
  return out;
}

function crosses(h: Ruling, v: Ruling): boolean {
  return v.at >= h.from - SNAP_PT && v.at <= h.to + SNAP_PT && h.at >= v.from - SNAP_PT && h.at <= v.to + SNAP_PT;
}

function cluster(values: number[]): number[] {
  const out: number[] = [];
  for (const value of [...values].sort((a, b) => a - b)) {
    if (out.length === 0 || value - out[out.length - 1] > EDGE_SNAP_PT) out.push(value);
  }
  return out;
}

function covered(lines: readonly Ruling[], at: number, from: number, to: number): boolean {
  const spans = lines
    .filter((l) => l.at >= at - SNAP_PT && l.at <= at + EDGE_SNAP_PT && l.to > from && l.from < to)
    .map((l) => [Math.max(from, l.from), Math.min(to, l.to)] as const)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let end = from;
  for (const [a, b] of spans) {
    if (b <= end) continue;
    total += b - Math.max(a, end);
    end = b;
  }
  return total >= BORDER_COVERAGE * (to - from);
}

/**
 * Ruled tables on a page.
 *
 * @param rulings Ruling segments in editor space (pt, top-left origin).
 * @returns Tables of at least two cells, top to bottom.
 */
export function detectTables(rulings: readonly Ruling[]): DetectedTable[] {
  return grids(rulings).filter((grid) => grid.cells.length >= 2);
}

/**
 * Boxes on a page: rectangles drawn on all four sides with no lines across them (a frame around a
 * note, or around the whole page), as one-cell tables.
 *
 * @param rulings Ruling segments in editor space (pt, top-left origin).
 */
export function detectBoxes(rulings: readonly Ruling[]): DetectedTable[] {
  const lines = mergeCollinear(rulings);
  return grids(rulings).filter((grid) => {
    if (grid.columns.length !== 2 || grid.rows.length !== 2) return false;
    const [left, right] = grid.columns;
    const [top, bottom] = grid.rows;
    const horizontals = lines.filter((l) => l.horizontal);
    const verticals = lines.filter((l) => !l.horizontal);
    return (
      covered(horizontals, top, left, right) &&
      covered(horizontals, bottom, left, right) &&
      covered(verticals, left, top, bottom) &&
      covered(verticals, right, top, bottom)
    );
  });
}

/** Grids of crossing lines on a page, of one cell or more, top to bottom. */
function grids(rulings: readonly Ruling[]): DetectedTable[] {
  const lines = mergeCollinear(rulings);
  const seen = new Set<Ruling>();
  const tables: DetectedTable[] = [];
  for (const start of lines) {
    if (seen.has(start)) continue;
    // Lines connected by crossings form one table.
    const group: Ruling[] = [];
    const queue = [start];
    seen.add(start);
    while (queue.length > 0) {
      const line = queue.pop() as Ruling;
      group.push(line);
      for (const other of lines) {
        if (seen.has(other) || other.horizontal === line.horizontal) continue;
        if (line.horizontal ? crosses(line, other) : crosses(other, line)) {
          seen.add(other);
          queue.push(other);
        }
      }
    }
    const horizontals = group.filter((l) => l.horizontal);
    const verticals = group.filter((l) => !l.horizontal);
    const columns = cluster(verticals.map((l) => l.at));
    const rows = cluster(horizontals.map((l) => l.at));
    if (columns.length < 2 || rows.length < 2) continue;

    const nRows = rows.length - 1;
    const nCols = columns.length - 1;
    const parent = Array.from({ length: nRows * nCols }, (_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const union = (a: number, b: number) => {
      parent[find(a)] = find(b);
    };
    for (let r = 0; r < nRows; r++) {
      for (let c = 0; c < nCols; c++) {
        if (c + 1 < nCols && !covered(verticals, columns[c + 1], rows[r], rows[r + 1])) union(r * nCols + c, r * nCols + c + 1);
        if (r + 1 < nRows && !covered(horizontals, rows[r + 1], columns[c], columns[c + 1])) union(r * nCols + c, (r + 1) * nCols + c);
      }
    }
    const groups = new Map<number, number[]>();
    for (let i = 0; i < nRows * nCols; i++) groups.set(find(i), [...(groups.get(find(i)) ?? []), i]);
    const spans = [...groups.values()].flatMap((members) => rectanglesOf(members, nCols));
    tables.push(gridTable(columns, rows, spans));
  }
  return tables.sort((a, b) => a.yPt - b.yPt);
}

/**
 * Some rows of a table, as a table of their own; undefined when they hold no cell.
 *
 * @param from First row.
 * @param to Row after the last one.
 */
export function tableRows(table: DetectedTable, from: number, to: number): DetectedTable | undefined {
  const spans = table.cells
    .filter((cell) => cell.row >= from && cell.row + cell.rowSpan <= to)
    .map((cell) => ({ r0: cell.row - from, r1: cell.row + cell.rowSpan - 1 - from, c0: cell.col, c1: cell.col + cell.colSpan - 1 }));
  return spans.length > 0 ? { ...gridTable(table.columns, table.rows.slice(from, to + 1), spans), ruled: table.ruled } : undefined;
}

/** Rows `r0`–`r1` and columns `c0`–`c1` of a grid, both ends included. */
type Span = { r0: number; r1: number; c0: number; c1: number };

/**
 * Splits joined grid squares into rectangles, since Word cells are rectangles: the squares side by
 * side in a row are one, and rows that repeat the same stretch join downwards. An L-shaped blank
 * area beside a small box becomes a few wide cells, not a cell per square.
 *
 * @param members Grid squares, numbered row by row.
 * @param nCols Columns in the grid.
 */
function rectanglesOf(members: readonly number[], nCols: number): Span[] {
  const spans: Span[] = [];
  let previous: number | undefined;
  for (const i of [...members].sort((a, b) => a - b)) {
    const [r, c] = [Math.floor(i / nCols), i % nCols];
    const last = spans[spans.length - 1];
    if (last && previous === i - 1 && last.r0 === r) last.c1 = c;
    else spans.push({ r0: r, r1: r, c0: c, c1: c });
    previous = i;
  }
  const out: Span[] = [];
  for (const span of spans) {
    const above = out.find((o) => o.r1 === span.r0 - 1 && o.c0 === span.c0 && o.c1 === span.c1);
    if (above) above.r1 = span.r1;
    else out.push(span);
  }
  return out;
}

/**
 * A table from its grid lines and cell spans. Grid lines no cell starts or ends at (a stroke of a
 * logo or stamp that crosses a border) are left out.
 *
 * @param columns Column edges, in pt.
 * @param rows Row edges, in pt.
 */
function gridTable(columns: readonly number[], rows: readonly number[], spans: readonly Span[]): DetectedTable {
  const used = (edges: readonly number[], ends: (span: Span) => [number, number]) => {
    const kept = new Set(spans.flatMap(ends));
    return edges.map((_, i) => i).filter((i) => kept.has(i));
  };
  const cols = used(columns, (span) => [span.c0, span.c1 + 1]);
  const lines = used(rows, (span) => [span.r0, span.r1 + 1]);
  const cells = spans.map((span): TableCell => {
    const [row, col] = [lines.indexOf(span.r0), cols.indexOf(span.c0)];
    return {
      row,
      col,
      rowSpan: lines.indexOf(span.r1 + 1) - row,
      colSpan: cols.indexOf(span.c1 + 1) - col,
      xPt: columns[span.c0],
      yPt: rows[span.r0],
      wPt: columns[span.c1 + 1] - columns[span.c0],
      hPt: rows[span.r1 + 1] - rows[span.r0],
    };
  });
  cells.sort((a, b) => a.row - b.row || a.col - b.col);
  const [xPt, yPt] = [columns[0], rows[0]];
  return {
    xPt,
    yPt,
    wPt: columns[columns.length - 1] - xPt,
    hPt: rows[rows.length - 1] - yPt,
    columns: cols.map((i) => columns[i]),
    rows: lines.map((i) => rows[i]),
    cells,
    ruled: true,
  };
}
