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
const CATEGORIES = new Set([
  "digital-word",
  "digital-other",
  "legacy",
  "scan",
  "scan-invisible-english",
  "scan-rotated",
  "two-column",
  "hybrid",
]);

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
  if (entry.lastPage !== undefined && !(Number.isInteger(entry.lastPage) && entry.lastPage > entry.page)) {
    problems.push("lastPage must be an integer after page");
  }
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

/** Path of an entry's truth file: repository-relative when truthBase is "repo", else relative to benchmark/. */
export function truthPath(entry) {
  return entry.truthBase === "repo" ? path.join(repoRoot, entry.truth) : path.join(here, entry.truth);
}

export function sha256File(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}
