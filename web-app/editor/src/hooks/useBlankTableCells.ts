import { useEffect, useState } from 'react';

import { blankTableCells } from '@hindipdfeditor/pdf-engine/pageTables';
import { getPdfBytes } from '@hindipdfeditor/pdf-engine/pdfToImages';
import type { PtBox } from '@hindipdfeditor/pdf-engine/pdfImageRects';

/** Blank cells found per page of each loaded PDF; a new PDF (another file, pages moved) starts afresh. */
const found = new WeakMap<Uint8Array, Map<number, Promise<PtBox[]>>>();

/** A number per loaded PDF, so state can tell one PDF from the next. */
const ids = new WeakMap<Uint8Array, number>();
let nextId = 1;
function idOf(bytes: Uint8Array): number {
  let id = ids.get(bytes);
  if (id === undefined) {
    id = nextId++;
    ids.set(bytes, id);
  }
  return id;
}

function cellsOf(bytes: Uint8Array, pageIndex: number): Promise<PtBox[]> {
  const pages = found.get(bytes) ?? new Map<number, Promise<PtBox[]>>();
  found.set(bytes, pages);
  let cells = pages.get(pageIndex);
  if (!cells) {
    // A page whose tables cannot be read has no cells to offer; editing goes on as before.
    cells = blankTableCells(bytes, pageIndex).catch(() => []);
    pages.set(pageIndex, cells);
  }
  return cells;
}

/**
 * The blank cells of a page's ruled tables in the loaded PDF (see `blankTableCells`), found once
 * per page.
 *
 * @param pageIndex Zero-based page number in the loaded PDF, or undefined for none.
 * @returns The cells in pt, or an empty list until they are found.
 */
export function useBlankTableCells(pageIndex: number | undefined): PtBox[] {
  const [state, setState] = useState<{ key: string; cells: PtBox[] }>({ key: '', cells: [] });
  // No PDF, or an empty one, has no tables to look for.
  const loaded = getPdfBytes();
  const bytes = loaded && loaded.byteLength > 0 ? loaded : undefined;
  const key = bytes && pageIndex !== undefined ? `${idOf(bytes)}:${pageIndex}` : '';
  useEffect(() => {
    if (!bytes || pageIndex === undefined) return;
    let live = true;
    void cellsOf(bytes, pageIndex).then((cells) => {
      if (live) setState({ key, cells });
    });
    return () => {
      live = false;
    };
  }, [bytes, pageIndex, key]);
  return state.key === key ? state.cells : [];
}
