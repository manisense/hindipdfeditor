/** OCR engine output in background-image pixel space — shared contract for Tesseract and Gemini. */
export type RecognizedLine = {
  text: string;
  /** Left edge, in background-image px. */
  x: number;
  /** Top edge, in background-image px. */
  y: number;
  /** Width, in background-image px. */
  width: number;
  /** Height, in background-image px. */
  height: number;
  /** Engine confidence, 0–100, when the engine reports one (Tesseract does). */
  confidence?: number;
  /** Share (0–1) of the line's words read with confidence of at least 60, when known. */
  sureWordShare?: number;
  /** A piece of a row that, read as a whole, is text (see `isUnreadableOcrLine`). */
  ofReadableRow?: boolean;
  /** Baseline, in background-image px from the top, when the engine reports one. */
  baseline?: number;
  /**
   * For a line read on a page image turned upright (whose box was mapped back to the page): its
   * baseline in the turned image, in background-image px from that image's top.
   */
  uprightBaseline?: number;
  /**
   * The engine's row height (Tesseract's row_height: x-height plus ascender and descender room),
   * in background-image px, when it reports one: a steadier guide to font size than the box.
   */
  rowHeight?: number;
};
