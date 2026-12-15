import { expect, it } from 'vitest';

import { floatingPanelPosition } from './floatingPanelPosition';

const viewport = { width: 1400, height: 1000 };
const panel = { width: 600, height: 80 };

it('floats above the line, left-aligned with it', () => {
  expect(floatingPanelPosition({ left: 300, top: 400, bottom: 420 }, panel, viewport, 90, 8)).toEqual({ left: 300, top: 312 });
});

it('goes below the line when the sticky header leaves no room above', () => {
  expect(floatingPanelPosition({ left: 300, top: 150, bottom: 170 }, panel, viewport, 90, 8)).toEqual({ left: 300, top: 178 });
});

it('stays inside the window on the right and the left', () => {
  expect(floatingPanelPosition({ left: 1000, top: 400, bottom: 420 }, panel, viewport, 0, 8).left).toBe(792);
  expect(floatingPanelPosition({ left: -40, top: 400, bottom: 420 }, panel, viewport, 0, 8).left).toBe(8);
});
