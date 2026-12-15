# 0031 — The history panel reverts one change at a time

Date: 15 December 2026. Status: accepted.

## Context

Undo only steps back through changes in order. To take back one edit made several changes ago, everything after it had to be undone too and redone by hand. People asked for a list of their changes, with the page and time, where any one of them can be taken back.

The store already keeps a snapshot of the document before each change (up to 25). It does not record what each change was.

## Decision

The list is derived from the snapshots rather than from a separate log. A step is the difference between one snapshot and the next (or the live document), compared edit by edit by id; typing after a change belongs to it. Its label comes from the most telling edit it touched: text first, then images, then whiteouts and highlights. The checkpoint records the time it was taken, in a WeakMap keyed by the snapshot, so nothing changes shape in the store.

Reverting a step works on the live document: edits it added are removed, edits it removed or changed are put back as they were, and detected lines it replaced can be tapped again. Later changes are kept unless they touched an edit the step touched. Those are reverted with it, and the panel says how many before the click. A revert is itself a checkpointed change, so Undo takes it back, and the panel lists it as "Reverted: …".

## Rejected

- An action log written by every editor action: each of the many places that change the document would have to describe itself, and a missed one would make the log disagree with the document. The snapshots cannot disagree.
- Reverting a step by rolling back to its snapshot and replaying the later ones: the later steps are differences against states that no longer exist, so replaying them is the same edit-by-edit work, with more ways to go wrong.

## Limits

Page changes (turning, deleting, inserting pages) reset the edit history, as before, so the list starts after the last one. Only the latest 25 changes are kept.
