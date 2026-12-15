import { describe, expect, it } from 'vitest';

import { pointerTargetsEditableText, shouldDismissFocusedEdit, tapIntent } from './editPointerIntent';

describe('shouldDismissFocusedEdit', () => {
  it('keeps a pointer gesture on the active editor interactive', () => {
    expect(shouldDismissFocusedEdit('edit-a', 'edit-a')).toBe(false);
  });

  it('makes a click on a different editor dismiss-only', () => {
    expect(shouldDismissFocusedEdit('edit-a', 'edit-b')).toBe(true);
  });

  it('makes a click on the page dismiss-only while an editor is active', () => {
    expect(shouldDismissFocusedEdit('edit-a', null)).toBe(true);
  });

  it('allows a fresh page gesture when no editor is active', () => {
    expect(shouldDismissFocusedEdit(null, null)).toBe(false);
    expect(shouldDismissFocusedEdit(null, 'edit-b')).toBe(false);
  });
});

describe('pointerTargetsEditableText', () => {
  it('recognizes an editable overlay and its descendants', () => {
    const textarea = document.createElement('textarea');
    textarea.dataset.editId = 'edit-a';
    const child = document.createElement('span');
    textarea.append(child);

    expect(pointerTargetsEditableText(textarea)).toBe(true);
    expect(pointerTargetsEditableText(child)).toBe(true);
  });

  it('rejects page targets and missing targets', () => {
    expect(pointerTargetsEditableText(document.createElement('div'))).toBe(false);
    expect(pointerTargetsEditableText(null)).toBe(false);
  });
});

describe('tapIntent', () => {
  it('opens a line when nothing is being edited', () => {
    expect(tapIntent({ focusedEditId: null, dismissOnly: false, hitEditId: null, hitsLine: true })).toBe('open');
    expect(tapIntent({ focusedEditId: null, dismissOnly: false, hitEditId: 'b', hitsLine: false })).toBe('open');
  });

  it('switches straight to another line while one is being edited, in one click', () => {
    expect(tapIntent({ focusedEditId: 'a', dismissOnly: true, hitEditId: null, hitsLine: true })).toBe('open');
    expect(tapIntent({ focusedEditId: 'a', dismissOnly: true, hitEditId: 'b', hitsLine: false })).toBe('open');
    // blur may already have cleared the focused edit; the gesture flag still says one was open.
    expect(tapIntent({ focusedEditId: null, dismissOnly: true, hitEditId: null, hitsLine: true })).toBe('open');
  });

  it('only exits editing on a click on empty page, so it does not start a new text box', () => {
    expect(tapIntent({ focusedEditId: 'a', dismissOnly: true, hitEditId: null, hitsLine: false })).toBe('dismiss');
    expect(tapIntent({ focusedEditId: null, dismissOnly: true, hitEditId: null, hitsLine: false })).toBe('dismiss');
  });

  it('ignores a click inside the line being edited', () => {
    expect(tapIntent({ focusedEditId: 'a', dismissOnly: false, hitEditId: 'a', hitsLine: false })).toBe('ignore');
  });

  it('lets an empty-page click through when nothing is being edited', () => {
    expect(tapIntent({ focusedEditId: null, dismissOnly: false, hitEditId: null, hitsLine: false })).toBe('open');
  });
});
