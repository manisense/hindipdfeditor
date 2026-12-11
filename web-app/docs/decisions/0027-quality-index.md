# 0027 — One pinned corpus and one command decide output quality

Date: 12 December 2026

## Decision

Output quality is the owner's main measure for "#1" (direction spec of 12 December 2026). It is measured by
the Quality Index: `npm run quality-index` converts every page in `benchmark/corpus.json` with our PDF to Word
in a real browser and scores it against hand-checked truth.

- **Corpus:** 25 public pages from Indian government, court, university and bank sites (pinned by URL and
  SHA-256, downloaded into a gitignored cache), the three repo fixtures, and two private pages scored only
  locally. Categories: digital-word, digital-other, legacy (KrutiDev), scan, scan-invisible-english,
  scan-rotated, hybrid, two-column.
- **Measures:** Hindi words, English words, numbers, reading order, dictionary miss, seconds per page, and an
  export check (unedited pages unchanged, edit applied, edited word searchable).
- **Baseline:** `results/baseline.json`. A run that falls more than half a point below it on any measure exits 1.
  A quality fix counts when the Index shows it: worse or missing before, better after, nothing else worse.

## Baseline, 12 December 2026

28 public and fixture pages: Hindi words 88.9 %, English words 72.1 %, numbers 80.7 %, reading order 74.2 %,
7.8 s per page. Digital and KrutiDev pages are near 99 %. Scans are the gap: English words 47 % on plain
scans, and the two scans with an invisible text layer reach 32 % Hindi words. The edited word in an export
is not searchable (Plan A).

## Rejected

- Scoring only synthetic fixtures: they pass while real producers' files fail (ruled tables, photographed
  posters, English on scans).
- Committing the PDFs: size, and we do not redistribute other publishers' files.
- Truth drafted from our own output without checking the image: it would hide our own errors. Pages where the
  draft was wrong were transcribed from the image.

## Consequences

- Government links die; a dead link drops its page from the corpus with a note, it is not replaced silently.
- Every truth file is first-pass (Claude) until a second reader checks 20 random words (`truth/README.md`).
- Competitor scores need manual runs by the owner (terms of service); the README says where outputs go.
- Android joins when the shared engine runs there (Phase 2).
