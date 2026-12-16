/** One OCR word with its confidence (0–100). */
export type CellWord = { text: string; confidence: number };

/** Below this confidence (0–100) a short word at a cell's edge is speckle, not text. */
const EDGE_JUNK_CONFIDENCE = 60;
/** Longest edge word, in characters, that can be dropped as speckle. */
const EDGE_JUNK_LENGTH = 2;

function isEdgeJunk(word: CellWord): boolean {
  if (!/[\p{L}\p{N}]/u.test(word.text)) return true;
  return [...word.text.normalize("NFC")].length <= EDGE_JUNK_LENGTH && word.confidence < EDGE_JUNK_CONFIDENCE;
}

/**
 * The reading of one scanned table cell without the speckle OCR finds in its empty part: short,
 * unsure words (० . का) and marks with no letter or digit are dropped from the start and the end.
 * Words in the middle are kept. The confidence is the mean of the words kept.
 *
 * @param words The cell's words in reading order.
 * @returns The text, its confidence and the words kept, or null when nothing is left.
 */
export function cleanCellReading<W extends CellWord>(
  words: readonly W[],
): { text: string; confidence: number; words: W[] } | null {
  let start = 0;
  let end = words.length;
  while (start < end && isEdgeJunk(words[start])) start++;
  while (end > start && isEdgeJunk(words[end - 1])) end--;
  const kept = words.slice(start, end);
  if (kept.length === 0) return null;
  return {
    text: kept.map((word) => word.text).join(" "),
    confidence: kept.reduce((sum, word) => sum + word.confidence, 0) / kept.length,
    words: kept,
  };
}

/** A number, date or time with its punctuation: 14.03.2026, (2), 10:00, 45/2001. */
const NUMBER_WORD = /^[([]?\p{Nd}[\p{Nd}.,:/-]*[)\].,:;]?$/u;
/** Shortest dictionary word, in code points, that vouches for a merged cell. */
const MIN_SURE_WORD_LENGTH = 3;
const HINDI_LETTER = /[ऀ-ॣॱ-ॿ]/u;

/**
 * One scanned table cell from both OCR models, word by word. The Hindi model drops or misreads
 * Latin digits (14 → 4) and the English model turns Hindi words into junk (सोमवार → THAR), so a
 * cell holding both — a date and its weekday — is read wrong by either alone. When both readings
 * split into the same words: numbers come from the English reading, Hindi words the dictionary
 * knows come from the Hindi reading, and any other word from the reading that won the cell.
 *
 * @param hindi The Hindi model's reading.
 * @param english The English model's reading.
 * @param winner Which reading the whole-cell choice picked.
 * @param isKnown Whether a Hindi word (without punctuation) is in the dictionary.
 * @returns The merged text and whether it is `sure` (every word a number or a known Hindi word, at
 *   least one such Hindi word), or null when the readings split differently.
 */
export function mergeCellReadings(
  hindi: string,
  english: string,
  winner: 'hin' | 'eng',
  isKnown: (word: string) => boolean,
): { text: string; sure: boolean } | null {
  const hindiWords = hindi.trim().split(/\s+/u);
  const englishWords = english.trim().split(/\s+/u);
  if (hindiWords.length !== englishWords.length) return null;
  let sure = true;
  let hindiWord = false;
  const text = hindiWords
    .map((h, i) => {
      const e = englishWords[i];
      if (NUMBER_WORD.test(e)) return e;
      const core = h.replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, '');
      if (HINDI_LETTER.test(core) && isKnown(core)) {
        // Speckle reads as short common words (का, से): only a longer word is evidence.
        if ([...core].length < MIN_SURE_WORD_LENGTH) sure = false;
        else hindiWord = true;
        return h;
      }
      sure = false;
      return winner === 'hin' ? h : e;
    })
    .join(' ');
  return { text, sure: sure && hindiWord };
}

/**
 * A dd.mm.yyyy date in a cell with the spaces or lost dot OCR puts inside it joined back
 * (22.03 2026 → 22.03.2026, 08.04 .2026 → 08.04.2026). Only digit groups of 2, 2 and 4 with at
 * least one dot among them are joined, so other numbers stay as read.
 */
export function tidyCellDates(text: string): string {
  return text.replace(
    /(?<![\p{Nd}.])(\p{Nd}{2})( ?\. ?| )(\p{Nd}{2})( ?\. ?| )(\p{Nd}{4})(?![\p{Nd}.])/gu,
    (date: string, day: string, first: string, month: string, second: string, year: string) =>
      first.includes('.') || second.includes('.') ? `${day}.${month}.${year}` : date,
  );
}

/**
 * A cell holding only the serial-number heading of a Hindi table, read with its dots lost or
 * turned to commas (क्रसं, क्र सं) written as क्र.सं. OCR drops dots that small; the heading is
 * common enough, and alone in its cell, to be told apart.
 */
export function tidySerialHeading(text: string): string {
  return /^क्र\s*[.,।]?\s*सं\s*[.,।]?$/u.test(text.trim()) ? 'क्र.सं.' : text;
}

/** Digits only, with Devanagari digits as ASCII ones (६ → 6). */
const digitsOf = (text: string): string =>
  text.replace(/[०-९]/gu, (digit) => String(digit.charCodeAt(0) - 0x0966)).replace(/\D/gu, '');

/**
 * A cell both OCR models read as the same single number (a serial number, a year), in the
 * English model's form, or null. Two models agreeing on its digits is trusted even when each is
 * unsure of so short a reading on its own.
 */
export function agreedCellNumber(hindi: string, english: string): string | null {
  const h = hindi.trim();
  const e = english.trim();
  if (!NUMBER_WORD.test(h) || !NUMBER_WORD.test(e)) return null;
  return digitsOf(h) === digitsOf(e) ? e : null;
}
