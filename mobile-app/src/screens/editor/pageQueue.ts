import { isPageRendered, pageKey, type DocumentState, type PageState } from '../../state/editStore';

/** What is known about finding text on a page; absent means it has not started. */
export type TextStatus = 'running' | 'done' | 'failed';

/** The page on screen (0-based `current`), then the next one, so moving on is instant. */
function pagesToPrepare(doc: DocumentState, current: number): PageState[] {
  return [doc.pages[current], doc.pages[current + 1]].filter((page) => page !== undefined);
}

/** The next page to render, or null. `failed` holds the `pageKey`s that could not be. */
export function nextPageToRender(
  doc: DocumentState,
  current: number,
  failed: ReadonlySet<string>,
): PageState | null {
  return (
    pagesToPrepare(doc, current).find(
      (page) => !isPageRendered(page) && !failed.has(pageKey(page)),
    ) ?? null
  );
}

/**
 * The next page to look for text on, or null. Skips added pages, pages with an old or unknown
 * font (their text can't be replaced line by line) and pages already tried (`status`, by
 * `pageKey`).
 */
export function nextPageToRead(
  doc: DocumentState,
  current: number,
  status: ReadonlyMap<string, TextStatus>,
): PageState | null {
  return (
    pagesToPrepare(doc, current).find(
      (page) =>
        isPageRendered(page) &&
        !page.isBlank &&
        !status.has(pageKey(page)) &&
        !doc.legacyFontWarnings.some((warning) => warning.page === page.pageIndex),
    ) ?? null
  );
}
