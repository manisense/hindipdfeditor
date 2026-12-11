// The Hindi + English PDF Quality Index. Runs our PDF to Word on every corpus page, scores it and
// any other tool's outputs found in .cache/outputs/<tool>/<key>.(docx|txt|pdf), runs the export
// checks, writes results/<date>.json and .md, and exits 1 when a measure is worse than
// results/baseline.json. Private pages (pdfs-for-testing/) go only to gitignored results/private-*.
//   SMOKE_BASE_URL=http://127.0.0.1:8788 NODE_PATH=/Users/manish/paithra/app/node_modules \
//     node web-app/benchmark/quality-index.mjs [--set public|private|fixture] [--no-run] [--accept]
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { cacheDir, entryKey, here, loadCorpus, truthPath } from "./corpus.mjs";
import { dictionaryMiss, loadDictionary } from "./dictionaryMiss.mjs";
import { runExportChecks } from "./exportChecks.mjs";
import { compare, summarize } from "./qualityIndex.mjs";
import { runPdfToWord } from "./runHpe.mjs";
import { englishScore, numberScore, readOutput, readingOrder, score } from "./score.mjs";

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const setFilter = args.includes("--set") ? args[args.indexOf("--set") + 1] : null;
const baseUrl = process.env.SMOKE_BASE_URL || "http://127.0.0.1:8788";
const entries = loadCorpus().filter((e) => (!setFilter || e.set === setFilter) && existsSync(entryFile(e)));
const outputs = path.join(cacheDir, "outputs");
const dictionary = loadDictionary();
const timesFile = path.join(outputs, "hpe-seconds.json");

function entryFile(entry) {
  return entry.set === "public" ? path.join(cacheDir, "corpus", `${entry.id}.pdf`) : path.join(here, "../..", entry.path);
}

// Times are kept next to the outputs so a --no-run rescoring still reports speed.
const seconds = new Map(existsSync(timesFile) ? Object.entries(JSON.parse(readFileSync(timesFile, "utf8"))) : []);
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
  mkdirSync(outputs, { recursive: true });
  writeFileSync(timesFile, JSON.stringify(Object.fromEntries(seconds), null, 2) + "\n");
}

const rows = [];
const tools = existsSync(outputs) ? readdirSync(outputs, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
for (const tool of tools) {
  for (const entry of entries) {
    const key = entryKey(entry);
    const file = ["docx", "txt", "pdf"].map((ext) => path.join(outputs, tool, `${key}.${ext}`)).find(existsSync);
    if (!file || !entry.truth || !existsSync(truthPath(entry))) continue;
    const text = await readOutput(file);
    const truth = readFileSync(truthPath(entry), "utf8");
    rows.push({
      key,
      set: entry.set,
      category: entry.category,
      tool,
      hindiRecall: score(text, truth).recall,
      englishRecall: englishScore(text, truth).recall,
      numberRecall: numberScore(text, truth).recall,
      readingOrder: readingOrder(text, truth).order,
      dictionaryMissRate: dictionaryMiss(text, dictionary).rate,
      seconds: tool === "hpe" ? (seconds.get(key) ?? NaN) : NaN,
    });
  }
}

const groups = [
  ["", rows.filter((r) => r.set !== "private")],
  ["private-", rows.filter((r) => r.set === "private")],
].filter(([, group]) => group.length > 0);
// Local date (sv-SE formats as YYYY-MM-DD), so results carry the day the owner sees.
const date = new Date().toLocaleDateString("sv-SE");
const resultsDir = path.join(here, "results");
mkdirSync(resultsDir, { recursive: true });
const pct = (v) => (Number.isNaN(v) ? "—" : `${(v * 100).toFixed(1)}%`);
const android = "not measured in Phase 0 (no engine client yet)";
const regressions = [];

for (const [prefix, group] of groups) {
  const summary = summarize(group);
  const result = { date, baseUrl, android, exportChecks: exportResult, summary, rows: group };
  writeFileSync(path.join(resultsDir, `${prefix}${date}.json`), JSON.stringify(result, null, 2) + "\n");
  const lines = [`# Quality Index${prefix ? " (private set)" : ""}, ${date}`, "", `Build: ${baseUrl}. Android: ${android}.`, ""];
  for (const [tool, { overall, byCategory }] of Object.entries(summary)) {
    lines.push(
      `## ${tool}`,
      "",
      "| Scope | Pages | Hindi words | English words | Numbers | Reading order | Dictionary miss | Seconds/page |",
      "|---|---:|---:|---:|---:|---:|---:|---:|",
    );
    for (const [scope, m] of [["overall", overall], ...Object.entries(byCategory)]) {
      const speed = Number.isNaN(m.secondsPerPage) ? "—" : m.secondsPerPage.toFixed(1);
      lines.push(`| ${scope} | ${m.pages} | ${pct(m.hindiRecall)} | ${pct(m.englishRecall)} | ${pct(m.numberRecall)} | ${pct(m.readingOrder)} | ${pct(m.dictionaryMissRate)} | ${speed} |`);
    }
    lines.push("", "| Page | Hindi words | English words | Numbers | Reading order | Dictionary miss |", "|---|---:|---:|---:|---:|---:|");
    for (const r of group.filter((row) => row.tool === tool)) {
      lines.push(`| ${r.key} | ${pct(r.hindiRecall)} | ${pct(r.englishRecall)} | ${pct(r.numberRecall)} | ${pct(r.readingOrder)} | ${pct(r.dictionaryMissRate)} |`);
    }
    lines.push("");
  }
  if (exportResult) {
    const { untouched, editApplied, searchable } = exportResult;
    lines.push(`Export (3-page fixture, one-word edit on page 1): edit applied ${editApplied ? "yes" : "no"}; ${untouched.identical}/${untouched.checked} unedited pages identical; edited word searchable: ${searchable ? "yes" : "no"}.`, "");
  }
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
if (exportResult && (!exportResult.editApplied || exportResult.untouched.identical < exportResult.untouched.checked)) {
  regressions.push("export: edit not applied or unedited pages changed");
}
for (const message of regressions) console.log(`REGRESSION ${message}`);
process.exitCode = regressions.length > 0 ? 1 : 0;
