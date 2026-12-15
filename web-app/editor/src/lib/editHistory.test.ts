import { describe, expect, it } from 'vitest';

import type { DocumentState, OcrLine } from '@hindipdfeditor/pdf-engine/model';
import { createEditStore } from '../state/editStore';
import { historySteps, revertSteps, stepsRevertedWith } from './editHistory';

const line: OcrLine = { id: 'l1', text: 'Regional Head Quarter', xPt: 50, yPt: 100, wPt: 200, hPt: 14, confidence: 1, source: 'embedded' };

function setup() {
  let n = 0;
  const store = createEditStore(() => `e${++n}`);
  const page = (pageIndex: number) => ({
    pageIndex,
    widthPt: 600,
    heightPt: 800,
    backgroundImageUri: '',
    imagePxWidth: 1200,
    imagePxHeight: 1600,
    edits: [],
    ocrLines: pageIndex === 0 ? [line] : [],
  });
  const document: DocumentState = { id: 'd', sourceName: 'a.pdf', pageCount: 2, pages: [page(0), page(1)], legacyFontWarnings: [] };
  store.getState().loadDocument(document);
  return store;
}

const text = { fontSizePt: 12, color: '#000', fontFamily: 'Caladea' };

/** Replaces line l1 on page 0 as the editor does: a mask, a text edit, the line taken off the page. */
function replaceLine(store: ReturnType<typeof setup>) {
  const s = store.getState();
  s.checkpoint();
  const mask = s.addMaskEdit(0, { xPt: 50, yPt: 98, wPt: 200, hPt: 18, color: '#fff', kind: 'replace' });
  const edit = s.addTextEdit(0, { ...text, xPt: 50, yPt: 100, text: 'Regional Head Quarter', maskId: mask.id, original: { text: line.text, xPt: 50, wPt: 200, editXPt: 50, fontSizePt: 12 } });
  s.setOcrLines(0, []);
  // Typing after the change belongs to it.
  s.updateTextEdit(0, edit.id, { text: 'Regional Office' });
  return { mask, edit };
}

function addText(store: ReturnType<typeof setup>, page: number, value: string) {
  const s = store.getState();
  s.checkpoint();
  return s.addTextEdit(page, { ...text, xPt: 10, yPt: 10, text: value });
}

describe('history steps', () => {
  it('lists each change with what it did and where', () => {
    const store = setup();
    const { edit } = replaceLine(store);
    addText(store, 1, 'Signed');
    store.getState().checkpoint();
    store.getState().updateTextEdit(0, edit.id, { xPt: 80, yPt: 140, original: undefined });
    store.getState().checkpoint();
    store.getState().addMaskEdit(1, { xPt: 0, yPt: 0, wPt: 10, hPt: 10, color: '#ff0', kind: 'highlight' });

    const { history, document } = store.getState();
    const steps = historySteps(history, document!);
    expect(steps.map((s) => [s.kind, s.text, s.pageIndex])).toEqual([
      ['editedLine', 'Regional Head Quarter', 0],
      ['addedText', 'Signed', 1],
      ['movedText', 'Regional Office', 0],
      ['addedHighlight', '', 1],
    ]);
    expect(steps[0].editId).toBe(edit.id);
    expect(steps[0].removedLines).toEqual([{ pageIndex: 0, lines: [line] }]);
  });

  it('leaves out a change that changed nothing', () => {
    const store = setup();
    store.getState().checkpoint();
    addText(store, 0, 'A');
    const { history, document } = store.getState();
    expect(historySteps(history, document!).map((s) => s.index)).toEqual([1]);
  });

  it('names a deletion and a restyle', () => {
    const store = setup();
    const added = addText(store, 0, 'A');
    store.getState().checkpoint();
    store.getState().updateTextEdit(0, added.id, { color: '#f00' });
    store.getState().checkpoint();
    store.getState().removeEdit(0, added.id);
    const { history, document } = store.getState();
    const steps = historySteps(history, document!);
    expect(steps.map((s) => s.kind)).toEqual(['addedText', 'changedText', 'deletedText']);
    expect(steps[2].editId).toBeNull();
  });
});

describe('reverting one change', () => {
  it('undoes only that change and keeps later ones', () => {
    const store = setup();
    replaceLine(store);
    const later = addText(store, 1, 'Signed');
    const { history, document } = store.getState();
    const steps = historySteps(history, document!);

    const reverted = revertSteps(document!, stepsRevertedWith(steps, steps[0]));
    expect(reverted.pages[0].edits).toEqual([]);
    expect(reverted.pages[0].ocrLines).toEqual([line]);
    expect(reverted.pages[1].edits.map((e) => e.id)).toEqual([later.id]);
  });

  it('takes later changes to the same edit with it', () => {
    const store = setup();
    const { edit } = replaceLine(store);
    addText(store, 1, 'Signed');
    store.getState().checkpoint();
    store.getState().updateTextEdit(0, edit.id, { xPt: 80 });
    const { history, document } = store.getState();
    const steps = historySteps(history, document!);

    const taken = stepsRevertedWith(steps, steps[0]);
    expect(taken.map((s) => s.kind)).toEqual(['editedLine', 'movedText']);
    const reverted = revertSteps(document!, taken);
    expect(reverted.pages[0].edits).toEqual([]);
    expect(reverted.pages[1].edits).toHaveLength(1);
  });

  it('puts back a deleted edit and an earlier style', () => {
    const store = setup();
    const a = addText(store, 0, 'A');
    const b = addText(store, 0, 'B');
    store.getState().checkpoint();
    store.getState().updateTextEdit(0, b.id, { color: '#f00' });
    store.getState().checkpoint();
    store.getState().removeEdit(0, a.id);
    const { history, document } = store.getState();
    const steps = historySteps(history, document!);

    const restyle = steps.find((s) => s.kind === 'changedText')!;
    expect(stepsRevertedWith(steps, restyle)).toHaveLength(1);
    const unstyled = revertSteps(document!, [restyle]);
    expect(unstyled.pages[0].edits.map((e) => [e.id, e.type === 'text' && e.color])).toEqual([[b.id, '#000']]);

    const deletion = steps.find((s) => s.kind === 'deletedText')!;
    expect(revertSteps(document!, [deletion]).pages[0].edits.map((e) => e.id).sort()).toEqual([a.id, b.id].sort());
  });
});

it('names a revert after the change it reverted', async () => {
  const { noteRevert } = await import('./editHistory');
  const store = setup();
  replaceLine(store);
  const { history, document } = store.getState();
  const [step] = historySteps(history, document!);
  store.getState().checkpoint();
  noteRevert(document!, step);
  const reverted = revertSteps(document!, [step]);
  const next = createEditStore();
  next.setState({ document: reverted, history: [...store.getState().history] });
  const steps = historySteps(next.getState().history, reverted);
  expect(steps.at(-1)).toMatchObject({ kind: 'reverted', revertedKind: 'editedLine', text: 'Regional Head Quarter' });
});
