# 0033: Drop OCR lines that are pictures read as letters

Date: 15 December 2026

## Context

Full-page OCR of scanned pages kept every line Tesseract returned. On pages with photos (a railway recruitment notice's cover), Tesseract reads the photos as lines of letters: 24 of the 25 lines it found were noise such as `(4: है का «४. =i) से सका र`. Each was offered for editing, and editing one painted a patch over the photo. The embedded-text path already filtered such lines; the scan path did not.

## Decision

A line from upright page OCR is dropped when all three hold:

- fewer than half its words were read with confidence 60 or more;
- the line's own confidence is under 60;
- it has fewer than four whole words (a letter followed by three or more letters or marks).

Measured values that set the limits:

- **Noise lines:** at most 0.43 sure words, at most 56 confidence, and at most two whole words.
- **Real lines on the benchmark scans:** at least 0.57 sure words. One real line reported a line confidence of 0, so confidence alone is no guide.
- **A faint banner read from a turned page:** unsure, but with seven whole words.

Pages read at a rotation (sideways scans detected automatically) are not filtered. Their readings are less sure throughout, and filtering them cost five words of recall on the rotated fixture.

## Rejected

- Line confidence alone: it drops real lines whose confidence Tesseract reports as 0.
- Sure-word share alone: it dropped the turned fixture's banner line.

## Verified

The quality gate passes 30/30. Hindi word recall is unchanged on every scan check (rotated 126/144, sparse 143/144, full 144/144). The scan line counts fell only by noise lines:

- the benchmark scan lost `Ea CC` and `Ei Co LL BR`;
- the turned fixture lost `डा... सुदतकमकरम` and `[रू`.

On the recruitment notice's cover, only `DETAILED CENTRALISED EMPLOYMENT NOTIFICATION` remains.
