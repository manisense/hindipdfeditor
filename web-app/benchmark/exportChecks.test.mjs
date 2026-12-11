import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { here } from "./corpus.mjs";
import { untouchedPages } from "./exportChecks.mjs";

const require = createRequire(path.join(here, "../editor/package.json"));
const { PDFDocument, StandardFonts } = require("@cantoo/pdf-lib");

// English text in the standard font only: no Devanagari is drawn here.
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
