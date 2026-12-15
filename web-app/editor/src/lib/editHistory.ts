/**
 * The edit history as a list of changes, and reverting one of them on its own. The store keeps a
 * snapshot of the document before each change (its undo history); a step is the difference
 * between one snapshot and the next (or the live document). Typing after a change belongs to it.
 */
import type { DocumentState, Edit, OcrLine } from '@hindipdfeditor/pdf-engine/model';

/** One edit as it was before a step and after it; a missing side means added or removed. */
export type EditChange = { pageIndex: number; id: string; before?: Edit; after?: Edit };

export type StepKind =
  | 'reverted'
  | 'editedLine'
  | 'addedText'
  | 'changedText'
  | 'movedText'
  | 'deletedText'
  | 'addedWhiteout'
  | 'addedHighlight'
  | 'removedMark'
  | 'changedMark'
  | 'addedImage'
  | 'addedSignature'
  | 'movedImage'
  | 'removedImage';

export type HistoryStep = {
  /** Index of the snapshot that starts the step in the store's history. */
  index: number;
  kind: StepKind;
  /** Text to show with the step (the line's or the edit's text), possibly empty. */
  text: string;
  /** For a revert, what the reverted step did. */
  revertedKind?: StepKind;
  /** Zero-based page of the step's main change. */
  pageIndex: number;
  /** Edit to show for the step: the main edit after it, or null when it was removed. */
  editId: string | null;
  changes: EditChange[];
  /** Detected lines the step took off the page (replaced lines), per page. */
  removedLines: { pageIndex: number; lines: OcrLine[] }[];
};

/** Snapshots taken just before a revert, with the step that was reverted. */
const reverts = new WeakMap<DocumentState, HistoryStep>();

/**
 * Records that the change starting at `snapshot` reverts `step`, so the history names it so.
 *
 * @param snapshot The document as it was just before the revert (the checkpoint it took).
 */
export function noteRevert(snapshot: DocumentState, step: HistoryStep): void {
  reverts.set(snapshot, step);
}

const PLACEMENT_KEYS = new Set(['xPt', 'yPt', 'widthPt', 'original']);

function changesBetween(before: DocumentState, after: DocumentState): EditChange[] {
  const changes: EditChange[] = [];
  after.pages.forEach((page, pageIndex) => {
    const old = new Map((before.pages[pageIndex]?.edits ?? []).map((edit) => [edit.id, edit]));
    for (const edit of page.edits) {
      const previous = old.get(edit.id);
      old.delete(edit.id);
      if (previous !== edit) changes.push({ pageIndex, id: edit.id, before: previous, after: edit });
    }
    for (const [id, previous] of old) changes.push({ pageIndex, id, before: previous });
  });
  return changes;
}

function removedLinesBetween(before: DocumentState, after: DocumentState): HistoryStep['removedLines'] {
  return after.pages.flatMap((page, pageIndex) => {
    const kept = new Set(page.ocrLines.map((line) => line.id));
    const lines = (before.pages[pageIndex]?.ocrLines ?? []).filter((line) => !kept.has(line.id));
    return lines.length > 0 ? [{ pageIndex, lines }] : [];
  });
}

function onlyPlacementChanged(before: Edit, after: Edit): boolean {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  let moved = false;
  for (const key of keys) {
    const a = (before as Record<string, unknown>)[key];
    const b = (after as Record<string, unknown>)[key];
    if (a === b) continue;
    if (!PLACEMENT_KEYS.has(key)) return false;
    if (key !== 'original') moved = true;
  }
  return moved;
}

/** What a step did, judged from its most telling change: text first, then images, then marks. */
function describe(changes: EditChange[]): Pick<HistoryStep, 'kind' | 'text' | 'pageIndex' | 'editId'> {
  const rank = (change: EditChange) => {
    const type = (change.after ?? change.before)!.type;
    return type === 'text' ? 0 : type === 'image' ? 1 : 2;
  };
  const main = [...changes].sort((a, b) => rank(a) - rank(b))[0];
  const edit = (main.after ?? main.before)!;
  const at = { pageIndex: main.pageIndex, editId: main.after ? main.id : null };
  if (edit.type === 'text') {
    const text = edit.text;
    if (!main.before) return { ...at, kind: edit.maskId ? 'editedLine' : 'addedText', text: edit.original?.text ?? text };
    if (!main.after) return { ...at, kind: 'deletedText', text };
    return { ...at, kind: onlyPlacementChanged(main.before, main.after) ? 'movedText' : 'changedText', text };
  }
  if (edit.type === 'image') {
    if (!main.before) return { ...at, kind: edit.signature ? 'addedSignature' : 'addedImage', text: '' };
    if (!main.after) return { ...at, kind: 'removedImage', text: '' };
    return { ...at, kind: 'movedImage', text: '' };
  }
  if (!main.before) return { ...at, kind: edit.kind === 'highlight' ? 'addedHighlight' : 'addedWhiteout', text: '' };
  if (!main.after) return { ...at, kind: 'removedMark', text: '' };
  return { ...at, kind: 'changedMark', text: '' };
}

/**
 * The changes in the history, oldest first. Steps that changed no edit (a change that was then
 * abandoned) are left out.
 *
 * @param history Snapshots taken before each change, oldest first.
 * @param current The live document.
 */
export function historySteps(history: readonly DocumentState[], current: DocumentState): HistoryStep[] {
  const steps: HistoryStep[] = [];
  history.forEach((before, index) => {
    const after = history[index + 1] ?? current;
    if (before.pages.length !== after.pages.length) return;
    const changes = changesBetween(before, after);
    if (changes.length === 0) return;
    const reverted = reverts.get(before);
    const described = describe(changes);
    steps.push({
      index,
      changes,
      removedLines: removedLinesBetween(before, after),
      ...described,
      ...(reverted ? { kind: 'reverted', revertedKind: reverted.kind, text: reverted.text } : {}),
    });
  });
  return steps;
}

/**
 * The steps reverting `step` takes with it: itself and every later step that changed one of the
 * same edits (or one changed by such a step), oldest first.
 */
export function stepsRevertedWith(steps: readonly HistoryStep[], step: HistoryStep): HistoryStep[] {
  const ids = new Set(step.changes.map((change) => change.id));
  const taken = [step];
  for (const later of steps.filter((s) => s.index > step.index)) {
    if (!later.changes.some((change) => ids.has(change.id))) continue;
    taken.push(later);
    for (const change of later.changes) ids.add(change.id);
  }
  return taken;
}

/**
 * The live document with `steps` undone and every other change kept: edits they added are
 * removed, edits they removed or changed are put back as they were, and lines they replaced
 * can be tapped again.
 *
 * @param steps Steps to undo, as from {@link stepsRevertedWith}.
 */
export function revertSteps(current: DocumentState, steps: readonly HistoryStep[]): DocumentState {
  const pages = current.pages.map((page) => ({ ...page, edits: [...page.edits], ocrLines: [...page.ocrLines] }));
  for (const step of [...steps].sort((a, b) => b.index - a.index)) {
    for (const change of step.changes) {
      const page = pages[change.pageIndex];
      if (!page) continue;
      const at = page.edits.findIndex((edit) => edit.id === change.id);
      if (!change.before) {
        if (at >= 0) page.edits.splice(at, 1);
      } else if (at >= 0) {
        page.edits[at] = change.before;
      } else {
        page.edits.push(change.before);
      }
    }
    for (const { pageIndex, lines } of step.removedLines) {
      const page = pages[pageIndex];
      if (!page) continue;
      const present = new Set(page.ocrLines.map((line) => line.id));
      page.ocrLines.push(...lines.filter((line) => !present.has(line.id)));
    }
  }
  return { ...current, pages };
}
