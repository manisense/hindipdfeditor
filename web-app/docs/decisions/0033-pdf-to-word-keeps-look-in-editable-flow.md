# 0033 — PDF to Word keeps the page's look in editable, flowing text

Date: 16 December 2026. Status: accepted.

## Context

On a typical tender form (a red title, a sky-blue band, green-filled cells, an address block on the right, underlined headings), our Word file lost the colours, the fills and the positions. Sejda's file looked like the PDF. Its .doc (written by Aspose) places about 130 paragraphs at fixed spots on the page, as Word frames, and draws the table lines and fills as about 155 shapes. It has almost no real tables. It looks right but edits badly: typing in a cell does not grow the cell, and rows cannot be added.

The owner asked for the best of both: keep our real, editable Word tables and flowing text, and match the look wherever Sejda does it better.

## Decision

Keep flowing paragraphs and real tables, and carry the look across:

- Text colour, font family (common Office fonts by name), weight, slant, underline (from a drawn line under the text) and true font size. A line that mixes looks becomes several runs. Small raised text (the st of 1st) becomes a superscript in its word.
- Filled rectangles become cell shading. A filled band holding text becomes a one-cell table without borders.
- Short blocks set side by side (an address on the right) become one row of a borderless table, with their lines kept as they are. Columns of running text (an article, every column at least 10 lines) are read one after another, so the text flows across columns and pages.
- Alignment (centred, right, justified), tab stops for pieces of a row set apart, hanging and first-line indents, vertical alignment in cells and page margins taken from the PDF.
- Lines join into a paragraph only when the text wraps (the next line's first word would not have fitted), so address and list lines stay apart.

## Rejected

- Fixed positions like Sejda's: the exact look, at the cost of the reason people convert to Word, which is to edit.
- A mode switch between the two: one good default is easier to trust than a choice most people cannot judge before converting.

## Limits

Lines and fills that are not rectangles (curves, diagonal rules) are not drawn. Radio buttons and tick boxes drawn as pictures or small circles become characters (○ ◉ ☐ ☑) in their line, read from the page render; a currency sign drawn as shapes in a gap of a line is read with English OCR and kept ("Rs.", or ₹ when OCR reads junk before an amount); other small symbols drawn as pictures are dropped. A Word table cannot sit beside text, so text level with a table goes before it (when on its left) or after it (on its right). Text set at an angle stays as it was read.
