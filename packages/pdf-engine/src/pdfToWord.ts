import {
  AlignmentType,
  Document,
  Footer,
  Header,
  HeightRule,
  HorizontalPositionRelativeFrom,
  ImageRun,
  LineRuleType,
  Packer,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Tab,
  Table,
  TableBorders,
  TableCell,
  TableLayoutType,
  TableRow,
  TabStopType,
  TextRun,
  TextWrappingType,
  VerticalAlign,
  VerticalPositionRelativeFrom,
  WidthType,
} from 'docx';

import type { RunningLine } from './runningHeaders';
import type { PageMargins, WordBlock, WordParagraph, WordPicture, WordTable } from './wordLayout';

/** One PDF page's text for the Word document. */
export type WordPage = {
  /** Page size, in PDF points. */
  widthPt: number;
  heightPt: number;
  /** Paragraphs and tables in reading order. */
  blocks: WordBlock[];
  /** Margins that put the content where the PDF has it (see `pageMargins`); half an inch when absent. */
  margins?: PageMargins;
  /** Pictures laid at their place on the page, behind its text: stamps, signatures, a logo beside a letterhead. */
  overlays?: WordPicture[];
};

/** Optional document-wide running headers and footers emitted once on the first Word section. */
export type WordDocumentOptions = {
  header?: readonly RunningLine[];
  footer?: readonly RunningLine[];
};

/** Twentieths of a point (twips), Word's page-layout unit. */
const TWIPS_PER_PT = 20;
/** Page margins when a page gives none, in PDF points (half an inch). */
const MARGIN_PT = 36;
const DEFAULT_MARGINS: PageMargins = { leftPt: MARGIN_PT, rightPt: MARGIN_PT, topPt: MARGIN_PT, bottomPt: MARGIN_PT };
/** Latin text font, and the font for Hindi (Word sets Devanagari with the complex-script font). */
const LATIN_FONT = 'Calibri';
const LATIN_SERIF_FONT = 'Times New Roman';
const HINDI_FONT = 'Nirmala UI';
/** Fonts that hold Devanagari: Hindi in one of them keeps it. */
const DEVANAGARI_FAMILIES = new Set(['Mangal', 'Nirmala UI', 'Kokila', 'Aparajita', 'Utsaah', 'Arial Unicode MS']);

/** Word fonts for a paragraph: its original family when known, else a common font of its kind. */
function wordFonts(paragraph: Pick<WordParagraph, 'family' | 'serif'>) {
  const latin = paragraph.family ?? (paragraph.serif ? LATIN_SERIF_FONT : LATIN_FONT);
  const cs = paragraph.family && DEVANAGARI_FAMILIES.has(paragraph.family) ? paragraph.family : HINDI_FONT;
  return { ascii: latin, hAnsi: latin, cs, eastAsia: latin };
}

const ALIGNMENTS = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
  both: AlignmentType.BOTH,
} as const;

/** A paragraph's left indent, and its first line's offset (hanging or first-line), in twips. */
function wordIndent(paragraph: WordParagraph): { left?: number; hanging?: number; firstLine?: number } | undefined {
  const first = paragraph.firstLineIndentPt ?? 0;
  if (paragraph.indentPt <= 0 && first === 0) return undefined;
  return {
    ...(paragraph.indentPt > 0 ? { left: Math.round(paragraph.indentPt * TWIPS_PER_PT) } : {}),
    ...(first < 0 ? { hanging: Math.round(-first * TWIPS_PER_PT) } : {}),
    ...(first > 0 ? { firstLine: Math.round(first * TWIPS_PER_PT) } : {}),
  };
}

function wordParagraph(paragraph: WordParagraph): Paragraph {
  const base = {
    size: paragraph.fontSizePt * 2,
    sizeComplexScript: paragraph.fontSizePt * 2,
    font: wordFonts(paragraph),
    ...(paragraph.underline ? { underline: {} } : {}),
  };
  const runs = paragraph.runs ?? [{ text: paragraph.text, bold: paragraph.bold, italic: paragraph.italic, ...(paragraph.color ? { color: paragraph.color } : {}) }];
  return new Paragraph({
    alignment: ALIGNMENTS[paragraph.align],
    spacing: { before: paragraph.spaceBeforePt * TWIPS_PER_PT, after: (paragraph.spaceAfterPt ?? 0) * TWIPS_PER_PT },
    indent: wordIndent(paragraph),
    ...(paragraph.tabStopsPt
      ? { tabStops: paragraph.tabStopsPt.map((pt) => ({ type: TabStopType.LEFT, position: Math.round(pt * TWIPS_PER_PT) })) }
      : {}),
    children: runs.map(
      (run) =>
        new TextRun({
          ...base,
          children: run.text.split('\t').flatMap((piece, i) => (i === 0 ? [piece] : [new Tab(), piece])),
          bold: run.bold,
          boldComplexScript: run.bold,
          italics: run.italic,
          italicsComplexScript: run.italic,
          ...(run.color ? { color: run.color.toUpperCase() } : {}),
          ...(run.superscript ? { superScript: true } : {}),
        }),
    ),
  });
}

/** Word's image size unit: pixels at 96 per inch. */
const PX_PER_PT = 96 / 72;

/**
 * A picture as its own paragraph, at its size, indented to its left edge.
 *
 * @param maxWidthPt Widest the picture may be (the page's or cell's text width), in PDF points.
 */
function wordPicture(picture: WordPicture, indentPt: number, maxWidthPt: number): Paragraph {
  const scale = Math.min(1, maxWidthPt / Math.max(1, picture.wPt));
  return new Paragraph({
    indent: indentPt > 0 ? { left: Math.round(indentPt * TWIPS_PER_PT) } : undefined,
    children: [
      new ImageRun({
        ...imageData(picture),
        transformation: { width: Math.round(picture.wPt * scale * PX_PER_PT), height: Math.round(picture.hPt * scale * PX_PER_PT) },
      }),
    ],
  });
}

const imageData = (picture: WordPicture) =>
  'png' in picture ? { type: 'png' as const, data: picture.png } : { type: 'jpg' as const, data: picture.jpeg };

/** Word's unit for the place of a floating picture (English Metric Units). */
const EMU_PER_PT = 12700;

/** Pictures at fixed places on the page, behind the text, held by a paragraph that takes no room. */
function overlayParagraph(pictures: readonly WordPicture[]): Paragraph {
  return new Paragraph({
    spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT },
    children: pictures.map(
      (picture) =>
        new ImageRun({
          ...imageData(picture),
          transformation: { width: Math.round(picture.wPt * PX_PER_PT), height: Math.round(picture.hPt * PX_PER_PT) },
          floating: {
            horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: Math.round(picture.xPt * EMU_PER_PT) },
            verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: Math.round(picture.yPt * EMU_PER_PT) },
            wrap: { type: TextWrappingType.NONE },
            behindDocument: true,
          },
        }),
    ),
  });
}

/** Cell padding, in PDF points (Word's default is about 5.4 pt left and right). */
const CELL_PADDING_PT = 3;

/** @param marginLeftPt The page's left margin, in PDF points (the table is indented from it). */
function wordTable(table: WordTable, marginLeftPt: number): Table {
  const twips = (pt: number) => Math.max(0, Math.round(pt * TWIPS_PER_PT));
  // A table without borders only places text: no side padding, so the text starts where the PDF has it.
  const sidePt = table.borders ? CELL_PADDING_PT : 0;
  return new Table({
    layout: TableLayoutType.FIXED,
    borders: table.borders ? undefined : TableBorders.NONE,
    width: { size: twips(table.columnWidthsPt.reduce((sum, w) => sum + w, 0)), type: WidthType.DXA },
    columnWidths: table.columnWidthsPt.map(twips),
    indent: { size: twips(table.xPt - marginLeftPt), type: WidthType.DXA },
    rows: table.rows.map(
      (row) =>
        new TableRow({
          height: { value: twips(row.heightPt), rule: HeightRule.ATLEAST },
          children: row.cells.map(
            (cell) =>
              new TableCell({
                columnSpan: cell.colSpan > 1 ? cell.colSpan : undefined,
                rowSpan: cell.rowSpan > 1 ? cell.rowSpan : undefined,
                width: { size: twips(table.columnWidthsPt.slice(cell.col, cell.col + cell.colSpan).reduce((sum, w) => sum + w, 0)), type: WidthType.DXA },
                margins: { top: twips(1), bottom: twips(1), left: twips(sidePt), right: twips(sidePt) },
                ...(cell.verticalAlign ? { verticalAlign: cell.verticalAlign === 'center' ? VerticalAlign.CENTER : VerticalAlign.BOTTOM } : {}),
                ...(cell.shading ? { shading: { type: ShadingType.CLEAR, color: 'auto', fill: cell.shading.toUpperCase() } } : {}),
                children:
                  cell.paragraphs.length > 0 || cell.pictures?.length
                    ? [
                        ...cell.paragraphs.map(wordParagraph),
                        ...(cell.pictures ?? []).map((picture) =>
                          wordPicture(picture, 0, table.columnWidthsPt.slice(cell.col, cell.col + cell.colSpan).reduce((sum, w) => sum + w, 0) - 2 * sidePt),
                        ),
                      ]
                    : [new Paragraph({})],
              }),
          ),
        }),
    ),
  });
}

function wordRunningParagraph(line: RunningLine): Paragraph {
  const alignment =
    line.align === 'center'
      ? AlignmentType.CENTER
      : line.align === 'right'
        ? AlignmentType.RIGHT
        : AlignmentType.LEFT;
  const runStyle = {
    bold: line.bold,
    boldComplexScript: line.bold,
    italics: line.italic,
    italicsComplexScript: line.italic,
    size: line.fontSizePt * 2,
    sizeComplexScript: line.fontSizePt * 2,
    font: { ascii: LATIN_FONT, hAnsi: LATIN_FONT, cs: HINDI_FONT, eastAsia: LATIN_FONT },
  };
  return new Paragraph({
    alignment,
    spacing: { before: 0, after: 0 },
    children: line.runs.map((run) =>
      run.kind === 'pageNumber'
        ? new TextRun({ ...runStyle, children: [PageNumber.CURRENT] })
        : new TextRun({ ...runStyle, text: run.text }),
    ),
  });
}

/**
 * Builds a Word (.docx) file from a PDF's text: one section per page with the page's size and
 * orientation, one paragraph per detected paragraph with its size, weight, alignment, indent and
 * the space above it, and tables as Word tables (column widths, merged cells; borders only where the PDF draws them). Hindi is set in Nirmala UI (Windows' Devanagari font; Word substitutes on
 * other systems).
 */
export async function buildWordDocument(
  pages: readonly WordPage[],
  options?: WordDocumentOptions,
): Promise<Blob> {
  const defaultHeader =
    options?.header && options.header.length > 0
      ? { default: new Header({ children: options.header.map(wordRunningParagraph) }) }
      : undefined;
  const defaultFooter =
    options?.footer && options.footer.length > 0
      ? { default: new Footer({ children: options.footer.map(wordRunningParagraph) }) }
      : undefined;
  const document = new Document({
    creator: 'Hindi PDF Editor',
    sections: pages.map((page, index) => {
      const margins = page.margins ?? DEFAULT_MARGINS;
      return {
      properties: {
        page: {
          // docx takes the portrait size and swaps it for a landscape page.
          size: {
            width: Math.round(Math.min(page.widthPt, page.heightPt) * TWIPS_PER_PT),
            height: Math.round(Math.max(page.widthPt, page.heightPt) * TWIPS_PER_PT),
            orientation: page.widthPt > page.heightPt ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
          },
          margin: {
            top: margins.topPt * TWIPS_PER_PT,
            bottom: margins.bottomPt * TWIPS_PER_PT,
            left: margins.leftPt * TWIPS_PER_PT,
            right: margins.rightPt * TWIPS_PER_PT,
          },
        },
      },
      ...(index === 0 && defaultHeader ? { headers: defaultHeader } : {}),
      ...(index === 0 && defaultFooter ? { footers: defaultFooter } : {}),
      children: [
        ...(page.overlays?.length ? [overlayParagraph(page.overlays)] : []),
        ...(page.blocks.length > 0
          ? page.blocks.map((block) =>
              block.kind === 'table'
                ? wordTable(block.table, margins.leftPt)
                : block.kind === 'picture'
                  ? wordPicture(block.picture, block.indentPt, page.widthPt - margins.leftPt - margins.rightPt - block.indentPt)
                  : wordParagraph(block.paragraph),
            )
          : [new Paragraph({})]),
      ],
      };
    }),
  });
  return Packer.toBlob(document);
}
