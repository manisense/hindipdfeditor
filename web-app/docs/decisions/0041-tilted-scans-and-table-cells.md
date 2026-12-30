# 0041: Tilted scans and scanned table cells

Date: 29 December 2026

## Context

Two things were missing from the editing of scans (ADR 0040). Most real scans lie slightly askew: of 13 test files, most tilt by more than 0.2 %, some by about 3 %. Text was matched, erased and drawn as if every line were level, so the size and typeface came out wrong and old ink stayed at the ends of lines. And the cells of a scanned table, which PDF to Word reads one by one (ADR 0039), were not offered for editing.

## Decision

- **One tilt per page** (`pageTilt.ts`): the median slope of the page's long, sure lines, if they agree. Below 0.2 % the page counts as level and nothing changes. A line's box is where the line is at the middle of its width.
- **Erasing and matching on a level copy**: columns of pixels are shifted by whole pixels until the line is level, the same code as for a level page runs, and the result is shifted back. Whole pixels keep the scan's own pixels unblurred.
- **New text is slanted, not turned**: letters stay upright and the line climbs, as the columns do. The preview, the exported picture and the selectable text use the same slope.
- **Cells** (`scanCells.ts`): the editor reads tables with the code PDF to Word uses, after the page's lines are on screen. Lines someone took to edit meanwhile are left alone. On a tilted page a cell is levelled before it is read, unless its text climbs less than 2 px: levelling that only blurs it.
- **Dark rows** (`rasterRulings.ts`, `cellRows.ts`): a row filled with a dark colour swallows its borders. A dark band that at least two borders run into is a table row, and the borders go on through it. A bar with no borders is a heading. Its light text is read in the negative, and stays light in Word where the cell keeps its shade.
- **Borders and shades** (`inkEraser.ts`): erased letters are filled only from their own side of a border, and the paper colour is taken from the line's own rows.
- **Underlines** (`inkEraser.ts`): in the lower part of a line, a long run counts as an underline even when letters stand on it, because only ink hanging below it would make it a headline (शिरोरेखा). Where erased letters crossed it, each of its rows gets its usual colour back.
- **Running text on forms** (`sparseLines.ts`): the second, scattered reading parts a line that was read surely only at a gap wider than 1.25 line heights, or when the line has a label's colon or a blank.
- **Underlined headings** (`pageFrames.ts`): a tiny "table" made of an underline and the stems of letters is dropped.
- **Sideways pages**: a page whose lines hold fewer than one sure word in two is tried turned.

## Checked

Word files from page 1 of the 13 scans in ADR 0039. Share of the true words or numbers found:

| | Before | After |
|---|---|---|
| Hindi words | 92.7 % | 92.9 % |
| English words | 92.4 % | 94.3 % |
| Numbers | 83.6 % | 83.7 % |
| Reading order | 79.1 % | 81.8 % |

Hindi words fell slightly on one file (92.9 to 92.6 %). Nothing else fell.

Made-up register pages, level, tilted by 1.3° and sideways, with a shaded heading row and a dark row: all 22 cells are read right in Word on the level and tilted pages, and text replaced in the editor keeps borders and shades.

## Known limits

- One tilt per page: a page bent or photographed at an angle has several.
- Text added with "Add text" is level on a tilted page.
- Upside-down pages are not recognised.
- Text longer than its cell runs over the border.
- An underline keeps its length when the text above it gets shorter.

## Rejected

- **Turning the whole page level**: it blurs every pixel, and the exported page would no longer match the original.
- **Reading unread cells again at a smaller size**: it added stray words and did not bring the cell back.
