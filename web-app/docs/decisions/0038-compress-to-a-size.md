# 0038: Compress PDF aims for a size and never returns a larger file

Date: 29 December 2026

## Context

Compress PDF drew every page as a JPEG at 1.5 px per point and downloaded the result whatever its size. A PDF made of text is already compact, so its copy grew: a 201 KB, 3-page letter became 335 KB under the heading "Your smaller PDF is ready". People usually need a file under a portal's limit, and had to guess slider values to get there.

## Decision

- **Quality mode** (the default, same slider): pages are drawn as JPEGs. If saving the file again (step 2 below) gives a file at least as small, that copy is used instead, because it keeps the text. If neither is smaller than the original, nothing is downloaded and the tool gives both sizes.
- **Size mode** (under 100 KB, 200 KB, 500 KB or 1 MB; 1 KB = 1024 bytes, as in the photo resizer):
  1. A file that already fits is left alone.
  2. The file is saved again with pdf-lib, which packs its objects together. Text, form fields and links stay. One real 3.4 MB file became 2.5 MB this way.
  3. Pages are drawn as JPEGs at five fixed levels, from 2 px per point at quality 0.75 to 1.1 px per point at quality 0.35. The first level that fits is used. A level stops as soon as its pages pass the limit.
  4. If the last level is still too big, the tool gives that size and downloads nothing.

## Rejected

- Going below the last level: body text in Hindi stops being readable, and an unreadable form is refused anyway.
- Searching for the exact quality that fills the limit: each try draws the whole document, and the gain between two levels is small.
- Copying pages into a new document in step 2: about 7 % smaller on the same file, but form data stored outside the pages is lost.
- Recompressing only the pictures inside the PDF: it would keep text in scans with a text layer, but needs decoders for every PDF image format. Worth doing later.
