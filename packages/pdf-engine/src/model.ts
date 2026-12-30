/** The edit model shared by the editor UI and the engine: edits, OCR lines, page and document state. */
import type { FontWeight } from './fontWeight';

export type TextEdit = {
  type: 'text';
  id: string;
  page: number;
  xPt: number;
  yPt: number;
  fontSizePt: number;
  text: string;
  color: string;
  fontFamily: 'NotoSansDevanagari' | 'NotoSerifDevanagari' | string;
  fontWeight?: FontWeight;
  fontStyle?: 'italic';
  /** Stroke painted around the glyphs, as a share of the font size (matches a faux-bold original). */
  strokeEm?: number;
  /**
   * Horizontal scale of the glyphs (unitless, 1 = unchanged), so a replacement font that sets
   * the original's words wider or narrower matches their width. `widthPt` is the width on the
   * page, after scaling.
   */
  scaleX?: number;
  /**
   * Baseline-to-baseline distance when the text wraps, in PDF points: set when an edit flows into
   * the rest of its paragraph, so wrapped lines keep the paragraph's spacing. Absent: the font's
   * normal line height.
   */
  lineHeightPt?: number;
  widthPt?: number;
  /**
   * Slope the text is drawn on (rise over run, positive when it falls to the right), about the left
   * edge of its box: that of the scanned line it replaces, on a page scanned askew.
   */
  slope?: number;
  /** The mask that clears the original text under this edit, for replacements. */
  maskId?: string;
  /**
   * The detected line this edit replaced, as created: lets export redraw only the words that
   * changed. Ignored once the edit is moved or resized.
   */
  original?: { text: string; xPt: number; wPt: number; editXPt: number; fontSizePt: number };
};

/**
 * Where scanned lines are, in pt (editor space). On a page scanned askew the band is where they are
 * at column `tilt.xPt`, and it climbs or falls from there by `tilt.slope` (rise over run).
 */
export type LineBand = { topPt: number; bottomPt: number; lineHeightPt: number; tilt?: { slope: number; xPt: number } };

export type MaskEdit = {
  type: 'mask';
  id: string;
  page: number;
  xPt: number;
  yPt: number;
  wPt: number;
  hPt: number;
  /** Fill colour for a whiteout or highlight; fallback colour for a replacement preview. */
  color: string;
  /**
   * `replace`: the original text under the box is removed at export (glyphs deleted from the PDF,
   * or ink cleaned from a scan) and borders survive. `whiteout` (default, the Whiteout tool): the
   * text under the box is deleted and the box is filled with `color`. `highlight`: `color` is
   * painted over the box with a multiply blend and everything under it is kept.
   */
  kind?: 'replace' | 'whiteout' | 'highlight';
  /** On-screen preview of the cleaned region (PNG data URL) for `replace` masks. */
  previewUri?: string;
  /**
   * On-screen preview of what the export removes just outside a `replace` mask (the rest of a
   * deleted glyph, such as a matra below the line): a mostly transparent image and where it goes,
   * in pt (editor space).
   */
  previewSpill?: { uri: string; xPt: number; yPt: number; wPt: number; hPt: number };
  /**
   * For a `replace` mask over lines read from a picture (scans): where those lines are, in pt
   * (editor space). Cleaning then erases only their ink, so the lines above and below stay whole
   * where their matras reach into the box.
   */
  lineBand?: LineBand;
};

export type ImageEdit = {
  type: 'image';
  id: string;
  page: number;
  xPt: number;
  yPt: number;
  wPt: number;
  hPt: number;
  /** PNG or JPEG data URL, already downscaled for the page. */
  uri: string;
  /** Drawn with the Signature pad rather than inserted from a file; only changes labels. */
  signature?: boolean;
};

export type Edit = TextEdit | MaskEdit | ImageEdit;

export type OcrLine = {
  id: string;
  text: string;
  xPt: number;
  yPt: number;
  wPt: number;
  hPt: number;
  /** Whether geometry came from the PDF text layer or a raster OCR engine. */
  source?: 'embedded' | 'embedded-degraded' | 'ocr';
  /** Baseline of the line, in PDF points from the page top, when the source reports one. */
  baselineYPt?: number;
  /** Look of the original font, when known, so replacement text can match it. */
  font?: FontHint;
  /** Read through a font whose text map was rebuilt from the font itself (web ADR 0022). */
  repaired?: true;
  /**
   * For a line of a sideways scan (see `rotation`): its baseline on the page turned upright, in PDF
   * points from that page's top. `baselineYPt` is left out for such lines, as no row of the page
   * itself is their baseline.
   */
  uprightBaselineYPt?: number;
  /** Clockwise degrees applied to the page image to read a sideways scan upright. */
  rotation?: 90 | 270;
  /**
   * The line's pieces in reading order when they differ in look; their texts joined are `text`.
   * Absent when the whole line has one look (then `font` is its look).
   */
  spans?: TextSpan[];
  /**
   * Font size of the line's text, in pt, when its box does not give it: a text-layer line whose box
   * also takes in raised superscripts, or an OCR line, sized from the engine's row height.
   */
  fontSizePt?: number;
  /**
   * Slope of a line of a page scanned askew (rise over run, positive when it falls to the right).
   * Its box is then where the line is at the middle of its width, as tall as its letters.
   */
  slope?: number;
  /** How sure the OCR engine is of the line (0–100), when it says. */
  confidence?: number;
};

/** A piece of a line in one look, when a line mixes looks (a bold label, then plain text). */
export type TextSpan = { text: string; font?: FontHint; superscript?: boolean };

export type FontHint = {
  serif: boolean;
  bold: boolean;
  italic: boolean;
  /** Bundled family that matches the original exactly or by metrics, when there is one. */
  match?: 'Hind' | 'Tinos' | 'Arimo' | 'Carlito' | 'Caladea';
  /** The original font's family as Word and Windows name it (`Times New Roman`), when it is a common one. */
  family?: string;
  /** Fill colour of the text as six lowercase hex digits (`ff0000`), when it is not black. */
  color?: string;
  /** The text is underlined (the PDF draws a line under it). */
  underline?: boolean;
  /**
   * Stroke painted around the glyphs to embolden them ("faux bold", text render mode 2), as a
   * share of the font size; absent when the text is only filled.
   */
  strokeEm?: number;
};

export type PageState = {
  pageIndex: number;
  widthPt: number;
  heightPt: number;
  /**
   * Data URL of the rasterized background JPEG for this page; empty until the page is first
   * needed (shown, read for text, or exported), since rendering every page up front made long
   * documents slow to open.
   */
  backgroundImageUri: string;
  imagePxWidth: number;
  imagePxHeight: number;
  edits: Edit[];
  ocrLines: OcrLine[];
  /** Text was found only sideways (a turned scan): the editor cannot replace it in place. */
  sidewaysText?: true;
};

export type DocumentState = {
  /** Unique per opened file, so late async results never land on a different file. */
  id: string;
  sourceName: string;
  pageCount: number;
  pages: PageState[];
  legacyFontWarnings: { page: number; fontName: string }[];
};
