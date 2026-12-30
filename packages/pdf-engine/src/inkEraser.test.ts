import { describe, expect, it } from "vitest";

import { eraseInkKeepingLines, isLightOnDark, lettersOfLine } from "./inkEraser";

function region(width: number, height: number) {
  const rgba = new Uint8ClampedArray(width * height * 4).fill(245);
  const paint = (x: number, y: number, value: number) => {
    const o = (y * width + x) * 4;
    rgba[o] = rgba[o + 1] = rgba[o + 2] = value;
  };
  const at = (x: number, y: number) => rgba[(y * width + x) * 4];
  return { rgba, paint, at };
}

it("removes glyph ink but keeps a table border and a cell divider", () => {
  const width = 200;
  const height = 30;
  const { rgba, paint, at } = region(width, height);
  for (let x = 0; x < width; x++) paint(x, 2, 20); // top border
  for (let y = 0; y < height; y++) paint(150, y, 20); // vertical divider
  for (let y = 10; y < 20; y++) for (let x = 40; x < 46; x++) paint(x, y, 30); // a letter
  paint(39, 15, 170); // anti-aliased edge of the letter

  const { paper } = eraseInkKeepingLines(rgba, width, height);

  expect(paper).toEqual([245, 245, 245]);
  expect(at(100, 2)).toBe(20);
  expect(at(150, 15)).toBe(20);
  expect(at(42, 15)).toBe(245);
  expect(at(39, 15)).toBe(245);
});

it("handles an empty region", () => {
  expect(eraseInkKeepingLines(new Uint8ClampedArray(0), 0, 0).paper).toEqual([255, 255, 255]);
});

it("erases a Devanagari headline with letters hanging from it", () => {
  const width = 200;
  const height = 40;
  const { rgba, paint, at } = region(width, height);
  for (let x = 20; x < 160; x++) paint(x, 10, 20); // headline (शिरोरेखा), 140 px long
  // Letter bodies under the headline: about half its length, as measured on a real scan (43–59 %).
  for (let x = 20; x < 160; x += 4) for (let y = 11; y < 30; y++) { paint(x, y, 20); paint(x + 1, y, 20); }
  for (let x = 0; x < width; x++) paint(x, 37, 20); // a table border below, with paper above it

  eraseInkKeepingLines(rgba, width, height);

  expect(at(90, 10)).toBe(245);
  expect(at(44, 20)).toBe(245);
  expect(at(100, 37)).toBe(20);
});

describe("erasing only the edited line's ink on a tightly set scan", () => {
  // Three lines 28 px apart. Lines: headline at the top of each, letter bodies hanging from it.
  //   above: headline y=10, bodies 10..28   own (band 38..56): headline y=40, bodies 40..56
  //   below: headline y=66, bodies 66..84
  const width = 200;
  const height = 92;
  const band = { topPx: 38, bottomPx: 56, lineHeightPx: 18 };
  function page() {
    const r = region(width, height);
    const line = (top: number, bottom: number) => {
      for (let x = 20; x < 170; x++) r.paint(x, top, 20);
      for (let x = 20; x < 170; x += 6) for (let y = top; y <= bottom; y++) { r.paint(x, y, 20); r.paint(x + 1, y, 20); }
    };
    line(10, 28);
    line(40, 56);
    line(66, 84);
    return r;
  }

  it("keeps the line above's hanging matra and halant, erases the edited line and its reph", () => {
    const { rgba, paint, at } = page();
    for (let y = 29; y <= 35; y++) { paint(50, y, 20); paint(51, y, 20); } // ू hanging from the line above
    for (let y = 30; y <= 31; y++) for (let x = 110; x < 114; x++) paint(x, y, 20); // detached halant under it
    for (let y = 35; y <= 37; y++) for (let x = 80; x < 86; x++) paint(x, y, 20); // reph on the edited line

    eraseInkKeepingLines(rgba, width, height, band);

    expect(at(26, 20)).toBe(20); // above line body
    expect(at(50, 34)).toBe(20); // its ू, reaching into the edited line's area
    expect(at(111, 31)).toBe(20); // its halant
    expect(at(100, 40)).toBe(245); // edited headline
    expect(at(26, 50)).toBe(245); // edited body
    expect(at(82, 36)).toBe(245); // edited reph
    expect(at(26, 70)).toBe(20); // below line
  });

  it("cuts a stroke joining two lines at the gap between them", () => {
    const { rgba, paint, at } = page();
    for (let y = 29; y <= 39; y++) { paint(140, y, 20); paint(141, y, 20); } // ू touching the headline below

    eraseInkKeepingLines(rgba, width, height, band);

    expect(at(26, 20)).toBe(20);
    expect(at(140, 31)).toBe(20);
    expect(at(26, 50)).toBe(245);
  });

  it("keeps a hanging matra of the line above that reaches into the edited line's box", () => {
    const { rgba, paint, at } = page();
    for (let y = 29; y <= 42; y++) { paint(53, y, 20); paint(54, y, 20); } // between two letters, below their headline
    for (const x of [52, 55]) for (let y = 40; y <= 42; y++) paint(x, y, 245); // a break in the headline around it

    eraseInkKeepingLines(rgba, width, height, band);

    expect(at(53, 41)).toBe(20);
    expect(at(26, 50)).toBe(245);
  });

  it("keeps a comma of the line above that has nothing above it", () => {
    const { rgba, paint, at } = page();
    for (let y = 27; y <= 33; y++) for (let x = 168; x < 171; x++) paint(x, y, 20); // 2 px after the last letter
    for (let x = 170; x < 190; x++) paint(x, 40, 20); // the edited line runs on further, under it
    for (let y = 40; y <= 56; y++) { paint(176, y, 20); paint(177, y, 20); }

    eraseInkKeepingLines(rgba, width, height, band);

    expect(at(169, 31)).toBe(20);
  });

  it("flattens faint noise left around the erased letters, but not next to kept ink", () => {
    const { rgba, paint, at } = page();
    for (let x = 22; x < 26; x++) paint(x, 59, 232); // faint JPEG ringing 3 px under the erased letters
    for (let y = 29; y <= 35; y++) { paint(50, y, 20); paint(51, y, 20); } // ू of the line above
    paint(52, 33, 232); // its faint edge

    eraseInkKeepingLines(rgba, width, height, band);

    expect(at(24, 59)).toBe(245);
    expect(at(52, 33)).toBe(232);
  });

  it("flattens faint shading up to a third of a line around the erased letters", () => {
    const { rgba, paint, at } = page();
    for (let x = 30; x < 60; x++) paint(x, 62, 240); // 6 px under the edited line, faint
    paint(185, 50, 240); // paper texture well past the line's end

    eraseInkKeepingLines(rgba, width, height, band);

    expect(at(40, 62)).toBe(245);
    expect(at(185, 50)).toBe(240);
  });

  it("never paints over the kept ink, even inside the halo of erased ink", () => {
    const { rgba, paint, at } = page();
    for (let y = 29; y <= 38; y++) { paint(50, y, 20); paint(51, y, 20); } // ू ending 1 px above the headline below

    eraseInkKeepingLines(rgba, width, height, band);

    expect(at(50, 38)).toBe(20);
  });
});

it("lets a watermark behind the text run on through the erased letters", () => {
  const width = 200;
  const height = 30;
  const { rgba, paint, at } = region(width, height);
  for (let y = 0; y < height; y++) for (let x = 90; x < 200; x++) paint(x, y, 225); // pale watermark
  for (let y = 10; y < 20; y++) for (let x = 140; x < 146; x++) paint(x, y, 30); // a letter on it

  eraseInkKeepingLines(rgba, width, height);

  expect(Math.abs(at(142, 15) - 225)).toBeLessThanOrEqual(3);
  expect(at(20, 15)).toBe(245);
});

it("erases white letters from a dark band", () => {
  const { rgba, paint, at } = region(120, 30);
  for (let y = 0; y < 30; y++) for (let x = 0; x < 120; x++) paint(x, y, 60);
  for (let y = 10; y < 20; y++) for (let x = 40; x < 46; x++) paint(x, y, 250);

  const { paper } = eraseInkKeepingLines(rgba, 120, 30, { topPx: 9, bottomPx: 21, lineHeightPx: 12 });

  expect(paper).toEqual([60, 60, 60]);
  expect(at(42, 15)).toBe(60);
});

it("tells heavy white letters from their band, and dark letters on grey from white ones", () => {
  const box = { x0: 0, x1: 100, y0: 10, y1: 20 };
  const white = region(100, 30);
  const dark = region(100, 30);
  for (let y = 0; y < 30; y++) {
    for (let x = 0; x < 100; x++) {
      const letter = y >= 10 && y < 20 && x % 10 < 6; // more letter than band
      white.paint(x, y, letter ? 250 : 80);
      dark.paint(x, y, letter ? 20 : 160);
    }
  }
  expect(isLightOnDark(white.rgba, 100, 30, box)).toBe(true);
  expect(isLightOnDark(dark.rgba, 100, 30, box)).toBe(false);
});

it("counts a colon as the line's own, and an underline as none of its letters", () => {
  const width = 120;
  const { rgba, paint } = region(width, 40);
  for (let y = 12; y < 24; y++) for (const x of [20, 21, 28, 29]) paint(x, y, 20);
  for (const y of [15, 16, 22, 23]) for (const x of [34, 35]) paint(x, y, 20); // the colon
  for (let x = 10; x < 110; x++) paint(x, 28, 20); // the underline
  const letters = lettersOfLine(rgba, width, 40, { topPx: 11, bottomPx: 25, lineHeightPx: 14 });
  expect(letters[22 * width + 34]).toBe(1);
  expect(letters[15 * width + 20]).toBe(1);
  expect(letters[28 * width + 60]).toBe(0);
});

it("erases a headline with only a few thin stems, and keeps an underline", () => {
  const width = 120;
  const { rgba, paint, at } = region(width, 40);
  for (let x = 20; x < 90; x++) paint(x, 12, 20); // headline
  for (const x of [30, 48, 66, 84]) for (let y = 13; y < 24; y++) paint(x, y, 20); // its stems
  for (let x = 20; x < 90; x++) paint(x, 28, 20); // underline
  eraseInkKeepingLines(rgba, width, 40, { topPx: 11, bottomPx: 25, lineHeightPx: 14 });
  expect(at(40, 12)).toBe(245);
  expect(at(40, 28)).toBe(20);
});

it("fills a shaded table cell with its own shade, not the paper past its border", () => {
  const [width, height] = [90, 60];
  const { rgba, paint, at } = region(width, height);
  for (let y = 21; y < height; y++) for (let x = 0; x < width; x++) paint(x, y, 215); // the shaded row
  for (let x = 0; x < width; x++) for (const y of [19, 20]) paint(x, y, 20); // its top border
  for (let y = 25; y < 41; y++) for (let x = 20; x < 70; x += 8) for (const k of [0, 1, 2]) paint(x + k, y, 20); // letters
  eraseInkKeepingLines(rgba, width, height, { topPx: 25, bottomPx: 41, lineHeightPx: 16 });
  for (let y = 22; y < 44; y++) for (let x = 18; x < 74; x++) expect(Math.abs(at(x, y) - 215)).toBeLessThan(4);
  expect(at(40, 20)).toBe(20);
  expect(at(40, 15)).toBe(245);
});

it("keeps a border that crosses a region too narrow for a long run", () => {
  const { rgba, paint, at } = region(36, 60);
  for (let x = 0; x < 36; x++) paint(x, 14, 20); // border
  for (let y = 20; y < 44; y++) for (const x of [14, 15, 16]) paint(x, y, 20); // a "1"
  eraseInkKeepingLines(rgba, 36, 60, { topPx: 20, bottomPx: 44, lineHeightPx: 24 });
  expect(at(18, 14)).toBe(20);
  expect(at(15, 30)).toBe(245);
});

it("keeps a rule that steps between two rows once a sloping page is levelled", () => {
  const [width, height] = [160, 60];
  const paintAll = (levelledPage: boolean) => {
    const { rgba, paint, at } = region(width, height);
    for (let x = 0; x < width; x++) paint(x, x % 60 < 30 ? 13 : 14, 20);
    for (let y = 20; y < 44; y++) for (let x = 20; x < 140; x += 12) for (const k of [0, 1, 2]) paint(x + k, y, 20);
    eraseInkKeepingLines(rgba, width, height, { topPx: 20, bottomPx: 44, lineHeightPx: 24, levelled: levelledPage });
    return Array.from({ length: width }, (_, x) => at(x, x % 60 < 30 ? 13 : 14));
  };
  expect(paintAll(true).every((value) => value === 20)).toBe(true);
});

it("keeps an underline that the letters stand on", () => {
  const width = 160;
  const { rgba, paint, at } = region(width, 50);
  for (let y = 14; y < 27; y++) for (let x = 20; x < 140; x += 8) for (const k of [0, 1, 2, 3]) paint(x + k, y, 20); // bold letters
  for (let x = 20; x < 140; x++) for (const y of [28, 29]) paint(x, y, 20); // underline
  for (let x = 20; x < 140; x++) paint(x, 30, 150); // its soft edge
  for (const x of [60, 61, 62]) for (let y = 26; y < 31; y++) paint(x, y, 20); // a descender through both
  eraseInkKeepingLines(rgba, width, 50, { topPx: 14, bottomPx: 29, lineHeightPx: 16 });
  expect(at(100, 28)).toBe(20);
  expect(at(21, 20)).toBe(245);
  expect(at(61, 28)).toBe(20);
  expect(at(61, 30)).toBe(150);
});
