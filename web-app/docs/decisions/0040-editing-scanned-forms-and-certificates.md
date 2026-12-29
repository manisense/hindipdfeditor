# 0040: Editing scanned forms and certificates

Date: 29 December 2026

## Context

A certificate saved as one flat picture was hard to edit. Page OCR looks for paragraphs, so it joined labels to their values, misread or passed over fields, and missed the big heading. Replacement text was always Noto Sans, whatever the original looked like. Erased words left a flat patch over the watermark behind them.

## Decision

All of this runs in the browser. The original file is never changed, and each step can be undone.

- **Fields** (`sparseLines.ts`, `readFormFields` in `ocr.ts`): a scan with several rows in pieces, or several doubtful lines, is read once more as scattered text at 4 px per pt. Sure pieces replace doubtful or joined lines and add missed ones. Hindi lines are kept, because the second reading is in English. It runs after the page's lines are on screen, since it takes about as long as the first reading.
- **Typeface** (`scanFontMatch.ts`): a scan names no font. Each bundled face is drawn with the line's own words, at the line's own size, and compared with its pixels. The best one gives the family, weight, italic, size, width and baseline. Below a likeness of 0.5 the default face is used, as before.
- **Colour**: coloured text takes the colour of its most vivid pixels, because JPEG washes out thin strokes.
- **Background** (`backgroundFill.ts`): erased ink is filled from the background around it, coarse to fine, so a watermark or tint runs on. The preview and the export share this code (ADR 0009).

Typeface, size, colour, bold and position can still be changed by hand.

## Checked

- The certificate: 35 lines to click. All its printed fields are found as separate lines, with the heading, certificate number and dates.
- An export with placeholder text in the lines: faces and sizes are close to the original, the watermark and ruled lines are intact.
- Page 1 of 13 scanned files (12 Hindi government scans and our notice): the second reading corrected or added lines on most. Two rules were added after it dropped a date line and a Hindi label.

## Known limits

- Only bundled faces are candidates. A condensed or decorative original gets the nearest one, squeezed to its width.
- Text curved around a seal is not read as a line, though part of it may be offered for editing.
- A photo or a sharp pattern behind the text is smoothed, not redrawn.

## Rejected

- **LaMa inpainting**: a large model download for backgrounds that are mostly flat or softly tinted (see ADR 0009).
- **Reading every scan twice before showing it**: it doubled the wait.
