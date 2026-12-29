import type { ColorBox } from './pdfRulings';
import type { DetectedTable } from './tableDetect';
import { layoutItems as itemsOf, xyCutTree, type LayoutBox, type LayoutNode } from './xyCut';
import type { OcrLine } from './model';

/** A piece of a paragraph in one look, for paragraphs that mix looks. */
export type WordRun = { text: string; bold: boolean; italic: boolean; color?: string; superscript?: boolean };

/** A paragraph for the Word document, with its look taken from the PDF lines it came from. */
export type WordParagraph = {
  /** Text; a tab (`\t`) separates pieces of a row that sit apart, at `tabStopsPt`. */
  text: string;
  /** Font size, in PDF points. */
  fontSizePt: number;
  bold: boolean;
  italic: boolean;
  /** `both` is justified: every line but the last runs from edge to edge. */
  align: 'left' | 'center' | 'right' | 'both';
  /** Space above the paragraph, in PDF points. */
  spaceBeforePt: number;
  /** Space below the paragraph, in PDF points (before a table, which has no space above). */
  spaceAfterPt?: number;
  /** Indent from the left margin of every line but the first, in PDF points. */
  indentPt: number;
  /**
   * Where the first line starts relative to the others, in PDF points: negative for a hanging
   * indent (a list item's number), positive for a first-line indent; absent when they match.
   */
  firstLineIndentPt?: number;
  /** Left tab stops for the tabs in `text`, from the left margin, in PDF points. */
  tabStopsPt?: number[];
  /** Text colour as six lowercase hex digits, when not black. */
  color?: string;
  /** The text is underlined. */
  underline?: boolean;
  /** The original font's family as Word names it, when it is a common font. */
  family?: string;
  /** Whether the original font is a serif one (picks the Word font when the family is unknown). */
  serif?: boolean;
  /**
   * The text in pieces of one look, when it mixes looks (a bold label, then plain text; a
   * superscript); their texts joined are `text`. Weight, slant and colour then come from the runs.
   */
  runs?: WordRun[];
};

/** Font size as a share of an OCR line's box height (boxes include ascenders and descenders). */
const SIZE_PER_OCR_HEIGHT = 0.8;

/**
 * A line's font size, in pt, to the half point: a text-layer line's height is its font size (unless
 * its box takes in superscripts, when it carries the size); an OCR line's box also holds ascenders
 * and descenders.
 *
 * @param line Detected line, box in PDF points.
 */
export function fontSizePtOf(line: Pick<OcrLine, 'hPt' | 'source' | 'fontSizePt'>): number {
  const size = line.fontSizePt ?? (line.source === 'ocr' ? line.hPt * SIZE_PER_OCR_HEIGHT : line.hPt);
  return Math.max(6, Math.round(size * 2) / 2);
}
/** Line steps up to this many line heights stay in one paragraph. */
const SAME_PARAGRAPH_STEP = 1.7;
/**
 * More line heights an OCR line may step from the one above and stay in its paragraph: OCR boxes
 * are tight and their baselines jitter (a short last line read 3 pt low on a scanned notice).
 */
const OCR_STEP_SLACK = 0.3;
/** The same for a line that carries on a sentence, on pages set with wide line spacing. */
const OCR_WIDE_STEP_SLACK = 0.8;
/** Text-layer pieces of a row this many line heights apart are separated by a tab. */
const TAB_GAP = 2;
/** The same for a scan, whose boxes are tight and whose pieces may be one phrase cut in two. */
const OCR_TAB_GAP = 2.5;
/**
 * Pieces closer than `TAB_GAP` but at least this many line heights apart get a tab when another
 * row nearby has a piece starting at the same place (aligned colons); wide justified word gaps
 * do not line up from row to row.
 */
const ALIGNED_TAB_GAP = 0.5;
/** Pieces starting within this distance (pt) of each other are aligned. */
const ALIGNED_PT = 1.5;
/** How many rows above and below are looked at for an aligned piece. */
const ALIGNED_ROWS = 3;
/** A line ending a clause, followed by one starting a new one: a deliberate break (addresses). */
const ENDS_CLAUSE = /[.,;:]$/u;
const STARTS_CAPITAL = /^[A-Z0-9]/u;
/** A list item's bullet or number: • , 1. , a) , iv) , (ii) . */
const LIST_MARKER = /^(?:[•●▪◦–-]|\(?(?:\d{1,2}|[a-z]|[ivxl]{1,6})[.)])\s/iu;
/** Most line heights a scanned list item's wrapped lines may stand in from its number. */
const OCR_HANGING = 4;
/** Right edges of a paragraph's full lines this close together (pt) mean it is justified. */
const JUSTIFIED_EDGE_PT = 1.5;

const baseline = (line: OcrLine) => line.baselineYPt ?? line.yPt + line.hPt;

/**
 * The sizes a scanned line may be, in pt: between its row-height size and its text band's height,
 * which OCR measures apart (a short line's few letters give it little to go by).
 */
function sizeRange(line: OcrLine): [number, number] {
  const size = fontSizePtOf(line);
  if (line.source !== 'ocr' || line.fontSizePt === undefined) return [size, size];
  return [Math.min(size, line.hPt), Math.max(size, line.hPt)];
}

/** Lines are one size: within a point, or, scanned, when the sizes each may be overlap. */
function sameSize(a: OcrLine, b: OcrLine): boolean {
  if (Math.abs(fontSizePtOf(a) - fontSizePtOf(b)) <= 1) return true;
  const [[a1, a2], [b1, b2]] = [sizeRange(a), sizeRange(b)];
  return a1 <= b2 && b1 <= a2;
}

/** A visual row: its line, where tabs in its text start (pt, the lines' own coordinates), its runs. */
type Row = { line: OcrLine; tabsAt: number[]; runs: WordRun[] };

/** Runs that look alike: same weight, slant, colour and position. */
const runKey = (run: WordRun) => `${run.bold}|${run.italic}|${run.color ?? ''}|${Boolean(run.superscript)}`;

/** A detected line's runs: its pieces by look when they still spell its text, else one run. */
function runsOfLine(line: OcrLine): WordRun[] {
  const text = line.text.trim();
  const look = (font: OcrLine['font']) => ({
    bold: Boolean(font?.bold),
    italic: Boolean(font?.italic),
    ...(font?.color ? { color: font.color } : {}),
  });
  if (line.spans && line.spans.map((span) => span.text).join('') === text) {
    return line.spans.map((span) => ({ text: span.text, ...look(span.font), ...(span.superscript ? { superscript: true } : {}) }));
  }
  return [{ text, ...look(line.font) }];
}

/** Appends runs to runs, merging a run into the one before it when they look alike. */
function appendRuns(runs: WordRun[], more: readonly WordRun[]): void {
  for (const run of more) {
    const last = runs[runs.length - 1];
    if (last && runKey(last) === runKey(run)) last.text += run.text;
    else runs.push({ ...run });
  }
}

/** Width of a line's first word, in pt, estimated from its average character width. */
function firstWordWidthPt(line: OcrLine): number {
  const text = line.text.trim();
  const word = text.split(/\s+/u)[0] ?? '';
  return (line.wPt / Math.max(1, [...text].length)) * [...word].length;
}

/**
 * Groups a page's detected lines into paragraphs. A line joins the paragraph above when it
 * follows closely in the same look and the line above wrapped (the line's first word would not
 * have fitted at its end); short lines (addresses, form labels) stay lines of their own. A line
 * is centred when its middle is the content's middle away from both edges, a wrapped line that
 * runs into a centred one is centred with it, a line at the right edge far from the left is
 * right-aligned, and a paragraph whose full lines end at one edge is justified. Pieces of a row
 * that sit apart in a text layer ("Name      :") keep their places with tab stops.
 *
 * @param lines Detected lines; boxes in PDF points (top-left origin).
 * @param pageWidthPt Width of the area the lines sit in (page, column or cell), in PDF points.
 * @param marginPt Left edge that counts as no indent, in PDF points; by default the leftmost line.
 * @param rightPt Right edge of the content, in PDF points; by default the rightmost line, or the
 *   left margin mirrored when that is further right.
 * @param options.keepLines Every line is a paragraph of its own (a short block beside another).
 */
export function paragraphsFromLines(
  lines: readonly OcrLine[],
  pageWidthPt: number,
  marginPt?: number,
  rightPt?: number,
  options: { keepLines?: boolean } = {},
): WordParagraph[] {
  const rows = joinRows(lines.filter((line) => line.text.trim())).sort(
    (a, b) => baseline(a.line) - baseline(b.line) || a.line.xPt - b.line.xPt,
  );
  if (rows.length === 0) return [];
  const margin = marginPt ?? Math.min(...rows.map((row) => row.line.xPt), pageWidthPt * 0.1);
  const right = rightPt ?? Math.max(pageWidthPt - margin, ...rows.map((row) => row.line.xPt + row.line.wPt));
  const width = Math.max(1, right - margin);
  const middle = (margin + right) / 2;
  const centreTolerance = Math.max(3, width * 0.015);
  const look = (line: OcrLine) => ({
    fontSizePt: fontSizePtOf(line),
    bold: Boolean(line.font?.bold),
    color: line.font?.color,
    underline: Boolean(line.font?.underline),
  });
  const sameLook = (a: OcrLine, b: OcrLine) => {
    const [la, lb] = [look(a), look(b)];
    return sameSize(a, b) && la.bold === lb.bold && la.color === lb.color && la.underline === lb.underline;
  };
  const follows = (above: OcrLine, below: OcrLine) =>
    baseline(below) - baseline(above) <=
    (below.source === 'ocr' ? (SAME_PARAGRAPH_STEP + (/^\p{Ll}/u.test(below.text) ? OCR_WIDE_STEP_SLACK : OCR_STEP_SLACK)) * fontSizePtOf(below) : SAME_PARAGRAPH_STEP * below.hPt);
  const offCentre = (line: OcrLine) => Math.abs(line.xPt + line.wPt / 2 - middle);
  // Text wraps at its own right edge, which can sit inside the content's (a table runs wider):
  // the furthest line starting at the text's left edge, when that is most of the width from there.
  // That edge is the margin, or the leftmost line when all the text stands well in from it (a
  // narrow block in the middle of a page, like a portrait notice scanned onto a landscape page) and
  // two lines that fill most of the width from there start together (not a lone centred line, nor
  // two short centred lines that happen to line up).
  const full = rows.map(({ line }) => line).filter((line) => line.wPt >= (right - line.xPt) / 2);
  const startTogether = full.some((a) => full.some((b) => a !== b && Math.abs(a.xPt - b.xPt) < a.hPt / 3));
  const leftmost = Math.min(...rows.map(({ line }) => line.xPt));
  const textLeft = startTogether && leftmost - margin >= 0.1 * (right - margin) ? leftmost : margin;
  const textRight = Math.max(...rows.filter(({ line }) => Math.abs(line.xPt - textLeft) < line.hPt).map(({ line }) => line.xPt + line.wPt));
  const wrapRight = textRight >= textLeft + (right - textLeft) / 2 ? textRight : right;
  const leftGap = (line: OcrLine) => line.xPt - margin;
  const rightGap = (line: OcrLine) => right - (line.xPt + line.wPt);

  // A line sharing its left edge with a line next to it, but not its right edge, is part of a
  // left-aligned paragraph or list, however near the middle it happens to sit; so is a line that
  // starts at the tab stop of the row above (the wrapped text of a list item).
  const leftAligned = (i: number) => {
    const line = rows[i].line;
    const neighbours = [rows[i - 1], rows[i + 1]].filter((row): row is Row => row !== undefined);
    const sharesLeft = neighbours.some(
      ({ line: other }) =>
        Math.abs(other.xPt - line.xPt) < line.hPt / 3 &&
        Math.abs(other.xPt + other.wPt - (line.xPt + line.wPt)) >= line.hPt / 3 &&
        (follows(other, line) || follows(line, other)),
    );
    const continuesItem = rows[i - 1]?.tabsAt.some((x) => Math.abs(x - line.xPt) < line.hPt / 3) ?? false;
    // Lines of a scan that start where several others do are set from there, not centred.
    const sharedEdge =
      line.source === 'ocr' &&
      rows.filter(({ line: other }, k) => k !== i && Math.abs(other.xPt - line.xPt) <= ALIGNED_PT && Math.abs(other.wPt - line.wPt) >= line.hPt).length >= 2;
    return sharesLeft || continuesItem || sharedEdge;
  };
  const aligns = rows.map(({ line }, i): WordParagraph['align'] => {
    // Stands in from the text's own left edge too: in a narrow block centred on the page, a full
    // line is in the middle without being centred.
    if (offCentre(line) <= centreTolerance && leftGap(line) >= 6 && line.xPt - textLeft >= 6 && rightGap(line) >= 6 && !leftAligned(i)) return 'center';
    if (rightGap(line) <= 6 && leftGap(line) > width * 0.4) return 'right';
    return 'left';
  });
  // A wide line that wraps into a centred line of the same look is the start of that heading.
  for (let i = rows.length - 2; i >= 0; i--) {
    const [line, next] = [rows[i].line, rows[i + 1].line];
    if (aligns[i] !== 'center' && aligns[i + 1] === 'center' && sameLook(line, next) && follows(line, next) && offCentre(line) <= 2 * centreTolerance) {
      aligns[i] = 'center';
    }
  }

  const out: WordParagraph[] = [];
  /** The lines of each paragraph so far. */
  const linesOf = new Map<WordParagraph, OcrLine[]>();
  /** Tab positions of each paragraph's first row (pt): its wrapped lines may start at the first. */
  const firstTabsOf = new Map<WordParagraph, number[]>();
  /** Where a line continuing a paragraph may start: under the line above, or at a list item's tab. */
  const continuesAt = (paragraph: WordParagraph, above: OcrLine, line: OcrLine) => {
    const lines = linesOf.get(paragraph) ?? [];
    if (lines.length > 1) return Math.abs(line.xPt - above.xPt) < line.hPt;
    if (line.source === 'ocr' && LIST_MARKER.test(above.text.trim())) {
      const inset = line.xPt - above.xPt;
      if (inset > 0 && inset <= OCR_HANGING * line.hPt) return true;
    }
    const hanging = firstTabsOf.get(paragraph)?.[0];
    return Math.abs(line.xPt - above.xPt) < line.hPt || (hanging !== undefined && Math.abs(line.xPt - hanging) < line.hPt / 2);
  };
  /** Whether a scanned line starts anew under a row of separate pieces (a label, its value). */
  const endsSpacedRow = (paragraph: WordParagraph, line: OcrLine) => {
    const tab = firstTabsOf.get(paragraph)?.[0];
    return line.source === 'ocr' && tab !== undefined && Math.abs(line.xPt - tab) >= line.hPt / 2;
  };
  rows.forEach(({ line, tabsAt, runs }, i) => {
    const align = aligns[i];
    const previous = out[out.length - 1];
    const previousLines = previous ? linesOf.get(previous) : undefined;
    const above = previousLines?.[previousLines.length - 1];
    const wrapped =
      above !== undefined &&
      (align === 'center'
        ? above.wPt + firstWordWidthPt(line) + above.hPt > width
        : wrapRight - (above.xPt + above.wPt) <= firstWordWidthPt(line) + 1.5 * above.hPt) &&
      !(ENDS_CLAUSE.test(above.text.trim()) && STARTS_CAPITAL.test(line.text.trim())) &&
      !(line.source === 'ocr' && LIST_MARKER.test(line.text.trim()));
    // Lines continue a paragraph in the look it ended in (a bold label's text runs on plainly).
    const previousRuns = previous?.runs ?? (previous ? [{ text: previous.text, bold: previous.bold, italic: previous.italic, ...(previous.color ? { color: previous.color } : {}) }] : []);
    const lastRun = previousRuns[previousRuns.length - 1];
    const sameEdgeLook =
      above !== undefined &&
      lastRun !== undefined &&
      sameSize(above, line) &&
      look(above).underline === look(line).underline &&
      runKey({ ...lastRun, superscript: false }) === runKey({ ...runs[0], superscript: false });
    const joins =
      !options.keepLines &&
      previous !== undefined &&
      above !== undefined &&
      tabsAt.length === 0 &&
      !endsSpacedRow(previous, line) &&
      align !== 'right' &&
      (align === 'center' ? previous.align === 'center' : previous.align === 'left' && continuesAt(previous, above, line)) &&
      follows(above, line) &&
      sameEdgeLook &&
      wrapped;
    if (joins) {
      previous.text = `${previous.text} ${line.text.trim()}`;
      const joined = previousRuns.map((run) => ({ ...run }));
      // The space between the lines is plain text, never raised with a closing superscript.
      const end = joined[joined.length - 1];
      const space = end.superscript ? runs[0] : end;
      appendRuns(joined, [{ text: ' ', bold: space.bold, italic: space.italic, ...(space.color ? { color: space.color } : {}) }]);
      appendRuns(joined, runs);
      previous.runs = joined;
      previousLines?.push(line);
      return;
    }
    const gap = above ? line.yPt - (above.yPt + above.hPt) : 0;
    const { fontSizePt, bold, color, underline } = look(line);
    const family = line.font?.family;
    const paragraph: WordParagraph = {
      text: line.text.trim(),
      fontSizePt,
      bold,
      italic: Boolean(line.font?.italic),
      align,
      spaceBeforePt: Math.max(0, Math.round(gap)),
      indentPt: align === 'left' ? Math.max(0, Math.round(line.xPt - margin)) : 0,
      ...(tabsAt.length > 0 ? { tabStopsPt: tabsAt.map((x) => Math.max(0, Math.round(x - margin))) } : {}),
      ...(color ? { color } : {}),
      ...(underline ? { underline } : {}),
      ...(family ? { family } : {}),
      serif: Boolean(line.font?.serif),
      runs: runs.map((run) => ({ ...run })),
    };
    out.push(paragraph);
    linesOf.set(paragraph, [line]);
    firstTabsOf.set(paragraph, tabsAt);
  });
  // A paragraph whose wrapped lines start elsewhere than its first line (a list item's text, or
  // a first-line indent) is indented by its wrapped lines, with the first line set off from them.
  for (const paragraph of out) {
    const [first, ...rest] = linesOf.get(paragraph) ?? [];
    if (!first || rest.length === 0 || paragraph.align !== 'left') continue;
    const restX = Math.min(...rest.map((line) => line.xPt));
    if (Math.abs(restX - first.xPt) < 2) continue;
    paragraph.indentPt = Math.max(0, Math.round(restX - margin));
    paragraph.firstLineIndentPt = Math.round(first.xPt - restX);
  }
  // Runs are kept only where the look changes within a paragraph.
  for (const paragraph of out) {
    const runs = paragraph.runs ?? [];
    const plain = runs.every((run) => !run.superscript && run.bold === paragraph.bold && run.italic === paragraph.italic && run.color === paragraph.color);
    if (plain) delete paragraph.runs;
  }
  // Justified: two or more full lines that end at one edge.
  for (const paragraph of out) {
    const full = (linesOf.get(paragraph) ?? []).slice(0, -1);
    if (paragraph.align !== 'left' || full.length < 2) continue;
    const ends = full.map((line) => line.xPt + line.wPt);
    if (Math.max(...ends) - Math.min(...ends) <= JUSTIFIED_EDGE_PT) paragraph.align = 'both';
  }
  return out;
}

/** Baselines closer than this share of the line height are one visual row. */
const SAME_ROW = 0.35;

/**
 * Joins lines that sit on one visual row (OCR and text layers split rows) into one line each.
 * Pieces of a text layer's row that sit well apart, or apart and lined up with a piece of a
 * nearby row, are joined with a tab at the piece's left edge.
 */
function joinRows(lines: readonly OcrLine[]): Row[] {
  const groups: OcrLine[][] = [];
  for (const line of [...lines].sort((a, b) => baseline(a) - baseline(b))) {
    const row = groups.find((r) => Math.abs(baseline(r[0]) - baseline(line)) <= SAME_ROW * Math.max(r[0].hPt, line.hPt));
    if (row) row.push(line);
    else groups.push([line]);
  }
  const ordered = groups.map((group) => group.sort((a, b) => a.xPt - b.xPt));
  const aligned = (rowIndex: number, x: number) =>
    ordered.some(
      (other, k) => k !== rowIndex && Math.abs(k - rowIndex) <= ALIGNED_ROWS && other.some((piece) => Math.abs(piece.xPt - x) <= ALIGNED_PT),
    );
  return ordered.map((row, rowIndex) => {
    if (row.length === 1) return { line: row[0], tabsAt: [], runs: runsOfLine(row[0]) };
    const widest = row.reduce((a, b) => (b.wPt > a.wPt ? b : a));
    const right = Math.max(...row.map((l) => l.xPt + l.wPt));
    const tabsAt: number[] = [];
    const runs = runsOfLine(row[0]);
    let text = row[0].text.trim();
    for (let i = 1; i < row.length; i++) {
      const [before, piece] = [row[i - 1], row[i]];
      const gap = (piece.xPt - (before.xPt + before.wPt)) / Math.max(before.hPt, piece.hPt);
      const apart = piece.source === 'ocr' ? gap >= OCR_TAB_GAP : gap >= TAB_GAP || (gap >= ALIGNED_TAB_GAP && aligned(rowIndex, piece.xPt));
      if (apart) tabsAt.push(piece.xPt);
      const separator = apart ? '\t' : ' ';
      text += `${separator}${piece.text.trim()}`;
      runs[runs.length - 1].text += separator;
      appendRuns(runs, runsOfLine(piece));
    }
    return {
      line: { ...widest, text, spans: undefined, xPt: row[0].xPt, wPt: right - row[0].xPt, hPt: Math.max(...row.map((l) => l.hPt)) },
      tabsAt,
      runs,
    };
  });
}

/** A picture cut from the page, with its place and size in PDF points (top-left origin). */
export type WordPicture = { xPt: number; yPt: number; wPt: number; hPt: number } & ({ jpeg: Uint8Array } | { png: Uint8Array });

/** One cell of a Word table: where it starts, what it spans, its paragraphs and pictures. */
export type WordTableCell = {
  col: number;
  colSpan: number;
  rowSpan: number;
  paragraphs: WordParagraph[];
  pictures?: WordPicture[];
  /** Background colour as six lowercase hex digits, when the PDF fills the cell. */
  shading?: string;
  /** Where the cell's text sits when it does not sit at the top. */
  verticalAlign?: 'center' | 'bottom';
};

/** A table for the Word document; sizes in PDF points. */
export type WordTable = {
  /** Left edge of the table from the page's left edge, in PDF points. */
  xPt: number;
  /** Whether the PDF draws the table's borders; a table aligned by space has none. */
  borders: boolean;
  columnWidthsPt: number[];
  /** Rows top to bottom; a cell spanning rows appears only in its first row. */
  rows: { heightPt: number; cells: WordTableCell[] }[];
};

/** Page content in reading order: paragraphs, tables and pictures. */
export type WordBlock =
  | { kind: 'paragraph'; paragraph: WordParagraph }
  | { kind: 'table'; table: WordTable }
  | { kind: 'picture'; picture: WordPicture; indentPt: number };

const centreOf = (line: OcrLine) => ({ x: line.xPt + line.wPt / 2, y: line.yPt + line.hPt / 2 });

type PageItem =
  | (LayoutBox & { kind: 'line'; line: OcrLine })
  | (LayoutBox & { kind: 'table'; table: DetectedTable })
  | (LayoutBox & { kind: 'picture'; picture: WordPicture });

/**
 * Lays a page out as paragraphs, tables and pictures in reading order: each line inside a
 * table goes to the cell holding its centre (a cell's lines become its paragraphs, indented from
 * the cell's edge), as does a picture inside a table; on digital pages, recursive XY-cut splits
 * multi-column regions around detected tables so columns read column by column; pictures and
 * tables sit between paragraphs by their top edge.
 *
 * @param lines Detected lines; boxes in PDF points (top-left origin).
 * @param pageWidthPt Page width, in PDF points.
 * @param tables Tables on the page (see `detectTables`, `detectAlignedTables`), boxes in PDF points.
 * @param pictures Pictures cut from the page, boxes in PDF points.
 * @param fills Coloured filled rectangles on the page, boxes in PDF points: a fill over a table
 *   cell shades the cell, and a fill with text on it outside tables (a coloured band) becomes a
 *   shaded borderless table of one cell.
 */
/** Page margins Word can still print within, and the most it gets, in pt. */
const MIN_MARGIN_PT = 14;
const MAX_MARGIN_PT = 72;

/** A page's margins for Word, from where its content sits, in PDF points. */
export type PageMargins = { leftPt: number; rightPt: number; topPt: number; bottomPt: number };

/**
 * Left and right edges of a page's content: the leftmost line (or a tenth of the page, whichever
 * is less) and the rightmost line or table (or the left margin mirrored, whichever is more).
 *
 * @param pageWidthPt Page width, in PDF points; boxes in PDF points.
 */
function contentEdges(lines: readonly OcrLine[], tables: readonly LayoutBox[], pageWidthPt: number): { left: number; right: number } {
  const left = Math.min(...lines.map((line) => line.xPt), pageWidthPt * 0.1);
  const right = Math.max(pageWidthPt - left, ...lines.map((line) => line.xPt + line.wPt), ...tables.map((table) => table.xPt + table.wPt));
  return { left, right };
}

/**
 * Word page margins that put the content where the PDF has it: the left margin at the content's
 * left edge (indents are measured from it), the right one at its right edge, the top one at the
 * first line. The bottom keeps a little room so slightly taller Word text stays on its page.
 *
 * @param pageWidthPt Page width, in PDF points.
 * @param pageHeightPt Page height, in PDF points; boxes in PDF points.
 */
export function pageMargins(
  lines: readonly OcrLine[],
  tables: readonly LayoutBox[],
  pageWidthPt: number,
  pageHeightPt: number,
): PageMargins {
  const clamp = (pt: number) => Math.round(Math.min(MAX_MARGIN_PT, Math.max(MIN_MARGIN_PT, pt)));
  const textLines = lines.filter((line) => line.text.trim());
  if (textLines.length === 0 && tables.length === 0) return { leftPt: 36, rightPt: 36, topPt: 36, bottomPt: 36 };
  const { left, right } = contentEdges(textLines, tables, pageWidthPt);
  const boxes = [...textLines, ...tables];
  const top = Math.min(...boxes.map((box) => box.yPt));
  const bottom = Math.max(...boxes.map((box) => box.yPt + box.hPt));
  return {
    // At most a tenth of the page already (see contentEdges), and indents are measured from it.
    leftPt: Math.round(Math.max(MIN_MARGIN_PT, left)),
    rightPt: clamp(pageWidthPt - right),
    topPt: clamp(top),
    bottomPt: clamp(Math.min(36, pageHeightPt - bottom)),
  };
}

export function pageBlocks(
  lines: readonly OcrLine[],
  pageWidthPt: number,
  detectedTables: readonly DetectedTable[],
  pictures: readonly WordPicture[] = [],
  fills: readonly ColorBox[] = [],
): WordBlock[] {
  const textLines = lines.filter((line) => line.text.trim());
  const tables = [...detectedTables, ...bandTables(fills, textLines, detectedTables, pageWidthPt)];
  // Edges of the page's content: headings are centred on them, not on the page.
  const { left: margin, right: contentRight } = contentEdges(textLines, tables, pageWidthPt);
  const tableAt = (x: number, y: number) => tables.find((t) => x >= t.xPt && x <= t.xPt + t.wPt && y >= t.yPt && y <= t.yPt + t.hPt);
  const inTable = new Map<OcrLine, DetectedTable>();
  for (const line of textLines) {
    const { x, y } = centreOf(line);
    const table = tableAt(x, y);
    if (table) inTable.set(line, table);
  }
  const pictureTable = new Map<WordPicture, DetectedTable>();
  for (const picture of pictures) {
    const table = tableAt(picture.xPt + picture.wPt / 2, picture.yPt + picture.hPt / 2);
    if (table) pictureTable.set(picture, table);
  }
  const flow = textLines.filter((line) => !inTable.has(line));
  const freePictures = pictures.filter((p) => !pictureTable.has(p));

  const layoutItems: PageItem[] = [
    ...flow.map((line) => ({ kind: 'line' as const, line, xPt: line.xPt, yPt: line.yPt, wPt: line.wPt, hPt: line.hPt, isLine: true, isContent: true })),
    ...tables.map((table) => ({ kind: 'table' as const, table, xPt: table.xPt, yPt: table.yPt, wPt: table.wPt, hPt: table.hPt, isLine: false, isContent: true })),
    ...freePictures.map((picture) => ({ kind: 'picture' as const, picture, xPt: picture.xPt, yPt: picture.yPt, wPt: picture.wPt, hPt: picture.hPt, isLine: false, isContent: false })),
  ];

  // Run XY-cut column detection on digital pages (leave pure-OCR scanned pages in single flow).
  const isDigital = textLines.length > 0 && !textLines.every((line) => line.source === 'ocr');
  const tree: LayoutNode<PageItem> = isDigital ? xyCutTree(layoutItems, pageWidthPt) : { kind: 'leaf', items: layoutItems };

  const blocks: WordBlock[] = [];
  /** Bottom of the last block placed (paragraphs, table, picture or columns), in pt: the space above what follows. */
  let lastBottom = -Infinity;
  /** Bottom of the last paragraphs placed, in pt, while they are the last blocks. */
  let paragraphsBottom = -Infinity;
  /** Places a table, with the PDF's gap above it as space after the paragraph before it. */
  const pushTable = (table: WordTable, topPt: number) => {
    const previous = blocks[blocks.length - 1];
    if (previous?.kind === 'paragraph' && Number.isFinite(paragraphsBottom)) {
      previous.paragraph = { ...previous.paragraph, spaceAfterPt: Math.max(0, Math.round(topPt - paragraphsBottom)) };
    }
    blocks.push({ kind: 'table', table });
    paragraphsBottom = -Infinity;
  };
  /** One region read top to bottom: paragraphs between its tables and pictures. */
  const regionBlocks = (items: readonly PageItem[], columnar: boolean) => {
    const regionLines: OcrLine[] = [];
    const regionTables: DetectedTable[] = [];
    const regionPictures: WordPicture[] = [];
    for (const item of items) {
      if (item.kind === 'line') regionLines.push(item.line);
      else if (item.kind === 'table') regionTables.push(item.table);
      else regionPictures.push(item.picture);
    }

    const colMargin =
      columnar && regionLines.length > 0
        ? Math.min(...regionLines.map((line) => line.xPt))
        : margin;
    const colWidth =
      columnar && regionLines.length > 0
        ? Math.max(1, Math.max(...regionLines.map((line) => line.xPt + line.wPt)) - colMargin)
        : pageWidthPt;

    // Tables and free pictures anchor the region; paragraphs fill the space between them.
    const anchors = [
      ...regionTables.map((table) => ({ yPt: table.yPt, bottomPt: table.yPt + table.hPt, box: table, table })),
      ...regionPictures.map((picture) => ({ yPt: picture.yPt, bottomPt: picture.yPt + picture.hPt, box: picture, picture })),
    ].sort((a, b) => a.yPt - b.yPt);

    // Lines are placed once each: those above an anchor go before it, and so do lines level with
    // it that end left of it (a label beside a table); lines level with it on its right follow it.
    // A Word table cannot sit beside text, and text level with an anchor must not be lost.
    const placed = new Set<OcrLine>();
    const paragraphsBetween = (bottom: number, anchor?: LayoutBox) => {
      const chunk = regionLines.filter((line) => {
        if (placed.has(line)) return false;
        const { y } = centreOf(line);
        if (y < bottom) return true;
        return anchor !== undefined && y < anchor.yPt + anchor.hPt && line.xPt + line.wPt <= anchor.xPt;
      });
      if (chunk.length === 0) return;
      for (const line of chunk) placed.add(line);
      const prepared = columnar ? chunk.map((line) => ({ ...line, xPt: line.xPt - colMargin })) : chunk;
      const paragraphs = columnar
        ? paragraphsFromLines(prepared, colWidth, 0, colWidth)
        : paragraphsFromLines(prepared, pageWidthPt, margin, Math.min(pageWidthPt, contentRight));
      const chunkTop = Math.min(...chunk.map((line) => line.yPt));
      paragraphs.forEach((paragraph, i) => {
        const spaceBeforePt = i === 0 && Number.isFinite(lastBottom) ? Math.max(0, Math.round(chunkTop - lastBottom)) : paragraph.spaceBeforePt;
        blocks.push({ kind: 'paragraph', paragraph: { ...paragraph, spaceBeforePt } });
      });
      paragraphsBottom = Math.max(...chunk.map((line) => line.yPt + line.hPt));
      // What follows in another part of the page keeps its gap under these paragraphs.
      lastBottom = paragraphsBottom;
    };

    for (const anchor of anchors) {
      paragraphsBetween(anchor.yPt, anchor.box);
      if ('table' in anchor && anchor.table) {
        const table = anchor.table;
        pushTable(
          wordTable(
            table,
            textLines.filter((line) => inTable.get(line) === table),
            pictures.filter((p) => pictureTable.get(p) === table),
            fills,
          ),
          table.yPt,
        );
      } else if ('picture' in anchor && anchor.picture) {
        blocks.push({ kind: 'picture', picture: anchor.picture, indentPt: Math.max(0, Math.round(anchor.picture.xPt - colMargin)) });
        paragraphsBottom = -Infinity;
      }
      lastBottom = anchor.bottomPt;
    }
    paragraphsBetween(Infinity);
  };

  const visit = (node: LayoutNode<PageItem>, inColumn: boolean): void => {
    if (node.kind === 'leaf') {
      if (node.items.length > 0) regionBlocks(node.items, inColumn);
      return;
    }
    if (node.kind === 'stack') {
      for (const part of node.parts) visit(part, inColumn);
      return;
    }
    const columns = node.columns.map(itemsOf);
    // A Word table cell cannot hold a table here, and columns of running text (an article) flow
    // best as one text: both are read one column after another. Short blocks stay side by side.
    const hasTable = columns.some((items) => items.some((item) => item.kind === 'table'));
    const runningText = columns.every((items) => items.filter((item) => item.kind === 'line').length >= SHORT_BLOCK_LINES);
    if (hasTable || runningText) {
      for (const column of node.columns) visit(column, true);
      return;
    }
    const { kept, trailing } = withoutTrailing(columns);
    if (trailing.length > 0) {
      visit(xyCutTree(kept, pageWidthPt), inColumn);
      visit(xyCutTree(trailing, pageWidthPt), inColumn);
      return;
    }
    pushTable(columnsTable(columns, margin, contentRight), Math.min(...columns.flat().map((box) => box.yPt)));
    lastBottom = Math.max(...columns.flat().map(bottomOf));
  };
  visit(tree, false);
  return blocks;
}

/** Bottom edge of a box, in pt. */
const bottomOf = (box: LayoutBox) => box.yPt + box.hPt;

/** Columns with fewer lines than this are blocks (addresses, signatures), not running text. */
const SHORT_BLOCK_LINES = 10;

/** Room past the text of the last side-by-side column, in pt, so Word does not wrap its widest line. */
const COLUMN_SLACK_PT = 8;

/** Lines of an address or a block of form labels are short: their median length in characters is below this. */
const SHORT_LINE_CHARS = 40;

/**
 * Whether a block set beside another is an address or a stack of labels, whose lines are kept as
 * they are: a few short lines. A short column of running text has longer lines, which wrap.
 */
function isAddressBlock(lines: readonly OcrLine[]): boolean {
  if (lines.length >= SHORT_BLOCK_LINES) return false;
  const lengths = lines.map((line) => [...line.text.trim()].length).sort((a, b) => a - b);
  return (lengths[Math.floor(lengths.length / 2)] ?? 0) < SHORT_LINE_CHARS;
}

/** Gap above a column's tail, in line heights, that makes the tail page content of its own. */
const TRAILING_GAP_LINES = 1.5;

/**
 * Splits off the tail of a column that sits below every other column after a gap ("Dear Sir,"
 * under a left-hand address block beside a right-hand one): it follows the columns instead of
 * sitting in one of them.
 */
function withoutTrailing<T extends LayoutBox>(columns: readonly (readonly T[])[]): { kept: T[]; trailing: T[] } {
  const kept: T[] = [];
  const trailing: T[] = [];
  columns.forEach((column, i) => {
    const othersBottom = Math.max(...columns.filter((_, k) => k !== i).flatMap((other) => other.map(bottomOf)));
    const sorted = [...column].sort((a, b) => a.yPt - b.yPt);
    const heights = sorted.map((box) => box.hPt).sort((a, b) => a - b);
    const lineHeight = heights[Math.floor(heights.length / 2)] ?? 12;
    let bottom = -Infinity;
    let cut = sorted.length;
    for (const [k, box] of sorted.entries()) {
      if (k > 0 && box.yPt > othersBottom && box.yPt - bottom >= TRAILING_GAP_LINES * lineHeight) {
        cut = k;
        break;
      }
      bottom = Math.max(bottom, bottomOf(box));
    }
    kept.push(...sorted.slice(0, cut));
    trailing.push(...sorted.slice(cut));
  });
  return { kept, trailing };
}

/**
 * Side-by-side columns as one row of a borderless table, one cell per column, so each keeps its
 * place on the page and its own lines (an address beside a form's name fields).
 *
 * @param marginPt Left edge of the page's content, in PDF points.
 * @param contentRightPt Right edge of the page's content, in PDF points.
 */
function columnsTable(columns: readonly (readonly PageItem[])[], marginPt: number, contentRightPt: number): WordTable {
  const boxes = columns.flat();
  const top = Math.min(...boxes.map((box) => box.yPt));
  const bottom = Math.max(...boxes.map(bottomOf));
  const lefts = columns.map((column) => Math.min(...column.map((box) => box.xPt)));
  const rights = columns.map((column) => Math.max(...column.map((box) => box.xPt + box.wPt)));
  // The last column gets a little room past its text: Word measures words a little differently.
  const lastRight = Math.max(contentRightPt, rights[rights.length - 1] + COLUMN_SLACK_PT);
  const edges = [Math.min(marginPt, lefts[0]), ...lefts.slice(1), lastRight];
  const cells = columns.map((column, i): WordTableCell => {
    const cellLeft = edges[i];
    const width = Math.max(1, edges[i + 1] - cellLeft);
    const lines = column.flatMap((box) => (box.kind === 'line' ? [{ ...box.line, xPt: box.line.xPt - cellLeft }] : []));
    const columnPictures = column.flatMap((box) => (box.kind === 'picture' ? [box.picture] : []));
    const paragraphs = paragraphsFromLines(lines, width, lefts[i] - cellLeft, rights[i] - cellLeft, {
      keepLines: isAddressBlock(lines),
    });
    const firstTop = Math.min(...column.map((box) => box.yPt));
    return {
      col: i,
      colSpan: 1,
      rowSpan: 1,
      // A column that starts lower than the others keeps its offset.
      paragraphs: paragraphs.map((paragraph, k) => (k === 0 ? { ...paragraph, spaceBeforePt: Math.max(0, Math.round(firstTop - top)) } : paragraph)),
      ...(columnPictures.length > 0 ? { pictures: columnPictures } : {}),
    };
  });
  return {
    xPt: edges[0],
    borders: false,
    columnWidthsPt: edges.slice(0, -1).map((edge, i) => edges[i + 1] - edge),
    rows: [{ heightPt: bottom - top, cells }],
  };
}

/** A fill shades a cell when it covers this share of the cell. */
const SHADING_COVERAGE = 0.6;
/** Fills covering this share of the page or more are page backgrounds, not bands. */
const BACKGROUND_SHARE = 0.5;

/** Area of the overlap of two boxes, in pt². */
function overlapArea(a: { xPt: number; yPt: number; wPt: number; hPt: number }, b: { xPt: number; yPt: number; wPt: number; hPt: number }): number {
  const w = Math.min(a.xPt + a.wPt, b.xPt + b.wPt) - Math.max(a.xPt, b.xPt);
  const h = Math.min(a.yPt + a.hPt, b.yPt + b.hPt) - Math.max(a.yPt, b.yPt);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Coloured bands with text on them, outside tables, as one-cell borderless tables (each is shaded
 * by its own fill, see `wordTable`), so the band keeps its colour, size and place.
 *
 * @param pageWidthPt Page width, in PDF points (bands are judged against the page's area).
 */
function bandTables(fills: readonly ColorBox[], lines: readonly OcrLine[], tables: readonly DetectedTable[], pageWidthPt: number): DetectedTable[] {
  const pageArea = pageWidthPt * Math.max(pageWidthPt, ...lines.map((line) => line.yPt + line.hPt));
  const bands: DetectedTable[] = [];
  for (const fill of fills) {
    if (fill.wPt * fill.hPt >= pageArea * BACKGROUND_SHARE) continue;
    if (tables.some((table) => overlapArea(table, fill) > 0)) continue;
    if (bands.some((band) => overlapArea(band, fill) > 0)) continue;
    const holdsText = lines.some((line) => {
      const { x, y } = centreOf(line);
      return x >= fill.xPt && x <= fill.xPt + fill.wPt && y >= fill.yPt && y <= fill.yPt + fill.hPt;
    });
    if (!holdsText) continue;
    const { xPt, yPt, wPt, hPt } = fill;
    bands.push({
      xPt,
      yPt,
      wPt,
      hPt,
      columns: [xPt, xPt + wPt],
      rows: [yPt, yPt + hPt],
      cells: [{ row: 0, col: 0, rowSpan: 1, colSpan: 1, xPt, yPt, wPt, hPt }],
      ruled: false,
    });
  }
  return bands;
}

/**
 * Boxes drawn around text, kept as one-cell ruled tables so the frame stays: a box holding text
 * whose lines all sit inside it, with no other text level with it, smaller than a page background,
 * and clear of tables and of boxes kept before it. Frames around the whole page and empty boxes
 * are left out.
 *
 * @param boxes One-cell boxes (see `detectBoxes`), in pt.
 * @param lines The page's lines, in pt.
 * @param tables The page's tables, in pt.
 * @param pageWidthPt Page width, in pt.
 * @param pageHeightPt Page height, in pt.
 */
export function textBoxes(
  boxes: readonly DetectedTable[],
  lines: readonly OcrLine[],
  tables: readonly DetectedTable[],
  pageWidthPt: number,
  pageHeightPt: number,
): DetectedTable[] {
  const kept: DetectedTable[] = [];
  const inside = (box: DetectedTable, line: OcrLine) => {
    const { x, y } = centreOf(line);
    return x >= box.xPt && x <= box.xPt + box.wPt && y >= box.yPt && y <= box.yPt + box.hPt;
  };
  for (const box of boxes) {
    if (box.wPt * box.hPt >= BACKGROUND_SHARE * pageWidthPt * pageHeightPt) continue;
    if ([...tables, ...kept].some((table) => overlapArea(table, box) > 0)) continue;
    const held = lines.filter((line) => line.text.trim() && inside(box, line));
    if (held.length === 0) continue;
    // A box beside other text (a photo box next to a form) stays out: Word cannot set a table
    // beside text, so its neighbours would move below it.
    const beside = lines.some((line) => line.text.trim() && !held.includes(line) && line.yPt < box.yPt + box.hPt && line.yPt + line.hPt > box.yPt);
    if (beside) continue;
    const slack = 1;
    const within = held.every(
      (line) =>
        line.xPt >= box.xPt - slack &&
        line.xPt + line.wPt <= box.xPt + box.wPt + slack &&
        line.yPt >= box.yPt - slack &&
        line.yPt + line.hPt <= box.yPt + box.hPt + slack,
    );
    if (within) kept.push(box);
  }
  return kept;
}

/** Gaps above and below a cell's text closer than this share of the larger one are centred text. */
const CENTRED_GAPS = 0.3;
/** Gaps smaller than this many line heights are padding, not placement. */
const PADDING_LINES = 0.75;

/**
 * Where a cell's text sits: centred when the gaps above and below it match and are more than
 * padding, at the bottom when only the gap above is; at the top otherwise (undefined).
 *
 * @param cell Cell box, in pt.
 * @param lines The cell's lines, boxes in pt (the cell's own space).
 */
function verticalAlignOf(cell: { yPt: number; hPt: number }, lines: readonly OcrLine[]): 'center' | 'bottom' | undefined {
  if (lines.length === 0) return undefined;
  const top = Math.min(...lines.map((line) => line.yPt)) - cell.yPt;
  const bottom = cell.yPt + cell.hPt - Math.max(...lines.map((line) => line.yPt + line.hPt));
  const padding = PADDING_LINES * Math.max(...lines.map((line) => line.hPt));
  if (top <= padding) return undefined;
  if (Math.abs(top - bottom) <= CENTRED_GAPS * Math.max(top, bottom)) return 'center';
  return bottom <= padding ? 'bottom' : undefined;
}

/** Colour of the fill covering most of a cell, when it covers enough of it. */
function shadingOf(cell: { xPt: number; yPt: number; wPt: number; hPt: number }, fills: readonly ColorBox[]): string | undefined {
  const area = cell.wPt * cell.hPt;
  let best: { color: string; share: number } | undefined;
  for (const fill of fills) {
    const share = overlapArea(cell, fill) / Math.max(1, area);
    if (share >= SHADING_COVERAGE && (!best || share > best.share)) best = { color: fill.color, share };
  }
  return best?.color;
}

function wordTable(
  table: DetectedTable,
  lines: readonly OcrLine[],
  pictures: readonly WordPicture[] = [],
  fills: readonly ColorBox[] = [],
): WordTable {
  const rows = table.rows.slice(0, -1).map((y, r) => ({ heightPt: table.rows[r + 1] - y, cells: [] as WordTableCell[] }));
  for (const cell of table.cells) {
    const own = lines
      .filter((line) => {
        const { x, y } = centreOf(line);
        return x >= cell.xPt && x < cell.xPt + cell.wPt && y >= cell.yPt && y < cell.yPt + cell.hPt;
      })
      // Measured from the cell's own left edge, so indents and centring are the cell's.
      .map((line) => ({ ...line, xPt: line.xPt - cell.xPt }));
    const paragraphs = paragraphsFromLines(own, cell.wPt, 0, cell.wPt).map((paragraph, i) => (i === 0 ? { ...paragraph, spaceBeforePt: 0 } : paragraph));
    const cellPictures = pictures.filter((p) => {
      const x = p.xPt + p.wPt / 2;
      const y = p.yPt + p.hPt / 2;
      return x >= cell.xPt && x < cell.xPt + cell.wPt && y >= cell.yPt && y < cell.yPt + cell.hPt;
    });
    const shading = shadingOf(cell, fills);
    const verticalAlign = verticalAlignOf(cell, own.map((line) => ({ ...line, xPt: line.xPt + cell.xPt })));
    rows[cell.row].cells.push({
      col: cell.col,
      colSpan: cell.colSpan,
      rowSpan: cell.rowSpan,
      paragraphs,
      ...(cellPictures.length > 0 ? { pictures: cellPictures } : {}),
      ...(shading ? { shading } : {}),
      ...(verticalAlign ? { verticalAlign } : {}),
    });
  }
  return {
    xPt: table.xPt,
    borders: table.ruled,
    columnWidthsPt: table.columns.slice(0, -1).map((x, c) => table.columns[c + 1] - x),
    rows,
  };
}
