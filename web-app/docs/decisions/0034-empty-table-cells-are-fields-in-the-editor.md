# 0034 — Empty table cells are fields in the editor

## Decision

When a page has ruled tables, the editor offers their empty cells as fields to type into, the way a fillable form offers its boxes. This is on by default in the Edit and Add text modes; nothing has to be switched on.

- Tables come from the lines a digital page draws, or, on a scan, from lines found in its image (`pageTables`, shared with PDF to Word). They are found once per page of the loaded PDF, apart from text detection.
- A cell is offered when it is blank on the page render (next to no ink more than 3 pt inside its borders), at least 14 × 8 pt and at most 80 pt tall (taller boxes are for photos or signatures). Blankness is judged from the picture, not from detected lines: OCR misses short marks such as "1." and runs one line across a table row, so cells holding text looked empty. Tables aligned by space alone are not offered.
- Empty cells get a faint brand tint. A tap in one opens a text box inside its left border, its letters centred on the cell's height, sized to the cell (at most 12 pt) and wrapping at the cell's width. Once text is typed the cell loses its tint; an emptied box is removed and the cell is offered again.
- A line's tap area reaches past its box, so a tap in the empty cell under a heading row opens the cell, not the heading. Only a tap on the line's own box opens the line.
- Cells that already hold text keep the usual tap-to-edit on their lines.

## Why

Forms and tender annexures are often printed tables with blank cells, not PDF form fields, so Fill PDF form cannot fill them, and placing text by hand in the editor needed Add text mode and careful positioning. The text typed is an ordinary text edit, so export, undo and drafts need nothing new.

## Rejected

- Adding real PDF form fields to the cells: the export would change the file's structure, and Hindi field appearances need the browser-drawn path Fill PDF form already uses.
- Turning filled cells into fields too: their text is already editable as lines.
