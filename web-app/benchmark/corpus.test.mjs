import assert from "node:assert/strict";
import { test } from "node:test";
import { entryKey, validateEntry } from "./corpus.mjs";

const good = {
  id: "01_up_payscale",
  set: "public",
  category: "digital-word",
  page: 1,
  truth: "truth/01_up_payscale-p1.txt",
  url: "https://www.library.up.gov.in/uploads/go/4.pdf",
  sha256: "a".repeat(64),
};

test("a complete public entry is valid", () => {
  assert.deepEqual(validateEntry(good), []);
});

test("public entries need a url and a 64-hex sha256", () => {
  assert.deepEqual(validateEntry({ ...good, url: undefined, sha256: "xyz" }), [
    "public entry needs url",
    "sha256 must be 64 hex characters",
  ]);
});

test("private and fixture entries need a path, not a url", () => {
  const privateEntry = { id: "rrb", set: "private", category: "digital-word", page: 2, truth: null };
  assert.deepEqual(validateEntry({ ...privateEntry, path: "pdfs-for-testing/1778752343.pdf" }), []);
  assert.deepEqual(validateEntry(privateEntry), ["private entry needs path"]);
});

test("page is a positive integer and category is known", () => {
  assert.deepEqual(validateEntry({ ...good, page: 0, category: "photo" }), [
    "page must be a positive integer",
    "unknown category photo",
  ]);
});

test("entry key joins id and page", () => {
  assert.equal(entryKey(good), "01_up_payscale-p1");
});

test("lastPage, when given, must come after page", () => {
  assert.deepEqual(validateEntry({ ...good, lastPage: 3 }), []);
  assert.deepEqual(validateEntry({ ...good, lastPage: 1 }), ["lastPage must be an integer after page"]);
});
