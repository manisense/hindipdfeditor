/**
 * Decides whether a page pointer gesture should only dismiss the active text editor.
 * Capturing this at pointer-down time preserves the intent across the browser's later
 * focusout/blur events, which run before the corresponding click.
 */
export function shouldDismissFocusedEdit(
  focusedEditId: string | null,
  targetEditId: string | null,
): boolean {
  return focusedEditId !== null && targetEditId !== focusedEditId;
}

/** Returns true when a page gesture originated on an existing editable text overlay. */
export function pointerTargetsEditableText(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-edit-id]') !== null;
}

/**
 * What a tap on the page does. A tap on another line or text box while one is being edited
 * switches to it in one click, as in a word processor; a tap on empty page only ends editing, so
 * it does not also start a new text box; a tap inside the edited line is left to the text field.
 *
 * @param focusedEditId Edit being edited when the tap is handled (blur may already have cleared it).
 * @param dismissOnly Whether the gesture began while an edit was open (see shouldDismissFocusedEdit).
 * @param hitEditId Text edit under the tap, if any.
 * @param hitsLine Whether an editable detected line is under the tap.
 */
export function tapIntent({
  focusedEditId,
  dismissOnly,
  hitEditId,
  hitsLine,
}: {
  focusedEditId: string | null;
  dismissOnly: boolean;
  hitEditId: string | null;
  hitsLine: boolean;
}): 'ignore' | 'dismiss' | 'open' {
  if (focusedEditId !== null && hitEditId === focusedEditId) return 'ignore';
  const editing = dismissOnly || focusedEditId !== null;
  if (editing && hitEditId === null && !hitsLine) return 'dismiss';
  return 'open';
}
