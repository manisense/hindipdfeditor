import { describe, expect, it } from 'vitest';

import { inkColor, inkMap, likeness, shrunk, trimmedInk, wordSpans } from './scanFontMatch';

/** Pixels from a picture of `#` (ink) and `.` (paper). */
function pixels(rows: string[]) {
  const rgba = new Uint8ClampedArray(rows.length * rows[0].length * 4).fill(255);
  [...rows.join('')].forEach((mark, p) => rgba.fill(mark === '#' ? 20 : 235, p * 4, p * 4 + 3));
  return inkMap(rgba, rows[0].length, rows.length);
}

describe('inkMap', () => {
  it('leaves out a ruled line under the letters', () => {
    const map = pixels(['....................', '..#..#..............', '..#..#..............', '....................', '.###################', '....................']);
    expect(map.data[1 * 20 + 2]).toBe(1);
    expect(map.data[4 * 20 + 10]).toBe(0);
  });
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
