// Export measures: unedited pages must come out with byte-identical content, and an edited word
// must be findable as text (false until Plan B is on; it is reported, not asserted).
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
  if (!contents) return Buffer.alloc(0);
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents];
  const parts = streams.map((stream) =>
    stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents(),
  );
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

/** One-word edit on page 1 of the 3-page multipage fixture, export, then measure. */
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
    await page.waitForTimeout(300);
    const download = page.waitForEvent("download", { timeout: 120000 });
    await page.getByRole("button", { name: /Download|Export|Save/ }).first().click();
    const exported = new Uint8Array(readFileSync(await (await download).path()));
    const original = new Uint8Array(readFileSync(file));
    const untouched = await untouchedPages(original, exported, [1]);
    // Without this, a run where the edit silently failed would also report every page identical.
    const editApplied = (await untouchedPages(original, exported, [2, 3])).identical === 0;
    const out = path.join(mkdtempSync(path.join(tmpdir(), "export-check-")), "out.pdf");
    writeFileSync(out, exported);
    const text = execFileSync("pdftotext", ["-f", "1", "-l", "1", out, "-"], { encoding: "utf8" });
    return { untouched, editApplied, searchable: text.normalize("NFC").includes(marker) };
  } finally {
    await page.close();
  }
}
