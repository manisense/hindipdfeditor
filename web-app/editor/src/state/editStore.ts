import { create } from 'zustand';

import type { DocumentState, Edit, ImageEdit, MaskEdit, OcrLine, PageState, TextEdit } from '@hindipdfeditor/pdf-engine/model';

export type { DocumentState, Edit, FontHint, ImageEdit, MaskEdit, OcrLine, PageState, TextEdit } from '@hindipdfeditor/pdf-engine/model';

type NewTextEditInput = Omit<TextEdit, 'id' | 'type' | 'page'>;
type NewMaskEditInput = Omit<MaskEdit, 'id' | 'type' | 'page'>;
type TextEditFields = Omit<TextEdit, 'id' | 'type' | 'page'>;
type MaskEditFields = Omit<MaskEdit, 'id' | 'type' | 'page'>;
type ImageEditFields = Omit<ImageEdit, 'id' | 'type' | 'page'>;

export type EditStoreState = {
  document: DocumentState | null;
  history: DocumentState[];
  future: DocumentState[];
  checkpoint: () => void;
  undo: () => void;
  redo: () => void;
  loadDocument: (document: DocumentState) => void;
  closeDocument: () => void;
  addTextEdit: (page: number, edit: NewTextEditInput) => TextEdit;
  addMaskEdit: (page: number, edit: NewMaskEditInput) => MaskEdit;
  addImageEdit: (page: number, edit: ImageEditFields) => ImageEdit;
  updateTextEdit: (page: number, id: string, changes: Partial<TextEditFields>) => void;
  updateMaskEdit: (page: number, id: string, changes: Partial<MaskEditFields>) => void;
  updateImageEdit: (page: number, id: string, changes: Partial<ImageEditFields>) => void;
  removeEdit: (page: number, id: string) => void;
  setLegacyFontWarnings: (warnings: DocumentState['legacyFontWarnings']) => void;
  setOcrLines: (page: number, lines: OcrLine[]) => void;
  setPageImage: (page: number, uri: string) => void;
};

const HISTORY_LIMIT = 25;

/** When each history snapshot was taken, in ms since the Unix epoch. */
const checkpointTimes = new WeakMap<DocumentState, number>();

/** When the change that starts at `snapshot` began, in ms since the Unix epoch, if known. */
export function checkpointTime(snapshot: DocumentState): number | undefined {
  return checkpointTimes.get(snapshot);
}

function requirePage(document: DocumentState | null, page: number): PageState {
  const pageState = document?.pages[page];
  if (!pageState) {
    throw new Error(`editStore: no page loaded at index ${page}`);
  }
  return pageState;
}

/**
 * Restores a snapshot's edits, and its detected lines only where that page had already been
 * detected. Detection that finished after the snapshot was taken is kept: restoring the empty
 * list would leave a page marked as detected with nothing to tap. Page images are not part of
 * the history: one rendered after the snapshot is kept.
 */
function restoreSnapshot(current: DocumentState, snapshot: DocumentState): DocumentState {
  return {
    ...snapshot,
    pages: snapshot.pages.map((page, i) => {
      const live = current.pages[i];
      if (!live) return page;
      const ocrLines = page.ocrLines.length === 0 && live.ocrLines.length > 0 ? live.ocrLines : page.ocrLines;
      const backgroundImageUri = page.backgroundImageUri || live.backgroundImageUri;
      return ocrLines === page.ocrLines && backgroundImageUri === page.backgroundImageUri
        ? page
        : { ...page, ocrLines, backgroundImageUri };
    }),
  };
}

function withUpdatedPage(document: DocumentState, page: number, edits: Edit[]): DocumentState {
  return {
    ...document,
    pages: document.pages.map((p, i) => (i === page ? { ...p, edits } : p)),
  };
}

export function createEditStore(generateId: () => string = () => crypto.randomUUID()) {
  return create<EditStoreState>((set, get) => ({
    document: null,
    history: [],
    future: [],

    checkpoint: () => {
      const { document, history } = get();
      if (!document) return;
      checkpointTimes.set(document, Date.now());
      set({ history: [...history, document].slice(-HISTORY_LIMIT), future: [] });
    },

    undo: () => {
      const { document, history, future } = get();
      const snapshot = history[history.length - 1];
      if (!document || !snapshot) return;
      set({
        document: restoreSnapshot(document, snapshot),
        history: history.slice(0, -1),
        future: [document, ...future].slice(0, HISTORY_LIMIT),
      });
    },

    redo: () => {
      const { document, history, future } = get();
      const next = future[0];
      if (!document || !next) return;
      set({
        document: restoreSnapshot(document, next),
        history: [...history, document].slice(-HISTORY_LIMIT),
        future: future.slice(1),
      });
    },

    loadDocument: (document) => set({ document, history: [], future: [] }),

    closeDocument: () => set({ document: null, history: [], future: [] }),

    addTextEdit: (page, edit) => {
      const document = get().document;
      const pageState = requirePage(document, page);
      const newEdit: TextEdit = { ...edit, type: 'text', id: generateId(), page };
      set({ document: withUpdatedPage(document!, page, [...pageState.edits, newEdit]) });
      return newEdit;
    },

    addMaskEdit: (page, edit) => {
      const document = get().document;
      const pageState = requirePage(document, page);
      const newEdit: MaskEdit = { ...edit, type: 'mask', id: generateId(), page };
      set({ document: withUpdatedPage(document!, page, [...pageState.edits, newEdit]) });
      return newEdit;
    },

    addImageEdit: (page, edit) => {
      const document = get().document;
      const pageState = requirePage(document, page);
      const newEdit: ImageEdit = { ...edit, type: 'image', id: generateId(), page };
      set({ document: withUpdatedPage(document!, page, [...pageState.edits, newEdit]) });
      return newEdit;
    },

    updateImageEdit: (page, id, changes) => {
      const document = get().document;
      const pageState = requirePage(document, page);
      const existing = pageState.edits.find((e) => e.id === id);
      if (!existing || existing.type !== 'image') {
        throw new Error(`editStore: no ImageEdit with id ${id} on page ${page}`);
      }
      const edits = pageState.edits.map((e) => (e.id === id ? { ...e, ...changes } : e));
      set({ document: withUpdatedPage(document!, page, edits) });
    },

    updateTextEdit: (page, id, changes) => {
      const document = get().document;
      const pageState = requirePage(document, page);
      const existing = pageState.edits.find((e) => e.id === id);
      if (!existing || existing.type !== 'text') {
        throw new Error(`editStore: no TextEdit with id ${id} on page ${page}`);
      }
      const edits = pageState.edits.map((e) => (e.id === id ? { ...e, ...changes } : e));
      set({ document: withUpdatedPage(document!, page, edits) });
    },

    updateMaskEdit: (page, id, changes) => {
      const document = get().document;
      const pageState = requirePage(document, page);
      const existing = pageState.edits.find((e) => e.id === id);
      if (!existing || existing.type !== 'mask') {
        throw new Error(`editStore: no MaskEdit with id ${id} on page ${page}`);
      }
      const edits = pageState.edits.map((e) => (e.id === id ? { ...e, ...changes } : e));
      set({ document: withUpdatedPage(document!, page, edits) });
    },

    removeEdit: (page, id) => {
      const document = get().document;
      const pageState = requirePage(document, page);
      const edits = pageState.edits.filter((e) => e.id !== id);
      set({ document: withUpdatedPage(document!, page, edits) });
    },

    setLegacyFontWarnings: (warnings) => {
      const document = get().document;
      if (!document) {
        throw new Error('editStore: cannot set legacy font warnings before a document is loaded');
      }
      set({ document: { ...document, legacyFontWarnings: warnings } });
    },

    setOcrLines: (page, lines) => {
      const document = get().document;
      requirePage(document, page);
      set({
        document: {
          ...document!,
          pages: document!.pages.map((p, i) => {
            if (i !== page) return p;
            // Replacements are drawn upright, so a sideways line would come out across it.
            const upright = lines.filter((line) => line.rotation === undefined);
            const next: PageState = { ...p, ocrLines: upright };
            if (upright.length < lines.length) next.sidewaysText = true;
            else delete next.sidewaysText;
            return next;
          }),
        },
      });
    },

    setPageImage: (page, uri) => {
      const document = get().document;
      requirePage(document, page);
      set({
        document: {
          ...document!,
          pages: document!.pages.map((p, i) => (i === page ? { ...p, backgroundImageUri: uri } : p)),
        },
      });
    },
  }));
}

export const useEditStore = createEditStore();
