import { describe, expect, it } from 'vitest';

import type { OcrLine } from './model';
import { findOcrLineAt, findTapTarget, findTextEditAt } from './ocrHitTest';

function line(id: string, xPt: number, wPt: number): OcrLine {
  return { id, text: id, xPt, yPt: 10, wPt, hPt: 12, source: 'embedded' };
}

describe('OCR hit testing', () => {
  const large = line('large', 10, 90);
  const small = line('small', 104, 8);

  it('prefers the exact small box over a padded nearby large box', () => {
    expect(findOcrLineAt([large, small], 108, 16)?.id).toBe('small');
  });

  it('prefers the exact large box over padding from a nearby small box', () => {
    expect(findOcrLineAt([large, small], 98, 16)?.id).toBe('large');
  });

  it('uses the nearest real edge when a tap needs padding', () => {
    expect(findOcrLineAt([large, small], 101, 16)?.id).toBe('large');
    expect(findOcrLineAt([large, small], 103, 16)?.id).toBe('small');
  });
});

describe('existing-edit hit testing', () => {
  const edits = [
    { id: 'large', text: 'large', xPt: 10, yPt: 10, widthPt: 90, fontSizePt: 10 },
    { id: 'small', text: 'x', xPt: 104, yPt: 10, widthPt: 8, fontSizePt: 10 },
  ];

  it('selects the exact existing edit instead of a neighboring padded edit', () => {
    expect(findTextEditAt(edits, 108, 16)?.id).toBe('small');
    expect(findTextEditAt(edits, 98, 16)?.id).toBe('large');
  });
});

describe('tap target', () => {
  // The heading "Drone (UAV)…" (10 pt) is being edited; its subtitle starts 12.2 pt lower.
  const heading = { id: 'edit-heading', xPt: 54, yPt: 72, fontSizePt: 9.96, widthPt: 488, text: 'Drone (UAV)-based patrolling' };
  const subtitle: OcrLine = { id: 'subtitle', text: 'under different TLM offices', xPt: 120, yPt: 84.2, wPt: 195, hPt: 9.96, source: 'embedded' };

  it('gives a click inside the line below to that line, not to the edit above it', () => {
    expect(findTapTarget([heading], [subtitle], 200, 89)).toEqual({ line: subtitle });
  });

  it('gives a click inside an edit to that edit', () => {
    expect(findTapTarget([heading], [subtitle], 200, 77)).toEqual({ edit: heading });
  });

  it('still snaps a near miss to the closest target', () => {
    expect(findTapTarget([heading], [subtitle], 200, 96)).toEqual({ line: subtitle });
    expect(findTapTarget([heading], [], 200, 70)).toEqual({ edit: heading });
    expect(findTapTarget([], [], 200, 70)).toBeNull();
  });
});

describe('tap target of a text box over several lines', () => {
  // A paragraph edit 12 pt, 14 pt per line, wrapped onto three lines; a detected line sits below it.
  const paragraph = {
    id: 'para',
    xPt: 50,
    yPt: 100,
    fontSizePt: 12,
    widthPt: 200,
    lineHeightPt: 14,
    text: 'Regional Head Quarter, Plot No 54 Opp. Ambe Vidyalaya, Sama Savli Road, Vadodara 390008',
  };
  const below: OcrLine = { id: 'below', text: 'Dear Sir', xPt: 50, yPt: 150, wPt: 60, hPt: 12, source: 'embedded' };

  it('gives a click on its third line to the edit', () => {
    expect(findTapTarget([paragraph], [], 120, 135)).toEqual({ edit: paragraph });
  });

  it('counts typed line breaks', () => {
    const broken = { ...paragraph, widthPt: undefined, lineHeightPt: undefined, text: 'One\nTwo\nThree' };
    expect(findTapTarget([broken], [], 60, 135)).toEqual({ edit: broken });
  });

  it('uses the size measured on screen when there is one', () => {
    const sizeOf = () => ({ wPt: 200, hPt: 28 });
    expect(findTapTarget([paragraph], [], 120, 140, sizeOf)).toBeNull();
    expect(findTapTarget([paragraph], [below], 120, 125, sizeOf)).toEqual({ edit: paragraph });
  });

  it('still gives the line below to that line', () => {
    expect(findTapTarget([paragraph], [below], 70, 155)).toEqual({ line: below });
  });
});
