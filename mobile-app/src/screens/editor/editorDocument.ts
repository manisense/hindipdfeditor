import {
  pageKey,
  type DocumentState,
  type Edit,
  type PageState,
  type TextEdit,
} from '../../state/editStore';

/** The editor's tap modes: change a detected line, add new text, or cover old text. */
export type EditMode = 'edit' | 'addText' | 'erase';

/** The edits array of every page, by reference; the store replaces arrays rather than mutating. */
export type EditsSnapshot = readonly (readonly Edit[])[];

/** Captures `doc`'s edit arrays so a later `hasUnsavedEdits` can tell whether anything changed. */
export function editsSnapshot(doc: DocumentState): EditsSnapshot {
  return doc.pages.map((page) => page.edits);
}

/**
 * True when `doc` has edits or pages that `saved` (the snapshot taken at load or at the last
 * successful save) does not. Undoing back to the saved state counts as unchanged, because undo
 * restores the same arrays. OCR results do not count: they never replace a page's edits array.
 */
export function hasUnsavedEdits(saved: EditsSnapshot, doc: DocumentState): boolean {
  if (saved.length !== doc.pages.length) return true;
  return doc.pages.some((page, index) => page.edits !== saved[index]);
}

/**
 * The page to show after undo or redo turned `before` into `after`, so the change is on screen:
 * the page that came back, the one before a page that went, or the page whose edits differ.
 * `current` stays when it is one of those. All are 0-based indexes; the result is inside `after`.
 */
export function pageAfterHistoryStep(
  before: DocumentState,
  after: DocumentState,
  current: number,
): number {
  const keysBefore = before.pages.map(pageKey);
  const keysAfter = after.pages.map(pageKey);
  const cameBack = keysAfter.findIndex((key) => !keysBefore.includes(key));
  if (cameBack >= 0) return cameBack;
  const wentAway = keysBefore.findIndex((key) => !keysAfter.includes(key));
  if (wentAway >= 0) return Math.max(0, wentAway - 1);
  const differs = (index: number) => before.pages[index]?.edits !== after.pages[index]?.edits;
  if (differs(current)) return current;
  const changed = after.pages.findIndex((_, index) => differs(index));
  return changed >= 0 ? changed : current;
}

/**
 * What the save sheet reports as changed: `lines` counts text boxes with text plus covered
 * areas that no filled text box replaces; `pages` counts pages with at least one edit. Both are counts.
 */
export function changeCounts(doc: DocumentState): { lines: number; pages: number } {
  let lines = 0;
  let pages = 0;
  for (const page of doc.pages) {
    if (page.edits.length > 0) pages += 1;
    // A replacement emptied of text still counts once, through its mask.
    const filledReplacements = new Set(
      page.edits.flatMap((edit) =>
        edit.type === 'text' && edit.replacement?.maskId && edit.text.trim() !== ''
          ? [edit.replacement.maskId]
          : [],
      ),
    );
    for (const edit of page.edits) {
      if (edit.type === 'text') {
        if (edit.text.trim() !== '') lines += 1;
      } else if (!filledReplacements.has(edit.id)) {
        lines += 1;
      }
    }
  }
  return { lines, pages };
}

/** The save sheet's line about what changed, from `changeCounts`. */
export function changedSummary(
  { lines, pages }: { lines: number; pages: number },
  tx: (en: string, hi: string) => string,
): string {
  if (lines === 0) return tx('No lines changed', 'कोई पंक्ति नहीं बदली');
  return tx(
    `${lines} ${lines === 1 ? 'line' : 'lines'} changed on ${pages} ${pages === 1 ? 'page' : 'pages'}`,
    `${pages} ${pages === 1 ? 'पृष्ठ' : 'पृष्ठों'} पर ${lines} ${lines === 1 ? 'पंक्ति बदली' : 'पंक्तियाँ बदलीं'}`,
  );
}

/** Room, in PDF points, kept between moved text and the right edge so it can be tapped again. */
const MOVE_EDGE_PT = 12;

/**
 * New position (PDF points) for `edit` moved by `dxPt`, `dyPt` (PDF points; right and down are
 * positive), kept on the page.
 */
export function movedOnPage(
  edit: TextEdit,
  page: Pick<PageState, 'widthPt' | 'heightPt'>,
  dxPt: number,
  dyPt: number,
): { xPt: number; yPt: number } {
  const keep = (value: number, max: number) => Math.min(Math.max(0, value), Math.max(0, max));
  return {
    xPt: keep(edit.xPt + dxPt, page.widthPt - MOVE_EDGE_PT),
    yPt: keep(edit.yPt + dyPt, page.heightPt - edit.fontSizePt),
  };
}

const PDF_EXTENSION = /\.pdf$/i;

/**
 * Suggested name, without extension, for the edited copy of `sourceName`: `<name>-edited`, or
 * `document-edited` when the source has no name.
 */
export function defaultEditedName(sourceName = ''): string {
  const base = sourceName.replace(PDF_EXTENSION, '').trim();
  return `${base || 'document'}-edited`;
}

/** Compares the style and place of a line, which the line sheet can change, before and after. */
function sameLook(a: TextEdit, b: TextEdit): boolean {
  return (
    a.xPt === b.xPt &&
    a.yPt === b.yPt &&
    a.fontSizePt === b.fontSizePt &&
    a.color === b.color &&
    a.fontFamily === b.fontFamily &&
    (a.fontWeight ?? 'normal') === (b.fontWeight ?? 'normal')
  );
}

/**
 * True when a line replacement created in this sheet session still reads exactly like the
 * detected original and keeps the style it was created with, so Done can drop it (and its
 * cover) instead of keeping a mask with identical text on top.
 */
export function isUntouchedReplacement(created: TextEdit, now: TextEdit): boolean {
  const original = now.replacement?.ocrLine?.text;
  return original !== undefined && now.text === original && sameLook(created, now);
}

/**
 * One undo step per line-sheet session. `start(true)` is for a line just created after its own
 * checkpoint; `start(false)` for reopening an existing line, whose first change then takes a
 * checkpoint. Call `beforeChange()` before every change made from the sheet, so text and style
 * changes within one opening undo together and never merge into an earlier line's step.
 */
export function createEditSession(checkpoint: () => void) {
  let pending = false;
  return {
    start(created: boolean) {
      pending = !created;
    },
    beforeChange() {
      if (!pending) return;
      pending = false;
      checkpoint();
    },
  };
}
