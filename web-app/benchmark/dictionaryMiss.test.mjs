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
