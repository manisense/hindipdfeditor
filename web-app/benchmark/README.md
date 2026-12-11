# Benchmarks

## Quality Index

The Quality Index is the measure behind "#1" (web ADR 0027). It scores our PDF to Word on a pinned
set of real Hindi and English government PDFs and three repo fixtures.

```sh
# from web-app/, with a local preview on :8788 (npm run build in editor/, then npx wrangler dev --port 8788)
node benchmark/fetch-corpus.mjs            # downloads the public PDFs into .cache/ and checks their SHA-256
NODE_PATH=/Users/manish/paithra/app/node_modules npm run quality-index
```

- `corpus.json` lists each page: id, category, source URL and SHA-256 (or a repo path), page number and
  truth file. The PDFs are not committed; `fetch-corpus.mjs` caches them in `.cache/` (gitignored).
  Private pages (`pdfs-for-testing/`) are scored only when present, and their results go only to the
  gitignored `results/private-*` files.
- `truth/` holds hand-checked text for each page; see `truth/README.md` for the rules and the
  second-reader status.
- Results go to `results/<date>.md` and `.json`. `--accept` makes the run the baseline
  (`results/baseline.json`); without it the run exits 1 when any measure is worse than the baseline by
  more than half a point. `--set public|private|fixture` limits the run; `--no-run` rescores saved
  outputs without opening a browser.

Measures, per page and averaged per category:

| Measure | What it counts |
|---|---|
| Hindi words | Devanagari words of the truth found in the output, as a multiset |
| English words | Latin words of two or more letters, case-insensitive |
| Numbers | Dates, codes and amounts as whole tokens (one wrong digit misses the token) |
| Reading order | Truth lines whose words appear in the same order in the output |
| Dictionary miss | Output Hindi words not in `editor/public/dict/hi-words.txt`. The list is incomplete (10–19 % even on perfect output), so read it only as a change against the baseline |
| Seconds/page | Wall time of the conversion in the browser |
| Export | One-word edit on the 3-page fixture: edit applied, unedited pages byte-identical in content, edited word searchable |

Android is not measured yet; it joins when the shared engine runs there (Phase 2).

### Scoring another tool

Convert each corpus page with the tool by hand and save the output as
`.cache/outputs/<tool>/<id>-p<page>.docx` (or `.txt`, or `.pdf`), then run with `--no-run`. Each tool
gets its own section in the results. Tools to collect: acrobat, ilovepdf, smallpdf, updf, indiapdf.
Most terms of service forbid automated use, so these runs are manual.

## Older scripts

`ocr-bench.mjs`, `rover.mjs` and `paddleOcr.mjs` compare OCR engines on `ocr-set.json`; `score.mjs`
also works alone: `node benchmark/score.mjs <output> <truth>`.
