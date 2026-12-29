# 0039: Scanned pages become real Word pages

Date: 29 December 2026

## Context

A 17-page scanned purchase order (English, stamped and signed on every page) converted badly. Each page sits in a drawn frame, and the frame was read as a table, so a whole page landed in one table cell with its line breaks lost. Logos, drawings, stamps and signatures were missing, nothing was bold or coloured, table cells lost text, and stamps left words like लाना in the middle of English.

## Decision

All of this runs in the browser, on the page's pixels and Tesseract's output.

- **Page frames** (`pageFrames.ts`): a full-width cell at least 30 % of the page tall is the page body, not a cell. It becomes flowing text. Rows above and below stay a table only if they hold one.
- **Pictures** (`scanGraphics.ts`): ink that is neither text nor a ruled line is gathered into pictures. Stamps and signatures (mostly coloured, small) float behind the text with the paper made clear. Text gets its colour, and is bold where its strokes are clearly thicker than the page's usual ones.
- **Cells** (`cellRows.ts`): each row of ink in a cell is found and read on its own, so an address keeps its lines. Blank cells are not read. Shaded cells keep their shade.
- **Missed rows**: ink of a line's height that the page's OCR passed over is read again on its own.
- **English pages**: when the English model is sure of the page and the Hindi model found next to nothing, only the English reading counts.
- **Layered scans**: office scanners store a page as one picture with one-colour masks over it. Masks no longer stop such a page from being treated as a scan.
- **Wide gaps**: a row is split where a gap is wider than two line heights, so a label and its value are two lines. A piece is judged as part of its row: one well-read Hindi word shows that a row with handwriting on it is print.
- **Cells that read as nothing**: a piece of a cell with no reading of its own keeps the page's reading, if that is sure and no wider than the piece.
- **Bullets**: signs such as « © * at a line's start are misread bullets only when two or more lines on the page have them.

## Checked

On page 1 of 13 scanned files (12 Hindi government scans and our notice), against the code before this change. Share of the true words or numbers found:

| | Before | After |
|---|---|---|
| Hindi words | 91.4 % | 92.7 % |
| English words | 75.4 % | 92.4 % |
| Numbers | 80.7 % | 83.6 % |
| Reading order | 75.4 % | 79.1 % |

No file lost words or numbers. Reading order fell on one file (85.0 to 82.5 %).

## Known limits

- Text under a stamp or signature can still be misread.
- Scanned text is set in the default Word font: the original typeface is not recognised.
- A letterhead or footer repeated on each page is page text, not a Word header or footer.

## Rejected

- Keeping each scanned page as a picture with hidden text: it looks right but cannot be edited, which is why people convert to Word.
- Rendering pages larger for OCR: page 8 read no better at 216 than at 144 dots per inch, and it is slower.
