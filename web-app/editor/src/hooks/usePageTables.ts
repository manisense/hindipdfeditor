import { useEffect, useState } from 'react';

import { pageTables } from '@hindipdfeditor/pdf-engine/pageTables';
import { getPdfBytes } from '@hindipdfeditor/pdf-engine/pdfToImages';
import type { DetectedTable } from '@hindipdfeditor/pdf-engine/tableDetect';

/** Tables found per page of each loaded PDF; a new PDF (another file, pages moved) starts afresh. */
const found = new WeakMap<Uint8Array, Map<number, Promise<DetectedTable[]>>>();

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

function tablesOf(bytes: Uint8Array, pageIndex: number): Promise<DetectedTable[]> {
  const pages = found.get(bytes) ?? new Map<number, Promise<DetectedTable[]>>();
  found.set(bytes, pages);
  let tables = pages.get(pageIndex);
  if (!tables) {
    // A page whose tables cannot be read has none to offer; editing goes on as before.
    tables = pageTables(bytes, pageIndex).catch(() => []);
    pages.set(pageIndex, tables);
  }
  return tables;
}

/**
 * The ruled tables of a page of the loaded PDF (see `pageTables`), found once per page.
 *
 * @param pageIndex Zero-based page number in the loaded PDF, or undefined for none.
 * @returns The tables in pt, or an empty list until they are found.
 */
export function usePageTables(pageIndex: number | undefined): DetectedTable[] {
  const [state, setState] = useState<{ key: string; tables: DetectedTable[] }>({ key: '', tables: [] });
  // No PDF, or an empty one, has no tables to look for.
  const loaded = getPdfBytes();
  const bytes = loaded && loaded.byteLength > 0 ? loaded : undefined;
  const key = bytes && pageIndex !== undefined ? `${idOf(bytes)}:${pageIndex}` : '';
  useEffect(() => {
    if (!bytes || pageIndex === undefined) return;
    let live = true;
    void tablesOf(bytes, pageIndex).then((tables) => {
      if (live) setState({ key, tables });
    });
    return () => {
      live = false;
    };
  }, [bytes, pageIndex, key]);
  return state.key === key ? state.tables : [];
}
