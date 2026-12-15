import { describe, expect, it } from 'vitest';

import { duplicatePlacement, movedTextBox, resizedTextBox } from './textBoxGeometry';

const page = { widthPt: 600, heightPt: 800 };

describe('moving a text box', () => {
  it('moves by the pointer travel', () => {
    expect(movedTextBox({ xPt: 100, yPt: 200, wPt: 150, hPt: 20 }, 30, -40, page)).toEqual({ xPt: 130, yPt: 160 });
  });

  it('keeps the whole box on the page', () => {
    expect(movedTextBox({ xPt: 100, yPt: 200, wPt: 150, hPt: 20 }, -500, 900, page)).toEqual({ xPt: 0, yPt: 780 });
    expect(movedTextBox({ xPt: 100, yPt: 200, wPt: 150, hPt: 20 }, 900, -900, page)).toEqual({ xPt: 450, yPt: 0 });
  });

  it('pins a box wider than the page to its left edge', () => {
    expect(movedTextBox({ xPt: 10, yPt: 10, wPt: 700, hPt: 20 }, 50, 0, page)).toEqual({ xPt: 0, yPt: 10 });
  });
});

describe('resizing a text box', () => {
  const box = { xPt: 100, wPt: 200, fontSizePt: 12 };

  it('widens and narrows from the right edge', () => {
    expect(resizedTextBox(box, 'right', 50, page)).toEqual({ xPt: 100, widthPt: 250 });
    expect(resizedTextBox(box, 'right', -50, page)).toEqual({ xPt: 100, widthPt: 150 });
  });

  it('moves the left edge and keeps the right edge in place', () => {
    expect(resizedTextBox(box, 'left', 40, page)).toEqual({ xPt: 140, widthPt: 160 });
    expect(resizedTextBox(box, 'left', -40, page)).toEqual({ xPt: 60, widthPt: 240 });
  });

  it('never goes narrower than two em or past the page edges', () => {
    expect(resizedTextBox(box, 'right', -500, page)).toEqual({ xPt: 100, widthPt: 24 });
    expect(resizedTextBox(box, 'left', 500, page)).toEqual({ xPt: 276, widthPt: 24 });
    expect(resizedTextBox(box, 'right', 900, page)).toEqual({ xPt: 100, widthPt: 500 });
    expect(resizedTextBox(box, 'left', -900, page)).toEqual({ xPt: 0, widthPt: 300 });
  });
});

describe('placing a duplicate', () => {
  it('goes just below the original', () => {
    expect(duplicatePlacement({ xPt: 100, yPt: 200, wPt: 150, hPt: 20 }, page)).toEqual({ xPt: 100, yPt: 226 });
  });

  it('goes above when there is no room below', () => {
    expect(duplicatePlacement({ xPt: 100, yPt: 770, wPt: 150, hPt: 20 }, page)).toEqual({ xPt: 100, yPt: 744 });
  });
});
