import { toAsciiDigits } from './pageJump';

/** Why a typed page list can't be used; `null` problem means it can. */
export type PageList =
  | { pages: number[]; problem: null }
  | { pages: null; problem: 'empty' | 'unreadable' | 'outside' | 'backwards' };

/**
 * Reads a page list such as `1-3, 5, 8-10`. Commas or spaces separate parts, `-` or `–` marks a
 * range, and Hindi digits count too. A page named twice is kept once, where it first appears.
 *
 * @param text What was typed; page numbers are 1-based.
 * @param count Pages in the document.
 * @returns Zero-based page indices in the order typed.
 */
export function pagesFromList(text: string, count: number): PageList {
  const parts = toAsciiDigits(text)
    .replace(/\s*[-–—]\s*/gu, '-')
    .split(/[\s,،;]+/u)
    .filter(Boolean);
  if (parts.length === 0) return { pages: null, problem: 'empty' };
  const pages = new Set<number>();
  for (const part of parts) {
    const match = /^(\d+)(?:-(\d+))?$/u.exec(part);
    if (!match) return { pages: null, problem: 'unreadable' };
    const from = Number(match[1]);
    const to = Number(match[2] ?? match[1]);
    if (from < 1 || to < 1 || from > count || to > count) return { pages: null, problem: 'outside' };
    if (from > to) return { pages: null, problem: 'backwards' };
    for (let page = from; page <= to; page++) pages.add(page - 1);
  }
  return { pages: [...pages], problem: null };
}
