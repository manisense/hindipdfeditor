import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, summarize } from "./qualityIndex.mjs";

const row = (over) => ({
  key: "a-p1",
  set: "public",
  category: "scan",
  tool: "hpe",
  hindiRecall: 0.9,
  englishRecall: 1,
  numberRecall: 1,
  readingOrder: 1,
  dictionaryMissRate: 0.1,
  seconds: 10,
  ...over,
});

test("summarize averages per tool and per category", () => {
  const summary = summarize([row({}), row({ key: "b-p1", hindiRecall: 0.7, category: "digital-word", seconds: 2 })]);
  assert.equal(summary.hpe.overall.pages, 2);
  assert.ok(Math.abs(summary.hpe.overall.hindiRecall - 0.8) < 1e-9);
  assert.equal(summary.hpe.overall.secondsPerPage, 6);
  assert.equal(summary.hpe.byCategory.scan.hindiRecall, 0.9);
});

test("compare reports drops beyond the tolerance and ignores small noise", () => {
  const base = summarize([row({})]);
  assert.deepEqual(compare(summarize([row({ hindiRecall: 0.897 })]), base), []);
  assert.deepEqual(compare(summarize([row({ hindiRecall: 0.88 })]), base), [
    "hpe overall hindiRecall 90.0% → 88.0%",
    "hpe scan hindiRecall 90.0% → 88.0%",
  ]);
});

test("a higher dictionary-miss rate is a regression", () => {
  const base = summarize([row({})]);
  assert.deepEqual(compare(summarize([row({ dictionaryMissRate: 0.2 })]), base), [
    "hpe overall dictionaryMissRate 10.0% → 20.0%",
    "hpe scan dictionaryMissRate 10.0% → 20.0%",
  ]);
});

test("missing seconds (competitor rows) do not poison the speed mean", () => {
  const summary = summarize([row({ tool: "ilovepdf", seconds: NaN })]);
  assert.ok(Number.isNaN(summary.ilovepdf.overall.secondsPerPage));
  assert.equal(summary.ilovepdf.overall.hindiRecall, 0.9);
});

test("a lower number recall is a regression", () => {
  const base = summarize([row({})]);
  assert.equal(base.hpe.overall.numberRecall, 1);
  assert.deepEqual(compare(summarize([row({ numberRecall: 0.9 })]), base), [
    "hpe overall numberRecall 100.0% → 90.0%",
    "hpe scan numberRecall 100.0% → 90.0%",
  ]);
});
