import { createEditStore, type DocumentState } from '../../state/editStore';
import {
  changeCounts,
  changedSummary,
  createEditSession,
  defaultEditedName,
  editsSnapshot,
  hasUnsavedEdits,
  isUntouchedReplacement,
  movedOnPage,
  pageAfterHistoryStep,
} from './editorDocument';

function makeDocument(pageCount = 2): DocumentState {
  return {
    sourceUri: 'file:///fake/source.pdf',
    pageCount,
    pages: Array.from({ length: pageCount }, (_, pageIndex) => ({
      pageIndex,
      widthPt: 595,
      heightPt: 842,
      backgroundImageUri: `file:///fake/page-${pageIndex}.jpg`,
      imagePxWidth: 1190,
      imagePxHeight: 1684,
      edits: [],
      ocrLines: [],
    })),
    legacyFontWarnings: [],
  };
}

function makeStore() {
  let n = 0;
  const store = createEditStore(() => `id-${++n}`);
  store.getState().loadDocument(makeDocument());
  return store;
}

const TEXT = {
  xPt: 10,
  yPt: 20,
  fontSizePt: 14,
  text: 'नमस्ते',
  color: '#000000',
  fontFamily: 'NotoSansDevanagari' as const,
};

describe('hasUnsavedEdits', () => {
  it('is false right after load and after OCR results arrive', () => {
    const store = makeStore();
    const saved = editsSnapshot(store.getState().document!);
    store.getState().setOcrLines(0, []);
    expect(hasUnsavedEdits(saved, store.getState().document!)).toBe(false);
  });

  it('is true once an edit is added, and false again after undoing it', () => {
    const store = makeStore();
    const saved = editsSnapshot(store.getState().document!);
    store.getState().checkpoint();
    store.getState().addTextEdit(0, TEXT);
    expect(hasUnsavedEdits(saved, store.getState().document!)).toBe(true);
    store.getState().undo();
    expect(hasUnsavedEdits(saved, store.getState().document!)).toBe(false);
  });

  it('is false after a save snapshot and true after a later text change', () => {
    const store = makeStore();
    const edit = store.getState().addTextEdit(1, TEXT);
    const saved = editsSnapshot(store.getState().document!);
    expect(hasUnsavedEdits(saved, store.getState().document!)).toBe(false);
    store.getState().updateTextEdit(1, edit.id, { text: 'नया' });
    expect(hasUnsavedEdits(saved, store.getState().document!)).toBe(true);
  });

  it('is true when a page was inserted', () => {
    const store = makeStore();
    const saved = editsSnapshot(store.getState().document!);
    const page = store.getState().document!.pages[0];
    store.getState().insertPage(1, { ...page, edits: [], isBlank: true });
    expect(hasUnsavedEdits(saved, store.getState().document!)).toBe(true);
  });
});

describe('changeCounts', () => {
  it('counts filled text boxes and unreplaced covers, and pages with edits', () => {
    const store = makeStore();
    const s = store.getState();
    const mask = s.addMaskEdit(0, { xPt: 0, yPt: 0, wPt: 10, hPt: 10, color: '#ffffff' });
    s.addTextEdit(0, { ...TEXT, replacement: { maskId: mask.id } });
    s.addTextEdit(0, { ...TEXT, text: '  ' });
    s.addMaskEdit(1, { xPt: 0, yPt: 0, wPt: 10, hPt: 10, color: '#ffffff' });
    expect(changeCounts(store.getState().document!)).toEqual({ lines: 2, pages: 2 });
  });

  it('counts a replacement whose text was emptied once, through its cover', () => {
    const store = makeStore();
    const s = store.getState();
    const mask = s.addMaskEdit(0, { xPt: 0, yPt: 0, wPt: 10, hPt: 10, color: '#ffffff' });
    s.addTextEdit(0, { ...TEXT, text: '', replacement: { maskId: mask.id } });
    expect(changeCounts(store.getState().document!)).toEqual({ lines: 1, pages: 1 });
  });

  it('is zero for an untouched document', () => {
    expect(changeCounts(makeStore().getState().document!)).toEqual({ lines: 0, pages: 0 });
  });
});

describe('file names', () => {
  it('suggests <name>-edited without the extension', () => {
    expect(defaultEditedName('प्रमाण पत्र.PDF')).toBe('प्रमाण पत्र-edited');
    expect(defaultEditedName('.pdf')).toBe('document-edited');
  });
});

describe('line sheet sessions', () => {
  it('reopening an earlier line takes its own undo step, so undo keeps later lines', () => {
    const store = makeStore();
    const s = () => store.getState();
    const session = createEditSession(() => s().checkpoint());

    s().checkpoint();
    const a = s().addTextEdit(0, TEXT);
    session.start(true);
    session.beforeChange();
    s().updateTextEdit(0, a.id, { text: 'A1' });

    s().checkpoint();
    const b = s().addTextEdit(0, { ...TEXT, yPt: 200 });
    session.start(true);
    session.beforeChange();
    s().updateTextEdit(0, b.id, { text: 'B1' });

    session.start(false);
    session.beforeChange();
    s().updateTextEdit(0, a.id, { text: 'A2' });
    session.beforeChange();
    s().updateTextEdit(0, a.id, { color: '#C6303E' });

    s().undo();
    const texts = s()
      .document!.pages[0].edits.map((e) => (e.type === 'text' ? [e.text, e.color] : null))
      .filter(Boolean);
    expect(texts).toEqual([
      ['A1', '#000000'],
      ['B1', '#000000'],
    ]);
  });

  it('takes no checkpoint when a reopened line is not changed', () => {
    const checkpoint = jest.fn();
    const session = createEditSession(checkpoint);
    session.start(false);
    expect(checkpoint).not.toHaveBeenCalled();
    session.beforeChange();
    session.beforeChange();
    expect(checkpoint).toHaveBeenCalledTimes(1);
  });
});

describe('isUntouchedReplacement', () => {
  const ocrLine = { id: 'l1', text: 'मूल पंक्ति', xPt: 0, yPt: 0, wPt: 10, hPt: 10 };
  const created = {
    ...TEXT,
    type: 'text' as const,
    id: 't',
    page: 0,
    text: 'मूल पंक्ति',
    replacement: { maskId: 'm', ocrLine },
  };

  it('is true for an unchanged replacement and false after a text or style change', () => {
    expect(isUntouchedReplacement(created, created)).toBe(true);
    expect(isUntouchedReplacement(created, { ...created, text: 'नई पंक्ति' })).toBe(false);
    expect(isUntouchedReplacement(created, { ...created, fontWeight: 'bold' })).toBe(false);
  });

  it('is false for added text with no original line', () => {
    const added = { ...created, replacement: undefined };
    expect(isUntouchedReplacement(added, added)).toBe(false);
  });
});

describe('pageAfterHistoryStep', () => {
  const blank = {
    widthPt: 595,
    heightPt: 842,
    backgroundImageUri: 'file:///fake/blank.png',
    imagePxWidth: 1785,
    imagePxHeight: 2526,
    edits: [],
    ocrLines: [],
    isBlank: true,
  };
  /** Runs `step` and returns the page to show, starting from page `current`. */
  const shown = (store: ReturnType<typeof makeStore>, step: 'undo' | 'redo', current: number) => {
    const before = store.getState().document!;
    store.getState()[step]();
    return pageAfterHistoryStep(before, store.getState().document!, current);
  };

  it('leaves a page that undo removes, and returns to it on redo', () => {
    const store = makeStore();
    store.getState().checkpoint();
    store.getState().insertPage(2, blank);
    expect(shown(store, 'undo', 2)).toBe(1);
    expect(shown(store, 'redo', 0)).toBe(2);
  });

  it('goes to the page whose edit was undone', () => {
    const store = makeStore();
    store.getState().checkpoint();
    store.getState().addTextEdit(1, TEXT);
    expect(shown(store, 'undo', 0)).toBe(1);
  });
});

describe('changedSummary', () => {
  const en = (english: string) => english;
  const hi = (_: string, hindi: string) => hindi;

  it('uses the singular for one line and one page', () => {
    expect(changedSummary({ lines: 1, pages: 1 }, en)).toBe('1 line changed on 1 page');
    expect(changedSummary({ lines: 3, pages: 2 }, en)).toBe('3 lines changed on 2 pages');
    expect(changedSummary({ lines: 1, pages: 1 }, hi)).toBe('1 पृष्ठ पर 1 पंक्ति बदली');
    expect(changedSummary({ lines: 3, pages: 2 }, hi)).toBe('2 पृष्ठों पर 3 पंक्तियाँ बदलीं');
    expect(changedSummary({ lines: 0, pages: 0 }, en)).toBe('No lines changed');
  });
});

describe('movedOnPage', () => {
  const page = { widthPt: 595, heightPt: 842 };
  const edit = { ...TEXT, type: 'text' as const, id: 'a', page: 0 };

  it('moves by the given points and stops at the page edges', () => {
    expect(movedOnPage(edit, page, 2, -2)).toEqual({ xPt: 12, yPt: 18 });
    expect(movedOnPage(edit, page, -50, -50)).toEqual({ xPt: 0, yPt: 0 });
    expect(movedOnPage(edit, page, 9999, 9999)).toEqual({ xPt: 583, yPt: 828 });
  });

  it('counts as a change, so Done keeps a line that was only moved', () => {
    const line = { id: 'l', text: TEXT.text, xPt: 0, yPt: 0, wPt: 5, hPt: 5 };
    const created = { ...edit, replacement: { maskId: 'm', ocrLine: line } };
    expect(isUntouchedReplacement(created, created)).toBe(true);
    expect(isUntouchedReplacement(created, { ...created, xPt: 12 })).toBe(false);
  });
});
