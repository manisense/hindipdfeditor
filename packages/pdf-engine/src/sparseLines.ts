/**
 * Fields of forms and certificates. Page OCR looks for paragraphs, so on a page of labels, blanks
 * and big headings it joins a label to its value and passes over words standing alone. Reading
 * the page once more as scattered text finds those; this decides which reading of each place wins.
 */
import type { OcrLine } from './model';

/** A scattered piece read this surely (0–100) is text: logos and signatures read below 65. */
const SURE_PIECE_CONFIDENCE = 75;
/** Fewest letters and digits in such a piece. */
const MIN_PIECE_LETTERS = 2;
/** Page lines less sure than this are doubtful. */
const UNSURE_LINE_CONFIDENCE = 60;
/** Doubtful lines below this are marks read as letters, whatever they say. */
const NOISE_CONFIDENCE = 30;
/** A word or number long enough to be real in a doubtful line: signatures and logos read as scraps. */
const WHOLE_WORD_RE = /[\p{L}\p{M}]{4}|\p{N}{4}/u;
/** This many rows in pieces, or unsure lines, make a page a form or a design. */
const MIN_FORM_SIGNS = 2;
/** A dotted or ruled blank for a value: the label, blank and value are often read as one line. */
const BLANK_RE = /\.{3}|…|_{3}/u;
/** A line the page read this surely (0–100)… */
const SURE_LINE_CONFIDENCE = 90;
/** …with no label's colon and no blank in it… */
const LABEL_RE = /[:：]|\.{3}|…|_{2}/u;
/** …is one line of text while the gaps between its pieces stay below this many line heights (justified text). */
const TEXT_GAP_LINES = 1.25;
/** Share (0–1) of a box another must cover to be a reading of the same place. */
const SAME_PLACE = 0.5;
/** Share (0–1) of a doubtful Hindi line that must be read in English to replace it: less leaves a Hindi label out. */
const WHOLE_LINE = 0.85;

type Box = Pick<OcrLine, 'xPt' | 'yPt' | 'wPt' | 'hPt'>;

const across = (a: Box, b: Box) => Math.max(0, Math.min(a.xPt + a.wPt, b.xPt + b.wPt) - Math.max(a.xPt, b.xPt));
const down = (a: Box, b: Box) => Math.max(0, Math.min(a.yPt + a.hPt, b.yPt + b.hPt) - Math.max(a.yPt, b.yPt));
const sameRow = (a: Box, b: Box) => down(a, b) > SAME_PLACE * Math.min(a.hPt, b.hPt);
const samePlace = (a: Box, b: Box) => across(a, b) * down(a, b) > SAME_PLACE * Math.min(a.wPt * a.hPt, b.wPt * b.hPt);
const hasDevanagari = (text: string) => /[\u0900-\u097f]/u.test(text);

/**
 * Whether a scanned page looks like a form, certificate or other design worth a second reading:
 * several rows with separate pieces side by side or blanks to fill, or several lines read unsurely. Pages with text of
 * their own and pages read turned never do.
 *
 * @param lines The page's OCR lines, in pt.
 */
export function looksLikeForm(lines: readonly OcrLine[]): boolean {
  if (lines.some((line) => line.source !== 'ocr' || line.rotation !== undefined)) return false;
  const split = lines.filter((line, i) => lines.some((other, k) => k > i && sameRow(line, other) && across(line, other) === 0)).length;
  const unsure = lines.filter((line) => (line.confidence ?? 100) < UNSURE_LINE_CONFIDENCE).length;
  const blanks = lines.filter((line) => BLANK_RE.test(line.text)).length;
  return split + blanks >= MIN_FORM_SIGNS || unsure >= MIN_FORM_SIGNS;
}

/** Whether a line that the scattered reading has in pieces is one line of text, not a label and its value. */
function isRunningText(line: OcrLine, pieces: readonly OcrLine[]): boolean {
  if ((line.confidence ?? 0) < SURE_LINE_CONFIDENCE || LABEL_RE.test(line.text)) return false;
  const inOrder = [...pieces].sort((a, b) => a.xPt - b.xPt);
  return inOrder.every((piece, i) => i === 0 || piece.xPt - (inOrder[i - 1].xPt + inOrder[i - 1].wPt) < TEXT_GAP_LINES * line.hPt);
}

/**
 * The page's lines with the scattered reading worked in: a line that several sure pieces cover is
 * replaced by them, one read more surely as a piece takes that reading, and pieces where the page
 * reading had nothing are added. Hindi lines are kept, since the pieces are read in English.
 *
 * @param lines The page's OCR lines, in pt.
 * @param pieces The scattered reading's lines, in pt.
 */
export function withSparseLines(lines: readonly OcrLine[], pieces: readonly OcrLine[]): OcrLine[] {
  const sure = pieces.filter(
    (piece) =>
      (piece.confidence ?? 0) >= SURE_PIECE_CONFIDENCE &&
      (piece.text.match(/[\p{L}\p{N}]/gu) ?? []).length >= MIN_PIECE_LETTERS &&
      !hasDevanagari(piece.text),
  );
  const kept = lines.filter((line) => {
    const hindi = hasDevanagari(line.text);
    const doubtful = (line.confidence ?? 100) < UNSURE_LINE_CONFIDENCE;
    if (hindi && !doubtful) return true;
    const over = sure.filter((piece) => samePlace(line, piece));
    const covered = over.reduce((sum, piece) => sum + across(line, piece), 0) > (hindi ? WHOLE_LINE : SAME_PLACE) * line.wPt;
    if (!covered) return hindi || !doubtful || ((line.confidence ?? 100) >= NOISE_CONFIDENCE && WHOLE_WORD_RE.test(line.text));
    if (over.length > 1 && !hindi && isRunningText(line, over)) return true;
    const mean = over.reduce((sum, piece) => sum + (piece.confidence ?? 0), 0) / over.length;
    return over.length === 1 && mean <= (line.confidence ?? 100);
  });
  const added = sure.filter((piece) => !kept.some((line) => samePlace(line, piece)));
  return [...kept, ...added].sort((a, b) => a.yPt - b.yPt || a.xPt - b.xPt);
}

/**
 * The page's lines without one being edited, nor scanned pieces read since at the same place:
 * they would sit on top of the edit and offer its old text again.
 *
 * @param lines The page's lines, in pt.
 * @param edited The line being edited, in pt.
 */
export function withoutEditedLine(lines: readonly OcrLine[], edited: OcrLine): OcrLine[] {
  const replaced = !lines.some((line) => line.id === edited.id);
  return lines.filter((line) => line.id !== edited.id && !(replaced && line.source === 'ocr' && samePlace(line, edited)));
}

/**
 * The page's lines now with the scattered reading worked in, when it arrives after the page was
 * shown: text the user has taken to edit since is not offered a second time.
 *
 * @param before The page's lines when the scattered reading was asked for, in pt.
 * @param now Its lines now, in pt: those before without the ones being edited.
 * @param pieces The scattered reading's lines, in pt.
 */
export function withFieldsRead(before: readonly OcrLine[], now: readonly OcrLine[], pieces: readonly OcrLine[]): OcrLine[] {
  const taken = before.filter((line) => !now.some((other) => other.id === line.id));
  return withSparseLines(now, pieces.filter((piece) => !taken.some((line) => samePlace(line, piece))));
}

/**
 * The page's lines now with a later reading of the page worked in: what it left out goes, what it
 * found is added, but not where the user has taken text to edit since.
 *
 * @param before The page's lines when the reading was asked for, in pt.
 * @param now Its lines now, in pt: those before without the ones being edited.
 * @param read The later reading's lines, in pt; lines it kept have their ids.
 * @param edited Further lines taken to edit, before the reading was asked for, in pt.
 */
export function withLaterReading(
  before: readonly OcrLine[],
  now: readonly OcrLine[],
  read: readonly OcrLine[],
  edited: readonly OcrLine[] = [],
): OcrLine[] {
  const ids = (lines: readonly OcrLine[]) => new Set(lines.map((line) => line.id));
  const [beforeIds, nowIds, readIds] = [ids(before), ids(now), ids(read)];
  const taken = [...edited, ...before].filter((line) => !nowIds.has(line.id));
  const kept = now.filter((line) => !beforeIds.has(line.id) || readIds.has(line.id));
  const added = read.filter((line) => !beforeIds.has(line.id) && !taken.some((other) => samePlace(line, other)));
  return [...kept, ...added].sort((a, b) => a.yPt - b.yPt || a.xPt - b.xPt);
}
