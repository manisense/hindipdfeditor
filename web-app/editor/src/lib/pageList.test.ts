import { describe, expect, it } from 'vitest';

import { pagesFromList } from './pageList';

describe('pagesFromList', () => {
  it('reads single pages and ranges, in the order typed', () => {
    expect(pagesFromList('1-3, 5, 8-10', 12).pages).toEqual([0, 1, 2, 4, 7, 8, 9]);
    expect(pagesFromList('5 1 – 2', 12).pages).toEqual([4, 0, 1]);
    expect(pagesFromList('२-३', 12).pages).toEqual([1, 2]);
  });

  it('keeps a page named twice once', () => {
    expect(pagesFromList('1-3, 2', 12).pages).toEqual([0, 1, 2]);
  });

  it('says what is wrong with a list it cannot use', () => {
    expect(pagesFromList(' , ', 12).problem).toBe('empty');
    expect(pagesFromList('one', 12).problem).toBe('unreadable');
    expect(pagesFromList('4-', 12).problem).toBe('unreadable');
    expect(pagesFromList('10-13', 12).problem).toBe('outside');
    expect(pagesFromList('0', 12).problem).toBe('outside');
    expect(pagesFromList('5-2', 12).problem).toBe('backwards');
  });
});
