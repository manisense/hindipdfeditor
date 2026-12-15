/**
 * Which characters an embedded TrueType font can actually draw. PDF producers subset fonts to the
 * glyphs a document uses but often keep cmap entries for the rest, pointing at empty glyphs: drawn
 * as is, a typed letter outside the subset would come out blank. Only characters whose glyph has an
 * outline (or that are spaces) count, so a browser falls back to another face for the rest.
 */
import { parseTableDirectory, type TableRecord } from './ttfMetrics';

export type FontCoverage = {
  /** Unicode code points the font draws, ascending. */
  codePoints: number[];
  /** OS/2 usWeightClass (400 regular, 700 bold); 400 when the font has no OS/2 table. */
  weightClass: number;
  italic: boolean;
};

/** Spaces have no outline but are drawn correctly as an advance. */
const SPACES = new Set([0x20, 0xa0, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x202f, 0x205f, 0x3000]);

/** Reads a cmap subtable (formats 4 and 12) into code point → glyph id. */
function readSubtable(view: DataView, at: number, out: Map<number, number>): boolean {
  const format = view.getUint16(at);
  if (format === 4) {
    const segCountX2 = view.getUint16(at + 6);
    const ends = at + 14;
    const starts = ends + segCountX2 + 2;
    const deltas = starts + segCountX2;
    const rangeOffsets = deltas + segCountX2;
    for (let i = 0; i < segCountX2; i += 2) {
      const end = view.getUint16(ends + i);
      const start = view.getUint16(starts + i);
      const delta = view.getInt16(deltas + i);
      const rangeOffset = view.getUint16(rangeOffsets + i);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let gid: number;
        if (rangeOffset === 0) gid = (c + delta) & 0xffff;
        else {
          const glyphAt = rangeOffsets + i + rangeOffset + 2 * (c - start);
          const raw = view.getUint16(glyphAt);
          gid = raw === 0 ? 0 : (raw + delta) & 0xffff;
        }
        if (gid !== 0) out.set(c, gid);
      }
    }
    return true;
  }
  if (format === 12) {
    const groups = view.getUint32(at + 12);
    for (let i = 0; i < groups; i++) {
      const g = at + 16 + i * 12;
      const start = view.getUint32(g);
      const end = view.getUint32(g + 4);
      const first = view.getUint32(g + 8);
      for (let c = start; c <= end; c++) if (first + c - start !== 0) out.set(c, first + c - start);
    }
    return true;
  }
  return false;
}

/** Unicode cmap of the font: the (3,10), (3,1) or (0,x) subtable, whichever comes first in that order. */
function unicodeCmap(view: DataView, cmap: TableRecord): Map<number, number> {
  const count = view.getUint16(cmap.offset + 2);
  const subtables: { platform: number; encoding: number; at: number }[] = [];
  for (let i = 0; i < count; i++) {
    const rec = cmap.offset + 4 + i * 8;
    subtables.push({ platform: view.getUint16(rec), encoding: view.getUint16(rec + 2), at: cmap.offset + view.getUint32(rec + 4) });
  }
  const rank = (s: { platform: number; encoding: number }) =>
    s.platform === 3 && s.encoding === 10 ? 0 : s.platform === 3 && s.encoding === 1 ? 1 : s.platform === 0 ? 2 : 9;
  const map = new Map<number, number>();
  for (const subtable of subtables.filter((s) => rank(s) < 9).sort((a, b) => rank(a) - rank(b))) {
    if (readSubtable(view, subtable.at, map)) return map;
  }
  return map;
}

/**
 * The characters a TrueType (`glyf`) font draws, with its weight and slant, or null when the font
 * cannot be used for editing: not TrueType outlines, no Unicode cmap, or a licence (OS/2 fsType)
 * that forbids it. Restricted fonts and "preview & print" fonts may not be used to edit text; only
 * installable (0) and editable (bit 3) embedding allow it.
 *
 * @param bytes sfnt font program, as embedded in a PDF `FontFile2` stream.
 */
export function fontCoverage(bytes: Uint8Array): FontCoverage | null {
  let tables: Map<string, TableRecord>;
  try {
    tables = parseTableDirectory(bytes);
  } catch {
    return null;
  }
  const cmap = tables.get('cmap');
  const head = tables.get('head');
  const loca = tables.get('loca');
  const glyf = tables.get('glyf');
  if (!cmap || !head || !loca || !glyf) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    const os2 = tables.get('OS/2');
    const fsType = os2 ? view.getUint16(os2.offset + 8) : 0;
    const editable = (fsType & 0x000e) === 0 || (fsType & 0x0008) !== 0;
    if (!editable) return null;
    const longLoca = view.getInt16(head.offset + 50) === 1;
    const glyphLength = (gid: number) => {
      const at = (i: number) =>
        longLoca ? view.getUint32(loca.offset + i * 4) : view.getUint16(loca.offset + i * 2) * 2;
      const entries = loca.length / (longLoca ? 4 : 2);
      return gid + 1 < entries ? at(gid + 1) - at(gid) : 0;
    };
    const codePoints = [...unicodeCmap(view, cmap)]
      .filter(([codePoint, gid]) => SPACES.has(codePoint) || glyphLength(gid) > 0)
      .map(([codePoint]) => codePoint)
      .sort((a, b) => a - b);
    if (codePoints.length === 0) return null;
    const weightClass = os2 ? view.getUint16(os2.offset + 4) || 400 : 400;
    const italic = ((os2 ? view.getUint16(os2.offset + 62) : 0) & 1) !== 0 || (view.getUint16(head.offset + 44) & 2) !== 0;
    return { codePoints, weightClass, italic };
  } catch {
    return null;
  }
}

/**
 * A CSS `unicode-range` value listing `codePoints` as runs.
 *
 * @param codePoints Unicode code points, ascending.
 */
export function unicodeRange(codePoints: readonly number[]): string {
  const runs: string[] = [];
  let i = 0;
  while (i < codePoints.length) {
    let j = i;
    while (j + 1 < codePoints.length && codePoints[j + 1] === codePoints[j] + 1) j++;
    const hex = (n: number) => n.toString(16).toUpperCase();
    runs.push(i === j ? `U+${hex(codePoints[i])}` : `U+${hex(codePoints[i])}-${hex(codePoints[j])}`);
    i = j + 1;
  }
  return runs.join(', ');
}
