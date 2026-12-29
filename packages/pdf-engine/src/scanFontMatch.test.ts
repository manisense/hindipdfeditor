import { expect, it } from 'vitest';

import { inkColor, inkColumns, inkMap, likeness, shrunk, trimmedInk, wordSpans } from './scanFontMatch';

/** Pixels from a picture of `#` (ink) and `.` (paper). */
function pixels(rows: string[]) {
  const rgba = new Uint8ClampedArray(rows.length * rows[0].length * 4).fill(255);
  [...rows.join('')].forEach((mark, p) => rgba.fill(mark === '#' ? 20 : 235, p * 4, p * 4 + 3));
  const letters = Uint8Array.from(rows.join(''), (mark) => (mark === '#' ? 1 : 0));
  return inkMap(rgba, rows[0].length, rows.length, letters);
}

it('takes paper from between the letters, not from the page around their band', () => {
  // Two letters (30) on a mid-grey band (130) that ends inside a wide black page (0).
  const luma = [0, 0, 0, 0, 0, 0, 130, 30, 130, 80, 130, 0];
  const rgba = new Uint8ClampedArray(luma.flatMap((value) => [value, value, value, 255]));
  const map = inkMap(rgba, 12, 1, Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0]));
  expect(map.data[7]).toBe(1);
  expect(map.data[9]).toBeCloseTo(0.5, 5);
  expect(map.data[0]).toBe(0);
});

it('carries a line on to the end of a word its box cut, not into the next one', () => {
  const map = pixels(['##.##.##......###', '##.##.##......###']);
  expect(inkColumns(map, 3, 7, 10)).toEqual([0, 8]);
});

it('trims to the ink and says where it was', () => {
  const ink = trimmedInk(pixels(['......', '..##..', '..#...', '......']));
  expect(ink).toMatchObject({ x: 2, y: 1, width: 2, height: 2 });
  expect(trimmedInk(pixels(['....', '....']))).toBeNull();
});

it('cuts a line into words at its widest gaps', () => {
  const map = pixels(['#.#....##.#...#.#']);
  expect(wordSpans(map, 3)).toEqual([[0, 3], [7, 11], [14, 17]]);
  expect(wordSpans(map, 9)).toBeNull();
});

it('averages pixels when made smaller', () => {
  const map = pixels(['##..', '##..', '#...', '....']);
  expect([...shrunk(map, 2).data]).toEqual([1, 0, 0.25, 0]);
  expect(shrunk(map, 1)).toBe(map);
});

it('finds the same picture alike and another unlike', () => {
  const bar = pixels(['.#....', '.#....', '.#....', '.#....']);
  const other = pixels(['....#.', '....#.', '....#.', '....#.']);
  expect(likeness(bar, bar)).toBeCloseTo(1, 5);
  expect(likeness(bar, other)).toBeLessThan(0);
});

it('reads the colour of smeared red text from its most vivid pixels', () => {
  const colors = [[200, 20, 30], [150, 40, 50], [145, 45, 50], [235, 235, 235]];
  const rgba = new Uint8ClampedArray(colors.flatMap((color) => [...color, 255]));
  expect(inkColor(rgba, { data: Float32Array.from([1, 1, 1, 0]), width: 4, height: 1 })).toBe('#c8141e');
});
