import { unrenderedPage, type DocumentState } from '../../state/editStore';
import { nextPageToRead, nextPageToRender, type TextStatus } from './pageQueue';

/** Four source pages; those in `rendered` have an image. */
function doc(rendered: number[], legacyPages: number[] = []): DocumentState {
  return {
    sourceUri: 'file:///fake/source.pdf',
    pageCount: 4,
    pages: [0, 1, 2, 3].map((index) => ({
      ...unrenderedPage(index),
      backgroundImageUri: rendered.includes(index) ? `file:///fake/${index}.jpg` : '',
    })),
    legacyFontWarnings: legacyPages.map((page) => ({ page, fontName: 'KrutiDev010' })),
  };
}

describe('nextPageToRender', () => {
  it('takes the page on screen, then the next one, then stops', () => {
    expect(nextPageToRender(doc([0]), 2, new Set())?.pageIndex).toBe(2);
    expect(nextPageToRender(doc([0, 2]), 2, new Set())?.pageIndex).toBe(3);
    expect(nextPageToRender(doc([2, 3]), 2, new Set())).toBeNull();
  });

  it('does not try a failed page again by itself', () => {
    expect(nextPageToRender(doc([]), 3, new Set(['source-3']))).toBeNull();
  });
});

describe('nextPageToRead', () => {
  const none = new Map<string, TextStatus>();

  it('waits for the render and skips pages already tried', () => {
    expect(nextPageToRead(doc([]), 0, none)).toBeNull();
    expect(nextPageToRead(doc([0, 1]), 0, none)?.pageIndex).toBe(0);
    expect(nextPageToRead(doc([0, 1]), 0, new Map([['source-0', 'failed']]))?.pageIndex).toBe(1);
  });

  it('skips pages with an old font', () => {
    expect(nextPageToRead(doc([0], [0]), 0, none)).toBeNull();
  });
});
