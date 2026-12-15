import replacementFonts from '../../../web-app/editor/public/fonts/replacement/manifest.json';
import { cssWeight, type FontWeight } from './fontWeight';
import { engineAssetUrl } from './engineAssets';

/** Bundled Noto families: full Devanagari and Latin coverage. */
export type DevanagariFontFamily = 'NotoSansDevanagari' | 'NotoSerifDevanagari';

/**
 * Families bundled to match a document's original typeface (pinned in
 * `web-app/editor/public/fonts/replacement/manifest.json`): Hind exactly, and metric-compatible substitutes for
 * Times (Tinos), Arial/Helvetica (Arimo), Calibri (Carlito) and Cambria (Caladea).
 */
export type MatchedFontFamily = 'Hind' | 'Tinos' | 'Arimo' | 'Carlito' | 'Caladea';

/**
 * A font embedded in the opened PDF, registered for this session (see ownFontFace.ts). The name
 * carries the bundled family it falls back to, for characters the embedded subset cannot draw and
 * after a reload, when the embedded font is no longer registered.
 */
export type OwnFontFamily = `PdfOwn~${DevanagariFontFamily | MatchedFontFamily}~${string}`;

export type EditFontFamily = DevanagariFontFamily | MatchedFontFamily | OwnFontFamily;

/** The bundled family an embedded-font family falls back to, or null for a bundled family. */
export function ownFontFallback(family: string): DevanagariFontFamily | MatchedFontFamily | null {
  const match = /^PdfOwn~(NotoSansDevanagari|NotoSerifDevanagari|Hind|Tinos|Arimo|Carlito|Caladea)~[0-9a-f-]+$/u.exec(family);
  return match ? (match[1] as DevanagariFontFamily | MatchedFontFamily) : null;
}

const NOTO_PATHS: Record<DevanagariFontFamily, string> = {
  NotoSansDevanagari: 'fonts/NotoSansDevanagari-Variable.ttf',
  NotoSerifDevanagari: 'fonts/NotoSerifDevanagari-Variable.ttf',
};

const SERIF_FAMILIES = new Set<string>(['NotoSerifDevanagari', 'Tinos', 'Caladea']);

/** Whether a family is a serif face (drives the toolbar chip and the Devanagari fallback). */
export function isSerifFamily(family: string): boolean {
  return SERIF_FAMILIES.has(ownFontFallback(family) ?? family);
}

/**
 * Weights a family can be drawn in without the browser faking them (CSS 100–900, ascending). The
 * Noto faces are variable fonts; matched families ship the weights listed in the manifest.
 */
export function availableWeights(family: string): number[] {
  const fallback = ownFontFallback(family);
  if (fallback) return availableWeights(fallback);
  if (family in NOTO_PATHS) return [300, 400, 500, 600, 700];
  const weights = new Set<number>();
  for (const font of replacementFonts) {
    if (font.family !== family || font.style !== 'normal') continue;
    const [low, high = low] = font.weight.split(' ').map(Number);
    for (let weight = low; weight <= high; weight += 100) weights.add(weight);
  }
  return [...weights].sort((a, b) => a - b);
}

/**
 * CSS font stack for a family. Latin-only matched fonts fall back per character to the Noto face
 * of the same style, so Hindi inside a Times line still renders and shapes correctly. A PDF's own
 * embedded font comes first, falling back to its bundled family's stack.
 */
export function cssFontStack(family: string): string {
  const own = ownFontFallback(family);
  if (own) return `'${family}', ${cssFontStack(own)}`;
  const fallback = isSerifFamily(family) ? 'NotoSerifDevanagari' : 'NotoSansDevanagari';
  return family === fallback
    ? `'${family}', system-ui, sans-serif`
    : `'${family}', '${fallback}', system-ui, sans-serif`;
}

/** Registers `@font-face` rules in the document so live editing shapes Devanagari correctly. */
export function ensureFontsLoaded(): void {
  const styleId = 'hindi-pdf-editor-fonts';
  if (document.getElementById(styleId)) return;

  const noto = (Object.entries(NOTO_PATHS) as [DevanagariFontFamily, string][]).map(
    ([family, assetPath]) => `@font-face {
      font-family: '${family}';
      src: url('${engineAssetUrl(assetPath)}') format('truetype');
      font-weight: 100 900;
    }`,
  );
  const matched = replacementFonts.map(
    (font) => `@font-face {
      font-family: '${font.family}';
      src: url('${engineAssetUrl(`fonts/replacement/${font.file}`)}') format('woff2');
      font-style: ${font.style};
      font-weight: ${font.weight};
      unicode-range: ${font.unicodeRange};
    }`,
  );
  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = [...noto, ...matched].join('\n');
  document.head.appendChild(style);
}

const baselineRatioCache = new Map<string, number>();

/**
 * Where the baseline sits inside a `line-height: normal` text box of the given font, as a
 * fraction of the font size (unitless). Measured in the live browser, because line-height
 * metrics differ between platforms; the editor and the export use the same layout rule. The
 * sample decides whether the Devanagari fallback takes part in the line box.
 *
 * @param family Font family.
 * @param fontWeight Toolbar keyword or CSS weight (100–900).
 * @param fontStyle CSS style, or undefined for normal.
 * @param sample Text the box will hold; only its script matters.
 */
export async function baselineOffsetRatio(
  family: string,
  fontWeight: FontWeight,
  fontStyle?: 'italic',
  sample = 'क',
): Promise<number | undefined> {
  const probe = /[ऀ-ॿ]/u.test(sample) ? 'कA' : 'A';
  const key = `${family}|${cssWeight(fontWeight)}|${fontStyle ?? 'normal'}|${probe}`;
  const cached = baselineRatioCache.get(key);
  if (cached !== undefined) return cached;
  if (typeof document === 'undefined') return undefined;
  ensureFontsLoaded();
  const sizePx = 100;
  const weight = cssWeight(fontWeight);
  const stack = cssFontStack(family);
  await document.fonts.load(`${fontStyle ?? 'normal'} ${weight} ${sizePx}px ${stack}`, probe);
  const box = document.createElement('div');
  box.style.cssText = `position:absolute;left:-10000px;top:0;font-family:${stack};font-size:${sizePx}px;font-weight:${weight};font-style:${fontStyle ?? 'normal'};line-height:normal;white-space:pre`;
  const marker = document.createElement('span');
  marker.style.cssText = 'display:inline-block;width:1px;height:0;vertical-align:baseline';
  box.append(probe, marker);
  document.body.appendChild(box);
  try {
    const ratio = (marker.getBoundingClientRect().top - box.getBoundingClientRect().top) / sizePx;
    if (!Number.isFinite(ratio) || ratio <= 0) return undefined;
    baselineRatioCache.set(key, ratio);
    return ratio;
  } finally {
    box.remove();
  }
}

const normalLineHeightCache = new Map<string, number>();

/**
 * Height of a `line-height: normal` line box of the given font, as a fraction of the font size
 * (unitless), measured in the live browser like {@link baselineOffsetRatio}. Used to keep the
 * first baseline in place when an edit switches to an explicit line height.
 */
export async function normalLineHeightRatio(
  family: string,
  fontWeight: FontWeight,
  fontStyle?: 'italic',
  sample = 'क',
): Promise<number | undefined> {
  const probe = /[ऀ-ॿ]/u.test(sample) ? 'कA' : 'A';
  const key = `${family}|${cssWeight(fontWeight)}|${fontStyle ?? 'normal'}|${probe}`;
  const cached = normalLineHeightCache.get(key);
  if (cached !== undefined) return cached;
  if (typeof document === 'undefined') return undefined;
  ensureFontsLoaded();
  const sizePx = 100;
  const weight = cssWeight(fontWeight);
  const stack = cssFontStack(family);
  await document.fonts.load(`${fontStyle ?? 'normal'} ${weight} ${sizePx}px ${stack}`, probe);
  const box = document.createElement('div');
  box.style.cssText = `position:absolute;left:-10000px;top:0;font-family:${stack};font-size:${sizePx}px;font-weight:${weight};font-style:${fontStyle ?? 'normal'};line-height:normal;white-space:pre`;
  box.textContent = probe;
  document.body.appendChild(box);
  try {
    const ratio = box.getBoundingClientRect().height / sizePx;
    if (!Number.isFinite(ratio) || ratio <= 0) return undefined;
    normalLineHeightCache.set(key, ratio);
    return ratio;
  } finally {
    box.remove();
  }
}

/**
 * Width of `text` set in a font, measured with Canvas 2D. The font must already be loaded.
 *
 * @param fontSizePt Font size, in PDF points; the result is in PDF points too.
 */
export function measureTextWidthPt(
  text: string,
  family: string,
  fontWeight: FontWeight,
  fontSizePt: number,
): number {
  if (typeof document === 'undefined') return 0;
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return 0;
  context.font = `${cssWeight(fontWeight)} ${fontSizePt}px ${cssFontStack(family)}`;
  return context.measureText(text).width;
}

/**
 * Loads the faces needed to set `text` in a font, so later measuring and drawing use the real font.
 *
 * @param fontSizePx Any positive size, in px; only the faces matter.
 */
export async function loadFontFor(
  text: string,
  family: string,
  fontWeight: FontWeight,
  fontStyle?: 'italic',
  fontSizePx = 16,
): Promise<void> {
  if (typeof document === 'undefined') return;
  ensureFontsLoaded();
  const weight = cssWeight(fontWeight);
  await document.fonts.load(`${fontStyle ?? 'normal'} ${weight} ${fontSizePx}px ${cssFontStack(family)}`, text);
}
