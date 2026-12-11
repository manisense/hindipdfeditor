/** Where the website serves the engine's fonts, OCR data, dictionary and pdf.js files. */
export const ENGINE_ASSET_BASE_DEFAULT = "/edit/";

let base = ENGINE_ASSET_BASE_DEFAULT;

/** Sets the root URL the engine loads its assets from; the Android host points it at bundled files. */
export function setEngineAssetBase(next: string): void {
  base = next.endsWith("/") ? next : `${next}/`;
}

/** URL of an engine asset; `path` is relative to the asset root, e.g. "fonts/NotoSansDevanagari-Variable.ttf". */
export function engineAssetUrl(path: string): string {
  return base + path.replace(/^\/+/u, "");
}
