# 0032: Scan cleaning erases only the edited line's ink

Date: 15 December 2026

## Context

When a line on a scan is replaced, the export (and the on-screen preview) repaints its box with paper colour, erasing every ink pixel in the box apart from ruled lines. The box comes from OCR, which stops near the baseline. On tightly set scans the matras below one line (ु, ू, halant) hang into the next line's box, so editing that next line erased them: real text lost without any error. To avoid this the mask was clamped to the line above, which then left the edited line's own top matras and the faint JPEG edges of its letters behind as a grey ghost.

## Decision

For a replacement over lines read from a picture (OCR, not the PDF's text layer), the mask carries `lineBand`: where those lines are, in pt. Cleaning reads the page a little more than a line above and below the mask, labels the connected ink shapes and decides per shape:

- A shape at least half a line tall is a line's letters. It is the edited line's if its centre lies in the band. A shape that reaches well into a neighbouring line as well is cut at the thinnest row between the two.
- A smaller detached mark (reph, anusvara, halant, ु, ू, a comma) goes with the nearest letters. It is erased only when the edited line's letters are strictly nearer than any other line's; ties, and marks with no letters near them, are kept.
- Around the erased ink the halo grows to 0.3 of a line, which clears the faint ringing JPEG leaves around letters. Kept ink and a 1 px edge around it are never repainted.

With this, scanned-line masks are no longer clamped to the line above; they are padded to 0.4 of a line above and 0.35 below. Masks over the PDF's own text are still clamped, since the export deletes every glyph centred in them. The preview and the export share one function (`regionCleaner.ts`).

## Rejected

- Trusting taller OCR boxes: the OCR engine reports where it found text, not where the ink ends, and the boxes vary by engine and scan.
- Flattening the whole band of rows to paper: it left a smooth stripe across textured paper, much like the white box this work set out to remove. Narrower halos (0.2 of a line) let the ghost come back (about 190 faint pixels against 16 on the test scan) and brought back hardly any texture.

## Verified

On a 150 dpi tight scan of the benchmark notice (line height 1.12), replacing the second and fourth lines kept every matra and comma of the line above and the line below, with no visible ghost. The regular benchmark scan and the 30-check quality gate gave the same results as before.
