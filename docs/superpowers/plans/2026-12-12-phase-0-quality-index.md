# Phase 0: Hindi + English PDF Quality Index Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One command scores Hindi PDF Editor (and any competitor's outputs) on a fixed corpus of real Hindi/English PDFs, writes a dated result file, and fails when a measure gets worse than the recorded baseline.

**Architecture:** Grow `web-app/benchmark/` (today one notice and `score.mjs`) into the Quality Index. A committed manifest (`corpus.json`) pins each public PDF by URL and SHA-256; files are downloaded into an untracked cache. Our product is driven in real Chrome through the production build (the same way `edit-quality-gate.mjs` works); competitor outputs are dropped into a folder by hand. Pure scoring and comparison logic lives in small tested modules; the Playwright runners stay thin.

**Tech Stack:** Node 22 ES modules, `node --test`, Playwright with system Chrome (resolved through `NODE_PATH=/Users/manish/paithra/app/node_modules`), `@cantoo/pdf-lib` and `jszip` from `web-app/editor/node_modules`, Poppler (`pdftotext`, `pdftoppm`).

**Spec:** `docs/superpowers/specs/2026-12-12-cross-platform-quality-direction-design.md` (Decision 3 and Roadmap Phase 0).

## Global Constraints

- Corpus PDFs are never committed. Public files are pinned by URL + SHA-256; private files from `pdfs-for-testing/` are referenced by path and scored only in the private set.
- The original source PDF is never modified; every run writes new files under `web-app/benchmark/.cache/`.
- No fix counts unless the Index shows it failing first and passing after.
- Reports never claim a result that was not run in the current session. Android is not measured in Phase 0 (no engine client yet); the result file says so explicitly.
- Units: page numbers are 1-based; times are seconds; scores are fractions 0–1 in JSON and percentages with one decimal in Markdown.
- Commit messages use Conventional Commits and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Run `npm --prefix web-app/editor run lint` is not needed for `.mjs` benchmark files; run `npx prettier --check web-app/benchmark` before each commit.

## File structure

| File | Responsibility |
|---|---|
| `web-app/benchmark/corpus.json` | Manifest: one entry per scored page, public or private |
| `web-app/benchmark/corpus.mjs` | Load + validate the manifest; resolve an entry to a local file; verify SHA-256 |
| `web-app/benchmark/fetch-corpus.mjs` | CLI: download public files into `.cache/corpus/`, verify hashes, print missing/dead links |
| `web-app/benchmark/truth/<id>-p<page>.txt` | Hand-checked ground truth, one file per scored page, lines in reading order |
| `web-app/benchmark/score.mjs` (modify) | Add English word recall next to the existing Hindi recall |
| `web-app/benchmark/dictionaryMiss.mjs` | Truth-free proxy: share of Hindi words not in `hi-words.txt` |
| `web-app/benchmark/runHpe.mjs` | Playwright: run our PDF to Word on one entry, save the .docx, time it |
| `web-app/benchmark/exportChecks.mjs` | Playwright + pdf-lib: untouched pages byte-identical, edited word searchable |
| `web-app/benchmark/qualityIndex.mjs` | Pure: aggregate per-entry scores, compare with a baseline |
| `web-app/benchmark/quality-index.mjs` | CLI: run everything, write `results/<date>.json` and `.md`, exit 1 on regression |
| `web-app/benchmark/results/` | Committed dated results; `baseline.json` points at the accepted one |
| `web-app/docs/decisions/0027-quality-index.md` | ADR |

---

### Task 1: Corpus manifest, loader and fetcher

**Files:**
- Create: `web-app/benchmark/corpus.json`, `web-app/benchmark/corpus.mjs`, `web-app/benchmark/corpus.test.mjs`, `web-app/benchmark/fetch-corpus.mjs`
- Modify: `.gitignore` (add `web-app/benchmark/.cache/`)

**Interfaces:**
- Produces: `loadCorpus(file?: string): Entry[]`, `entryPath(entry: Entry): string`, `sha256File(path: string): string`, `validateEntry(entry: unknown): string[]` (list of problems, empty when valid).
- `Entry` = `{ id: string, set: "public" | "private" | "fixture", category: "digital-word" | "digital-other" | "legacy" | "scan" | "scan-invisible-english" | "scan-rotated" | "two-column" | "hybrid", page: number, truth: string | null, url?: string, sha256?: string, path?: string }`. `id` is the corpus file id (`01_up_payscale`); one file may appear in several entries with different `page`. The entry key is `${id}-p${page}`.

- [ ] **Step 1: Write the failing test**

```js
// web-app/benchmark/corpus.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { validateEntry, entryKey } from "./corpus.mjs";

const good = { id: "01_up_payscale", set: "public", category: "digital-word", page: 1, truth: "truth/01_up_payscale-p1.txt", url: "https://www.library.up.gov.in/uploads/go/4.pdf", sha256: "a".repeat(64) };

test("a complete public entry is valid", () => {
  assert.deepEqual(validateEntry(good), []);
});

test("public entries need a url and a 64-hex sha256", () => {
  assert.deepEqual(validateEntry({ ...good, url: undefined, sha256: "xyz" }), ["public entry needs url", "sha256 must be 64 hex characters"]);
});

test("private and fixture entries need a path, not a url", () => {
  assert.deepEqual(validateEntry({ id: "rrb", set: "private", category: "digital-word", page: 2, truth: null, path: "pdfs-for-testing/1778752343.pdf" }), []);
  assert.deepEqual(validateEntry({ id: "rrb", set: "private", category: "digital-word", page: 2, truth: null }), ["private entry needs path"]);
});

test("page is a positive integer and category is known", () => {
  assert.deepEqual(validateEntry({ ...good, page: 0, category: "photo" }), ["page must be a positive integer", "unknown category photo"]);
});

test("entry key joins id and page", () => {
  assert.equal(entryKey(good), "01_up_payscale-p1");
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test web-app/benchmark/corpus.test.mjs`
Expected: FAIL, `Cannot find module './corpus.mjs'`.

- [ ] **Step 3: Implement `corpus.mjs`**

```js
// web-app/benchmark/corpus.mjs
// The Quality Index corpus: corpus.json lists every scored page. Public PDFs are pinned by URL and
// SHA-256 and downloaded into .cache/corpus/ (never committed); private and fixture PDFs are
// referenced by repository path.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, "../..");
export const cacheDir = path.join(here, ".cache");
const CATEGORIES = new Set(["digital-word", "digital-other", "legacy", "scan", "scan-invisible-english", "scan-rotated", "two-column", "hybrid"]);

/** Problems with one manifest entry; empty when it is valid. */
export function validateEntry(entry) {
  const problems = [];
  if (!entry.id) problems.push("id is required");
  if (!["public", "private", "fixture"].includes(entry.set)) problems.push(`unknown set ${entry.set}`);
  if (entry.set === "public") {
    if (!entry.url) problems.push("public entry needs url");
    if (!/^[0-9a-f]{64}$/u.test(entry.sha256 ?? "")) problems.push("sha256 must be 64 hex characters");
  } else if (entry.set && !entry.path) {
    problems.push(`${entry.set} entry needs path`);
  }
  if (!Number.isInteger(entry.page) || entry.page < 1) problems.push("page must be a positive integer");
  if (!CATEGORIES.has(entry.category)) problems.push(`unknown category ${entry.category}`);
  return problems;
}

export const entryKey = (entry) => `${entry.id}-p${entry.page}`;

/** Reads and validates the manifest; throws listing every invalid entry. */
export function loadCorpus(file = path.join(here, "corpus.json")) {
  const entries = JSON.parse(readFileSync(file, "utf8"));
  const errors = entries.flatMap((entry) => validateEntry(entry).map((problem) => `${entryKey(entry)}: ${problem}`));
  if (errors.length > 0) throw new Error(`corpus.json is invalid:\n${errors.join("\n")}`);
  return entries;
}

/** Local path of an entry's PDF (cache for public files, repository path otherwise). */
export function entryPath(entry) {
  return entry.set === "public" ? path.join(cacheDir, "corpus", `${entry.id}.pdf`) : path.join(repoRoot, entry.path);
}

export function sha256File(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `node --test web-app/benchmark/corpus.test.mjs`
Expected: 5 passing.

- [ ] **Step 5: Write `fetch-corpus.mjs`**

```js
// web-app/benchmark/fetch-corpus.mjs
// Downloads the public corpus into .cache/corpus/ and checks each file's SHA-256 against corpus.json.
//   node web-app/benchmark/fetch-corpus.mjs            # download missing files, verify all
//   node web-app/benchmark/fetch-corpus.mjs --pin      # print the hashes of downloaded files (first run only)
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cacheDir, entryPath, loadCorpus, sha256File } from "./corpus.mjs";

const pin = process.argv.includes("--pin");
const publicFiles = new Map();
for (const entry of loadCorpus()) if (entry.set === "public") publicFiles.set(entry.id, entry);
mkdirSync(path.join(cacheDir, "corpus"), { recursive: true });

let failed = 0;
for (const entry of publicFiles.values()) {
  const file = entryPath(entry);
  if (!existsSync(file)) {
    const response = await fetch(entry.url, { redirect: "follow" }).catch((error) => ({ ok: false, status: error.message }));
    if (!response.ok) {
      console.log(`DEAD ${entry.id} ${entry.url} (${response.status})`);
      failed += 1;
      continue;
    }
    writeFileSync(file, new Uint8Array(await response.arrayBuffer()));
  }
  const actual = sha256File(file);
  if (pin) console.log(`${entry.id} ${actual}`);
  else if (actual !== entry.sha256) {
    console.log(`CHANGED ${entry.id}: expected ${entry.sha256}, got ${actual}`);
    failed += 1;
  } else console.log(`OK ${entry.id}`);
}
process.exitCode = failed > 0 && !pin ? 1 : 0;
```

- [ ] **Step 6: Write `corpus.json`**

The pages below come from the 27 November corpus survey (`docs/corpus-research-2026-11.md`, which lists every URL) and the repo fixtures. Copy each `url` from that document's table row with the same id. Use `"sha256": "0000000000000000000000000000000000000000000000000000000000000000"` for every public entry at first; Step 7 replaces it. `truth` is `"truth/<id>-p<page>.txt"` for every entry; Task 3 creates those files.

| id | page | category | set |
|---|---|---|---|
| `01_up_payscale` | 1 | digital-word | public |
| `04_up_rti` | 1 | digital-word | public |
| `29_court_ahc` | 1 | digital-word | public |
| `32_court_sci` | 1 | digital-word | public |
| `30_court_hcraj` | 1 | digital-other | public |
| `33_univ_du` | 1 | digital-other | public |
| `37_bank_rbi` | 1 | digital-other | public |
| `15_bpsc_2` | 1 | digital-other (English answer key) | public |
| `15_bpsc_2` | 3 | legacy | public |
| `16_uk_ucc` | 3 | legacy | public |
| `23_hp_gazette` | 3 | legacy | public |
| `38_bank_sbi` | 1 | legacy | public |
| `02_up_revenue` | 1 | scan | public |
| `05_mp_1` | 1 | scan | public |
| `08_mp_4` | 1 | scan | public |
| `10_rj_jda2` | 1 | scan | public |
| `12_br_survey` | 1 | scan | public |
| `13_br_sec` | 1 | scan | public |
| `14_bpsc_1` | 1 | scan | public |
| `18_uk_holiday` | 1 | scan | public |
| `24_hp_health` | 1 | scan | public |
| `27_dist_darbhanga` | 1 | scan | public |
| `36_univ_bhu` | 1 | scan | public |
| `03_uppsc_cal` | 1 | scan-invisible-english | public |
| `11_rj_doit` | 1 | scan-invisible-english | public |
| `28_dist_gbnagar` | 1 | scan-invisible-english | public |
| `25_dist_ghazipur` | 1 | scan-rotated | public |
| `06_mp_2` | 5 | hybrid | public |
| `notice-digital` | 1 | digital-other | fixture, `path: "web-app/benchmark/notice-digital.pdf"`, `truth: "web-app/benchmark/ground-truth.txt"` |
| `notice-scanned` | 1 | scan | fixture, `path: "web-app/benchmark/notice-scanned.pdf"`, `truth: "web-app/benchmark/ground-truth.txt"` |
| `two-column` | 1 | two-column | fixture, `path: "mobile-app/fixtures/two-column-structure-fixture.pdf"`, `truth: "mobile-app/fixtures/two-column-structure-truth.txt"` |
| `rrb-word` | 2 | digital-word | private, `path: "pdfs-for-testing/1778752343.pdf"`, `truth: "pdfs-for-testing/truth/rrb-word-p2.txt"` |
| `cen-08-2024` | 70 | digital-other | private, `path: "pdfs-for-testing/Notification-CEN-08_2024-English-and-Hindi.pdf"`, `truth: "pdfs-for-testing/truth/cen-p70-full.txt"` |

Truth paths for fixture and private entries are repository-relative (as written above); for public entries they are relative to `web-app/benchmark/`. Add `"truthBase": "repo"` to fixture and private entries so the loader knows. (Extend `validateEntry` only if Task 3 needs it; the field is optional.)

Use the category `digital-other` for `15_bpsc_2` p1; the note in brackets above is not part of the value.

- [ ] **Step 7: Download and pin**

Run: `node web-app/benchmark/fetch-corpus.mjs --pin`
Expected: one line per public id with its hash, plus `DEAD` lines for links that no longer work. Paste each hash into `corpus.json`. Remove any `DEAD` entry and record it in the commit message (a dead government link cannot be pinned). Then run `node web-app/benchmark/fetch-corpus.mjs`; expected: only `OK` lines, exit 0.

- [ ] **Step 8: Commit**

```bash
git add .gitignore web-app/benchmark/corpus.json web-app/benchmark/corpus.mjs web-app/benchmark/corpus.test.mjs web-app/benchmark/fetch-corpus.mjs
git commit -m "test(web): Quality Index corpus manifest pinned by SHA-256"
```

---

### Task 2: English recall and dictionary-miss measures

**Files:**
- Modify: `web-app/benchmark/score.mjs` (add `englishWords`, `englishScore`)
- Modify: `web-app/benchmark/score.test.mjs`
- Create: `web-app/benchmark/dictionaryMiss.mjs`, `web-app/benchmark/dictionaryMiss.test.mjs`

**Interfaces:**
- Consumes: `hindiWords(text)` from `score.mjs`.
- Produces: `englishScore(outputText, truthText) → { correct, total, recall }`; `dictionaryMiss(text, dictionary: Set<string>) → { words, missed, rate }`; `loadDictionary(): Set<string>`.

- [ ] **Step 1: Write the failing tests**

Append to `web-app/benchmark/score.test.mjs`:

```js
import { englishScore } from "./score.mjs";

test("englishScore counts Latin words as a multiset, case-insensitive", () => {
  const result = englishScore("The Notice the notice 2026", "The notice, the NOTICE dated 2026.");
  assert.deepEqual(result, { correct: 4, total: 5, recall: 0.8 });
});

test("englishScore ignores Devanagari and bare numbers", () => {
  assert.deepEqual(englishScore("सूचना 12", "सूचना 12"), { correct: 0, total: 0, recall: 1 });
});
```

```js
// web-app/benchmark/dictionaryMiss.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dictionaryMiss } from "./dictionaryMiss.mjs";

test("share of Hindi words missing from the dictionary", () => {
  const dictionary = new Set(["सूचना", "भारत"]);
  assert.deepEqual(dictionaryMiss("सूचना भारत सूचनाा notice", dictionary), { words: 3, missed: 1, rate: 1 / 3 });
});

test("no Hindi words gives rate 0, not NaN", () => {
  assert.deepEqual(dictionaryMiss("only English", new Set()), { words: 0, missed: 0, rate: 0 });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test web-app/benchmark/score.test.mjs web-app/benchmark/dictionaryMiss.test.mjs`
Expected: FAIL, `englishScore` is not exported and `./dictionaryMiss.mjs` is missing.

- [ ] **Step 3: Implement**

Add to `web-app/benchmark/score.mjs`, after `score()`:

```js
/** English words: tokens of two or more Latin letters, lowercase NFC. */
export function englishWords(text) {
  return allWords(text).filter((word) => /^[a-z][a-z'’]+$/u.test(word));
}

/** Returns { correct, total, recall } for English words, counted as a multiset. */
export function englishScore(outputText, truthText) {
  const remaining = new Map();
  const truth = englishWords(truthText);
  for (const word of truth) remaining.set(word, (remaining.get(word) ?? 0) + 1);
  let correct = 0;
  for (const word of englishWords(outputText)) {
    const left = remaining.get(word) ?? 0;
    if (left > 0) {
      remaining.set(word, left - 1);
      correct += 1;
    }
  }
  return { correct, total: truth.length, recall: truth.length > 0 ? correct / truth.length : 1 };
}
```

```js
// web-app/benchmark/dictionaryMiss.mjs
// Truth-free proxy for pages without hand-checked truth: the share of Hindi words not found in the
// editor's dictionary (web-app/editor/public/dict/hi-words.txt). Plain NFC lookup; the editor's
// HindiSpeller also folds nukta variants, so this rate can read slightly higher than the editor's.
import { readFileSync } from "node:fs";
import path from "node:path";
import { here } from "./corpus.mjs";
import { hindiWords } from "./score.mjs";

export function loadDictionary(file = path.join(here, "../editor/public/dict/hi-words.txt")) {
  return new Set(readFileSync(file, "utf8").split(/\r?\n/u).map((line) => line.trim().normalize("NFC")).filter(Boolean));
}

/** { words, missed, rate } over the Hindi words of `text`. */
export function dictionaryMiss(text, dictionary) {
  const words = hindiWords(text);
  const missed = words.filter((word) => !dictionary.has(word)).length;
  return { words: words.length, missed, rate: words.length > 0 ? missed / words.length : 0 };
}
```

Check the dictionary format first: `head -3 web-app/editor/public/dict/hi-words.txt`. If lines carry more than the word (for example a frequency after a tab), take the text before the first tab in `loadDictionary`.

- [ ] **Step 4: Run them to see them pass**

Run: `node --test web-app/benchmark/score.test.mjs web-app/benchmark/dictionaryMiss.test.mjs`
Expected: all pass, including the existing `score.test.mjs` cases.

- [ ] **Step 5: Commit**

```bash
git add web-app/benchmark/score.mjs web-app/benchmark/score.test.mjs web-app/benchmark/dictionaryMiss.mjs web-app/benchmark/dictionaryMiss.test.mjs
git commit -m "test(web): English recall and dictionary-miss measures for the Quality Index"
```

---

### Task 3: Hand-checked ground truth for every corpus page

**Files:**
- Create: `web-app/benchmark/truth/<id>-p<page>.txt` for each public entry in `corpus.json` (28 files)
- Create: `web-app/benchmark/truth/README.md`

This task is transcription, not code. Its test is the review rule in Step 4.

- [ ] **Step 1: Render each page**

Run, for each public entry: `pdftoppm -r 200 -f <page> -l <page> -png -singlefile web-app/benchmark/.cache/corpus/<id>.pdf web-app/benchmark/.cache/pages/<id>-p<page>`
Expected: one PNG per entry in `.cache/pages/`.

- [ ] **Step 2: Draft the text**

For digital pages: `pdftotext -f <page> -l <page> -layout <pdf> -` as the first draft. For scans and broken-font pages: run the product's PDF to Word on that page (Task 4's `runHpe.mjs` can be used once it exists; until then the live site `/tools/pdf-to-word/` with "Choose pages") and take its text. A draft is only a starting point.

- [ ] **Step 3: Correct against the image**

Open the PNG and the draft side by side and correct every word to what is printed: matras, conjuncts, nukta, reph, numbers, English words. One printed line per text line, in reading order (columns top to bottom, left column first). Leave out page furniture that is not text (stamps' illegible ink, signatures). Write the result to `web-app/benchmark/truth/<id>-p<page>.txt`, NFC, UTF-8, LF line ends.

- [ ] **Step 4: Second check**

A second reader (a fresh agent or the owner) reads 20 random words of each file against the image. If more than 1 of the 20 is wrong, the file goes back to Step 3. Record the result in `truth/README.md`:

```markdown
# Ground truth for the Quality Index

One file per scored page, lines in reading order, checked against a 200 dpi rendering.

| File | Drafted from | Checked by | Date | Spot check |
|---|---|---|---|---|
| 01_up_payscale-p1.txt | pdftotext | <reader> | <date> | 20/20 |
```

- [ ] **Step 5: Commit in two batches**

Commit the digital and legacy pages first, then the scans:

```bash
git add web-app/benchmark/truth
git commit -m "test(web): hand-checked truth for digital and legacy Quality Index pages"
```

---

### Task 4: Run our PDF to Word on one entry

**Files:**
- Create: `web-app/benchmark/runHpe.mjs`

**Interfaces:**
- Consumes: `entryPath(entry)`, `entryKey(entry)` from Task 1.
- Produces: `runPdfToWord(browser, entry, { baseUrl }) → Promise<{ docxPath: string, seconds: number }>`, writing `.cache/outputs/hpe/<key>.docx`.

- [ ] **Step 1: Implement**

```js
// web-app/benchmark/runHpe.mjs
// Runs Hindi PDF Editor's PDF to Word on one corpus page in real Chrome against a preview or
// production build, and saves the .docx under .cache/outputs/hpe/.
import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { cacheDir, entryKey, entryPath } from "./corpus.mjs";

export async function runPdfToWord(browser, entry, { baseUrl }) {
  const outDir = path.join(cacheDir, "outputs", "hpe");
  mkdirSync(outDir, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  try {
    await page.goto(baseUrl + "/tools/pdf-to-word/", { waitUntil: "networkidle" });
    await page.locator("input[type=file]").first().setInputFiles(entryPath(entry));
    await page.getByRole("radio", { name: "Choose pages" }).click();
    const pages = page.getByRole("textbox").first();
    await pages.fill(String(entry.page));
    const started = performance.now();
    const download = page.waitForEvent("download", { timeout: 600000 });
    await page.getByRole("button", { name: /Convert & download Word/ }).click();
    const docxPath = path.join(outDir, `${entryKey(entry)}.docx`);
    copyFileSync(await (await download).path(), docxPath);
    return { docxPath, seconds: (performance.now() - started) / 1000 };
  } finally {
    await page.close();
  }
}
```

- [ ] **Step 2: Check it on one entry**

Build and start the local preview the gate uses: `cd web-app/editor && npm run build && npx wrangler dev --port 8788` (leave it running). Then:

```bash
NODE_PATH=/Users/manish/paithra/app/node_modules node -e '
const { chromium } = require("playwright");
(async () => {
  const { loadCorpus } = await import("./web-app/benchmark/corpus.mjs");
  const { runPdfToWord } = await import("./web-app/benchmark/runHpe.mjs");
  const entry = loadCorpus().find((e) => e.id === "notice-digital");
  const browser = await chromium.launch({ headless: true, channel: "chrome" });
  console.log(await runPdfToWord(browser, entry, { baseUrl: "http://127.0.0.1:8788" }));
  await browser.close();
})();'
node web-app/benchmark/score.mjs web-app/benchmark/.cache/outputs/hpe/notice-digital-p1.docx
```

Expected: a `{ docxPath, seconds }` object, then a score line with `recall` 100 (the notice is the existing benchmark file and scores 100 % on production). If the "Choose pages" textbox is not the first textbox on the page, select it by its label instead (`page.getByLabel(...)`, text from `PdfToWordTool.tsx` around line 240) and re-run.

- [ ] **Step 3: Commit**

```bash
git add web-app/benchmark/runHpe.mjs
git commit -m "test(web): Quality Index runner for our PDF to Word"
```

---

### Task 5: Export checks (untouched pages, searchable edits)

**Files:**
- Create: `web-app/benchmark/exportChecks.mjs`, `web-app/benchmark/exportChecks.test.mjs`

**Interfaces:**
- Produces: `untouchedPages(originalBytes: Uint8Array, exportedBytes: Uint8Array, editedPages: number[]) → Promise<{ checked, identical }>` (pages 1-based; compares each unedited page's decoded content stream bytes); `runExportChecks(browser, { baseUrl }) → Promise<{ untouched: { checked, identical }, searchable: boolean }>`.

- [ ] **Step 1: Write the failing test**

```js
// web-app/benchmark/exportChecks.test.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { here } from "./corpus.mjs";
import { untouchedPages } from "./exportChecks.mjs";

const require = createRequire(path.join(here, "../editor/package.json"));
const { PDFDocument, StandardFonts } = require("@cantoo/pdf-lib");

async function threePages(secondPageText) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of ["one", secondPageText, "three"]) doc.addPage([200, 200]).drawText(text, { x: 20, y: 100, font });
  return doc.save({ useObjectStreams: false });
}

test("pages other than the edited ones must keep identical content", async () => {
  const original = await threePages("two");
  const sameElsewhere = await threePages("two");
  assert.deepEqual(await untouchedPages(original, sameElsewhere, [1]), { checked: 2, identical: 2 });
});

test("a changed unedited page is counted as not identical", async () => {
  const original = await threePages("two");
  const changed = await threePages("TWO");
  assert.deepEqual(await untouchedPages(original, changed, [1]), { checked: 2, identical: 1 });
});
```

The test draws only English with the standard font; the Devanagari rule is not involved.

- [ ] **Step 2: Run it to see it fail**

Run: `node --test web-app/benchmark/exportChecks.test.mjs`
Expected: FAIL, `./exportChecks.mjs` is missing.

- [ ] **Step 3: Implement**

```js
// web-app/benchmark/exportChecks.mjs
// Export measures: unedited pages must come out with byte-identical content, and an edited word
// must be findable as text (0 until Plan B is on; it is reported, not asserted).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { here, repoRoot } from "./corpus.mjs";

const require = createRequire(path.join(here, "../editor/package.json"));
const { PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream } = require("@cantoo/pdf-lib");

function contentBytes(doc, page) {
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents];
  const parts = streams.map((stream) => (stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents()));
  return Buffer.concat(parts.map((part) => Buffer.from(part)));
}

/** Pages are 1-based. Compares the decoded content of every page not in `editedPages`. */
export async function untouchedPages(originalBytes, exportedBytes, editedPages) {
  const original = await PDFDocument.load(originalBytes);
  const exported = await PDFDocument.load(exportedBytes);
  let checked = 0;
  let identical = 0;
  original.getPages().forEach((page, index) => {
    if (editedPages.includes(index + 1)) return;
    checked += 1;
    const other = exported.getPages()[index];
    if (other && contentBytes(original, page).equals(contentBytes(exported, other))) identical += 1;
  });
  return { checked, identical };
}

/** One-word edit on page 1 of the multipage fixture, export, then measure. */
export async function runExportChecks(browser, { baseUrl }) {
  const file = path.join(repoRoot, "mobile-app/fixtures/multipage-fixture.pdf");
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  try {
    await page.goto(baseUrl + "/tools/edit-hindi-pdf/", { waitUntil: "networkidle" });
    await page.locator("input[type=file]").setInputFiles(file);
    await page.locator(".ocr-highlight-layer__box").first().waitFor({ timeout: 120000 });
    const box = await page.locator(".ocr-highlight-layer__box").first().boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(700);
    const marker = "परीक्षण";
    await page.keyboard.press("End");
    await page.keyboard.type(" " + marker);
    await page.keyboard.press("Escape");
    const download = page.waitForEvent("download", { timeout: 120000 });
    await page.getByRole("button", { name: /Download|Export|Save/ }).first().click();
    const exported = new Uint8Array(readFileSync(await (await download).path()));
    const untouched = await untouchedPages(new Uint8Array(readFileSync(file)), exported, [1]);
    const out = path.join(mkdtempSync(path.join(tmpdir(), "export-check-")), "out.pdf");
    writeFileSync(out, exported);
    const text = execFileSync("pdftotext", ["-f", "1", "-l", "1", out, "-"], { encoding: "utf8" });
    return { untouched, searchable: text.normalize("NFC").includes(marker) };
  } finally {
    await page.close();
  }
}
```

- [ ] **Step 4: Run the unit test, then the browser check**

Run: `node --test web-app/benchmark/exportChecks.test.mjs`
Expected: 2 passing.

Then, with the preview running:

```bash
NODE_PATH=/Users/manish/paithra/app/node_modules node -e '
const { chromium } = require("playwright");
(async () => {
  const { runExportChecks } = await import("./web-app/benchmark/exportChecks.mjs");
  const browser = await chromium.launch({ headless: true, channel: "chrome" });
  console.log(JSON.stringify(await runExportChecks(browser, { baseUrl: "http://127.0.0.1:8788" })));
  await browser.close();
})();'
```

Expected: `untouched.identical` equals `untouched.checked` (the web copies unedited pages unchanged) and `searchable` is `false` (Plan B is off by default). If `identical` is lower, stop: that is a real export bug, report it before going on.

- [ ] **Step 5: Commit**

```bash
git add web-app/benchmark/exportChecks.mjs web-app/benchmark/exportChecks.test.mjs
git commit -m "test(web): Quality Index export checks for untouched pages and searchable edits"
```

---

### Task 6: Aggregation, baseline comparison and the CLI

**Files:**
- Create: `web-app/benchmark/qualityIndex.mjs`, `web-app/benchmark/qualityIndex.test.mjs`, `web-app/benchmark/quality-index.mjs`
- Modify: `web-app/package.json` (script `"quality-index": "node benchmark/quality-index.mjs"`)

**Interfaces:**
- Consumes: Tasks 1, 2, 4, 5.
- Produces: `summarize(rows: Row[]) → Summary`; `compare(current: Summary, baseline: Summary, tolerance = 0.005) → string[]` (one message per regression, empty when none). `Row` = `{ key, set, category, tool, hindiRecall, englishRecall, readingOrder, dictionaryMissRate, seconds }`. `Summary` = `{ [tool]: { overall: Measures, byCategory: { [category]: Measures } } }` where `Measures` = mean `hindiRecall`, `englishRecall`, `readingOrder`, `dictionaryMissRate`, `secondsPerPage`, and `pages`.

- [ ] **Step 1: Write the failing test**

```js
// web-app/benchmark/qualityIndex.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, summarize } from "./qualityIndex.mjs";

const row = (over) => ({ key: "a-p1", set: "public", category: "scan", tool: "hpe", hindiRecall: 0.9, englishRecall: 1, readingOrder: 1, dictionaryMissRate: 0.1, seconds: 10, ...over });

test("summarize averages per tool and per category", () => {
  const summary = summarize([row({}), row({ key: "b-p1", hindiRecall: 0.7, category: "digital-word", seconds: 2 })]);
  assert.equal(summary.hpe.overall.pages, 2);
  assert.equal(summary.hpe.overall.hindiRecall, 0.8);
  assert.equal(summary.hpe.overall.secondsPerPage, 6);
  assert.equal(summary.hpe.byCategory.scan.hindiRecall, 0.9);
});

test("compare reports drops beyond the tolerance and ignores small noise", () => {
  const base = summarize([row({})]);
  assert.deepEqual(compare(summarize([row({ hindiRecall: 0.897 })]), base), []);
  assert.deepEqual(compare(summarize([row({ hindiRecall: 0.88 })]), base), ["hpe overall hindiRecall 90.0% → 88.0%", "hpe scan hindiRecall 90.0% → 88.0%"]);
});

test("a higher dictionary-miss rate is a regression", () => {
  const base = summarize([row({})]);
  assert.deepEqual(compare(summarize([row({ dictionaryMissRate: 0.2 })]), base), ["hpe overall dictionaryMissRate 10.0% → 20.0%", "hpe scan dictionaryMissRate 10.0% → 20.0%"]);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test web-app/benchmark/qualityIndex.test.mjs`
Expected: FAIL, module missing.

- [ ] **Step 3: Implement `qualityIndex.mjs`**

```js
// web-app/benchmark/qualityIndex.mjs
// Pure aggregation and baseline comparison for the Quality Index.
const HIGHER_IS_BETTER = ["hindiRecall", "englishRecall", "readingOrder"];
const LOWER_IS_BETTER = ["dictionaryMissRate"];

function measures(rows) {
  const mean = (field) => rows.reduce((sum, r) => sum + r[field], 0) / rows.length;
  return {
    pages: rows.length,
    hindiRecall: mean("hindiRecall"),
    englishRecall: mean("englishRecall"),
    readingOrder: mean("readingOrder"),
    dictionaryMissRate: mean("dictionaryMissRate"),
    secondsPerPage: mean("seconds"),
  };
}

export function summarize(rows) {
  const summary = {};
  for (const tool of new Set(rows.map((r) => r.tool))) {
    const mine = rows.filter((r) => r.tool === tool);
    const byCategory = {};
    for (const category of new Set(mine.map((r) => r.category))) byCategory[category] = measures(mine.filter((r) => r.category === category));
    summary[tool] = { overall: measures(mine), byCategory };
  }
  return summary;
}

const pct = (value) => `${(value * 100).toFixed(1)}%`;

/** Regressions of `current` against `baseline`, beyond `tolerance` (a fraction, 0.005 = half a point). */
export function compare(current, baseline, tolerance = 0.005) {
  const messages = [];
  for (const [tool, base] of Object.entries(baseline)) {
    const now = current[tool];
    if (!now) continue;
    const scopes = [["overall", base.overall, now.overall], ...Object.entries(base.byCategory).map(([c, m]) => [c, m, now.byCategory[c]])];
    for (const [scope, before, after] of scopes) {
      if (!after) continue;
      for (const field of HIGHER_IS_BETTER) if (after[field] < before[field] - tolerance) messages.push(`${tool} ${scope} ${field} ${pct(before[field])} → ${pct(after[field])}`);
      for (const field of LOWER_IS_BETTER) if (after[field] > before[field] + tolerance) messages.push(`${tool} ${scope} ${field} ${pct(before[field])} → ${pct(after[field])}`);
    }
  }
  return messages;
}
```

- [ ] **Step 4: Run it to see it pass**

Run: `node --test web-app/benchmark/qualityIndex.test.mjs`
Expected: 3 passing.

- [ ] **Step 5: Write the CLI**

```js
// web-app/benchmark/quality-index.mjs
// The Hindi + English PDF Quality Index. Runs our PDF to Word on every corpus page, scores it and
// any competitor outputs found in .cache/outputs/<tool>/<key>.(docx|txt|pdf), runs the export
// checks, writes results/<date>.json and .md, and exits 1 when a measure is worse than
// results/baseline.json.
//   SMOKE_BASE_URL=http://127.0.0.1:8788 NODE_PATH=/Users/manish/paithra/app/node_modules \
//     node web-app/benchmark/quality-index.mjs [--set public|private|fixture] [--no-run] [--accept]
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { cacheDir, entryKey, here, loadCorpus, repoRoot } from "./corpus.mjs";
import { dictionaryMiss, loadDictionary } from "./dictionaryMiss.mjs";
import { runExportChecks } from "./exportChecks.mjs";
import { compare, summarize } from "./qualityIndex.mjs";
import { runPdfToWord } from "./runHpe.mjs";
import { englishScore, readOutput, readingOrder, score } from "./score.mjs";

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const setFilter = args.includes("--set") ? args[args.indexOf("--set") + 1] : null;
const baseUrl = process.env.SMOKE_BASE_URL || "http://127.0.0.1:8788";
const entries = loadCorpus().filter((e) => !setFilter || e.set === setFilter);
const outputs = path.join(cacheDir, "outputs");
const dictionary = loadDictionary();
const truthPath = (e) => (e.truthBase === "repo" ? path.join(repoRoot, e.truth) : path.join(here, e.truth));

const seconds = new Map();
let exportResult = null;
if (!args.includes("--no-run")) {
  const { chromium } = require("playwright");
  const browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    for (const entry of entries) {
      const run = await runPdfToWord(browser, entry, { baseUrl });
      seconds.set(entryKey(entry), run.seconds);
      console.log(`ran ${entryKey(entry)} in ${run.seconds.toFixed(1)} s`);
    }
    exportResult = await runExportChecks(browser, { baseUrl });
  } finally {
    await browser.close();
  }
}

const rows = [];
const tools = existsSync(outputs) ? readdirSync(outputs) : [];
for (const tool of tools) {
  for (const entry of entries) {
    const key = entryKey(entry);
    const file = ["docx", "txt", "pdf"].map((ext) => path.join(outputs, tool, `${key}.${ext}`)).find(existsSync);
    if (!file) continue;
    const text = await readOutput(file);
    const truth = entry.truth && existsSync(truthPath(entry)) ? readFileSync(truthPath(entry), "utf8") : null;
    rows.push({
      key,
      set: entry.set,
      category: entry.category,
      tool,
      hindiRecall: truth ? score(text, truth).recall : NaN,
      englishRecall: truth ? englishScore(text, truth).recall : NaN,
      readingOrder: truth ? readingOrder(text, truth).order : NaN,
      dictionaryMissRate: dictionaryMiss(text, dictionary).rate,
      seconds: tool === "hpe" ? (seconds.get(key) ?? NaN) : NaN,
    });
  }
}

const scored = rows.filter((r) => !Number.isNaN(r.hindiRecall));
// Private pages (pdfs-for-testing/) never reach a committed file: they get their own gitignored
// result and baseline, prefixed "private-".
const groups = [
  ["", scored.filter((r) => r.set !== "private")],
  ["private-", scored.filter((r) => r.set === "private")],
].filter(([, group]) => group.length > 0);
const date = new Date().toISOString().slice(0, 10);
const resultsDir = path.join(here, "results");
mkdirSync(resultsDir, { recursive: true });
const pct = (v) => (Number.isNaN(v) ? "—" : `${(v * 100).toFixed(1)}%`);
const regressions = [];

for (const [prefix, group] of groups) {
  const summary = summarize(group);
  const android = "not measured in Phase 0 (no engine client yet)";
  writeFileSync(path.join(resultsDir, `${prefix}${date}.json`), JSON.stringify({ date, baseUrl, android, exportChecks: exportResult, summary, rows: group }, null, 2) + "\n");
  const lines = [`# Quality Index${prefix ? " (private set)" : ""}, ${date}`, "", `Build: ${baseUrl}. Android: ${android}.`, ""];
  for (const [tool, { overall, byCategory }] of Object.entries(summary)) {
    lines.push(`## ${tool}`, "", "| Scope | Pages | Hindi words | English words | Reading order | Dictionary miss | Seconds/page |", "|---|---:|---:|---:|---:|---:|---:|");
    for (const [scope, m] of [["overall", overall], ...Object.entries(byCategory)]) lines.push(`| ${scope} | ${m.pages} | ${pct(m.hindiRecall)} | ${pct(m.englishRecall)} | ${pct(m.readingOrder)} | ${pct(m.dictionaryMissRate)} | ${Number.isNaN(m.secondsPerPage) ? "—" : m.secondsPerPage.toFixed(1)} |`);
    lines.push("");
  }
  if (exportResult) lines.push(`Export: ${exportResult.untouched.identical}/${exportResult.untouched.checked} unedited pages identical; edited word searchable: ${exportResult.searchable ? "yes" : "no"}.`, "");
  writeFileSync(path.join(resultsDir, `${prefix}${date}.md`), lines.join("\n"));
  console.log(lines.join("\n"));

  const baselineFile = path.join(resultsDir, `${prefix}baseline.json`);
  if (args.includes("--accept")) {
    writeFileSync(baselineFile, JSON.stringify({ date, summary }, null, 2) + "\n");
    console.log(`${prefix}baseline set to ${date}`);
  } else if (existsSync(baselineFile)) {
    for (const message of compare(summary, JSON.parse(readFileSync(baselineFile, "utf8")).summary)) regressions.push(`${prefix}${message}`);
  }
}
if (exportResult && exportResult.untouched.identical < exportResult.untouched.checked) regressions.push("unedited pages changed on export");
for (const message of regressions) console.log(`REGRESSION ${message}`);
process.exitCode = regressions.length > 0 ? 1 : 0;
```

Rows without truth are left out of the summary so means stay numeric. `englishRecall` is 1 for pages with no English words (see `englishScore`), so it does not drag Hindi-only pages down.

- [ ] **Step 6: Add the npm script and run the fixtures**

Add `"quality-index": "node benchmark/quality-index.mjs"` to `web-app/package.json` scripts. With the preview running:

Run: `cd web-app && SMOKE_BASE_URL=http://127.0.0.1:8788 NODE_PATH=/Users/manish/paithra/app/node_modules npm run quality-index -- --set fixture`
Expected: three `ran …` lines, a Markdown table for `hpe` with `notice-digital` 100 % Hindi words, and an `Export:` line. No baseline exists yet, so exit code 0.

- [ ] **Step 7: Commit**

```bash
git add web-app/benchmark/qualityIndex.mjs web-app/benchmark/qualityIndex.test.mjs web-app/benchmark/quality-index.mjs web-app/package.json
git commit -m "test(web): Quality Index CLI with dated results and baseline comparison"
```

---

### Task 7: Baseline, competitor folder, ADR and docs

**Files:**
- Create: `web-app/benchmark/results/<date>.json`, `<date>.md`, `baseline.json`
- Create: `web-app/benchmark/README.md` section "Quality Index" (append if the file exists; create it otherwise)
- Create: `web-app/docs/decisions/0027-quality-index.md`
- Modify: `web-app/CHANGELOG.md`, `docs/hard-problems-brief.md` (problem 7 status)

- [ ] **Step 1: Run the full Index and accept it as the baseline**

Run: `cd web-app && SMOKE_BASE_URL=http://127.0.0.1:8788 NODE_PATH=/Users/manish/paithra/app/node_modules npm run quality-index -- --accept`
Expected: a row for every entry whose file is present (public, fixture, and private if `pdfs-for-testing/` exists locally), the Markdown table, `baseline set to <date>`.

Private rows go only to `results/private-*` files, which `.gitignore` excludes (add `web-app/benchmark/results/private-*` in this step). Check with `git status` that no `private-` file is staged.

- [ ] **Step 2: Check the baseline makes sense**

Read `results/<date>.md`. Compare against known numbers: `notice-digital` 100 %, `two-column` 100 % Hindi words and 100 % reading order (gate case `WORD_STRUCTURE_OK`), `rrb-word` p2 100 % (brief problem 3). If any of these is lower, the runner is wrong, not the product: fix the runner and re-run before accepting.

- [ ] **Step 3: Document how to add a competitor**

In `web-app/benchmark/README.md`:

```markdown
## Quality Index

`npm run quality-index` (from `web-app/`, with a preview running and `NODE_PATH` set for Playwright)
scores every page in `corpus.json`. Results go to `results/<date>.md`; `--accept` makes the run
the baseline; without it, the run fails on any measure worse than the baseline by more than half
a point.

To score another tool, convert each corpus page with it by hand and save the output as
`.cache/outputs/<tool>/<id>-p<page>.docx` (or `.txt`, or `.pdf`), then run with `--no-run`.
Tools to collect: acrobat, ilovepdf, smallpdf, updf, indiapdf.
```

- [ ] **Step 4: Write the ADR**

`web-app/docs/decisions/0027-quality-index.md`: decision (one public, pinned corpus scored by one command decides "#1"; no fix counts without a red-then-green Index result), why (output quality is the owner's #1 measure, spec of 12 December 2026), rejected (scoring only synthetic fixtures: they miss real producers' bugs; committing the PDFs: size and redistribution), consequences (dead government links drop out of the corpus; truth files need a second reader; Android joins in Phase 2).

- [ ] **Step 5: Update the changelog and brief**

`web-app/CHANGELOG.md`: a new top section "Quality Index, <date>" with what the baseline shows (pages, overall Hindi words, the weakest category). `docs/hard-problems-brief.md` problem 7: status line "(<date>) Quality Index v1 built; waiting for competitor outputs (owner decision #8)".

- [ ] **Step 6: Commit**

```bash
git add .gitignore web-app/benchmark/results web-app/benchmark/README.md web-app/docs/decisions/0027-quality-index.md web-app/CHANGELOG.md docs/hard-problems-brief.md
git commit -m "docs(web): Quality Index baseline and ADR 0027"
```

---

## Done when

- `node --test web-app/benchmark/*.test.mjs` passes.
- `npm run quality-index -- --no-run` reproduces the committed baseline with no `REGRESSION` lines.
- The baseline covers every public page whose link still works, the three fixtures, and (locally) the private pages.
- The result file states that Android was not measured.
- Competitor rows are absent until the owner supplies outputs (decision #8); the README says how to add them.
