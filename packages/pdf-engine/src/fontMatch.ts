import type { EditFontFamily, MatchedFontFamily } from './fontAsset';
import type { FontHint } from './model';

const BOLD = /bold|black|heavy|semibold|demibold|extrabold|ultrabold/i;
const ITALIC = /italic|oblique|slanted/i;
const SERIF_NAMES =
  /times|georgia|cambria|garamond|book ?antiqua|palatino|serif|kokila|aparajita|utsaah|kruti|chanakya|tiro/i;
const SANS_NAMES = /sans|arial|helvetica|calibri|verdana|tahoma|segoe|hind|mukta|mangal|nirmala|poppins/i;

/** Original typefaces with a bundled exact or metric-compatible match. */
const MATCHES: [RegExp, MatchedFontFamily][] = [
  [/^hind/i, 'Hind'],
  [/times|tinos/i, 'Tinos'],
  [/arial(?!.*unicode)|helvetica|arimo|liberation ?sans/i, 'Arimo'],
  [/calibri|carlito/i, 'Carlito'],
  [/cambria|caladea/i, 'Caladea'],
];

/** Common Windows and Office fonts, by their name in lower case without spaces. */
const WORD_FAMILIES = new Map(
  [
    'Times New Roman', 'Arial', 'Arial Narrow', 'Arial Black', 'Calibri', 'Cambria', 'Candara', 'Consolas', 'Constantia',
    'Corbel', 'Courier New', 'Georgia', 'Tahoma', 'Verdana', 'Book Antiqua', 'Bookman Old Style', 'Garamond', 'Century',
    'Century Gothic', 'Palatino Linotype', 'Segoe UI', 'Trebuchet MS', 'Franklin Gothic Medium', 'Gill Sans MT',
    'Lucida Sans', 'Arial Unicode MS', 'Mangal', 'Nirmala UI', 'Kokila', 'Aparajita', 'Utsaah',
  ].map((family) => [family.replace(/ /gu, '').toLowerCase(), family]),
);
/** PDF base names of the standard 14 fonts and their Windows equivalents. */
const BASE_FAMILY_ALIASES = new Map([
  ['times', 'Times New Roman'],
  ['helvetica', 'Arial'],
  ['courier', 'Courier New'],
]);

/**
 * The original font's family as Word names it, when it is a common Windows or Office font.
 *
 * @param bare PDF font name without its subset tag (`TimesNewRomanPS-BoldMT`, `Cambria,Bold`).
 */
function wordFamilyOf(bare: string): string | undefined {
  const key = bare
    .split(/[,-]/u)[0]
    .replace(/(PSMT|PS|MT)$/u, '')
    .replace(/[\s_]/gu, '')
    .toLowerCase();
  return WORD_FAMILIES.get(key) ?? BASE_FAMILY_ALIASES.get(key);
}

/**
 * Describes the original font of a text run so the replacement can match its look.
 *
 * @param name PDF font name, subset tag allowed (e.g. `ABCDEE+Cambria,BoldItalic`).
 * @param genericFamily pdf.js generic family for the font (`serif`, `sans-serif`, ...).
 * @param sheared Whether the run's text matrix is sheared (synthetic italic).
 */
export function fontHintFromPdfFont(
  name: string | undefined,
  genericFamily: string | undefined,
  sheared: boolean,
): FontHint {
  const bare = (name ?? '').replace(/^[A-Z]{6}\+/, '');
  const serif = SANS_NAMES.test(bare)
    ? /serif/i.test(bare) && !/sans/i.test(bare)
    : SERIF_NAMES.test(bare) || genericFamily === 'serif';
  const match = MATCHES.find(([pattern]) => pattern.test(bare))?.[1];
  const family = wordFamilyOf(bare);
  return {
    serif,
    bold: BOLD.test(bare),
    italic: sheared || ITALIC.test(bare),
    ...(match ? { match } : {}),
    ...(family ? { family } : {}),
  };
}

/** Bundled font settings that best match a font hint. */
export function replacementFontFor(hint: FontHint | undefined): {
  fontFamily: EditFontFamily;
  fontWeight: 'normal' | 'bold';
  fontStyle?: 'italic';
} {
  return {
    fontFamily: hint?.match ?? (hint?.serif ? 'NotoSerifDevanagari' : 'NotoSansDevanagari'),
    fontWeight: hint?.bold ? 'bold' : 'normal',
    ...(hint?.italic ? { fontStyle: 'italic' as const } : {}),
  };
}
