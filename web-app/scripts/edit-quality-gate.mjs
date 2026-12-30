// Edit quality gate: replacing text with itself must leave the page as it was, a one-word edit
// must change only that word, a whiteout must delete the text it covers and a highlight must keep
// the text it marks readable, inserted images and signatures must land where they were put, and
// unexported edits must survive a reload, new words in faux-bold (stroked) lines must be as
// heavy as the original, a line that grows must flow into the next line of its paragraph, and
// page changes must keep each page's edits with it, and Hindi text whose font lacks Unicode for
// some glyphs must read correctly; Hindi typed mid-line stays in order and is spell-checked. Runs the real editor in Chrome against a preview or production.
//   SMOKE_BASE_URL=http://127.0.0.1:8788 node web-app/scripts/edit-quality-gate.mjs
// Requires Playwright (resolvable through NODE_PATH) and system Chrome.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const here = path.dirname(fileURLToPath(import.meta.url));
const editorModules = path.join(here, "../editor/node_modules");
const pdfjs = await import(path.join(editorModules, "pdfjs-dist/legacy/build/pdf.mjs"));
const { createCanvas } = require(path.join(editorModules, "@napi-rs/canvas"));

const baseUrl = process.env.SMOKE_BASE_URL || "http://127.0.0.1:8788";
const planB = process.env.PLAN_B === "1";
// The local preview goes quiet once a page has loaded. The live site keeps analytics requests
// open, so against a remote base the gate waits for the load event, with more time to fetch.
const isLocal = /^http:\/\/(127\.0\.0\.1|localhost)[:/]/u.test(baseUrl);
const NAVIGATION = isLocal ? { waitUntil: "networkidle" } : { waitUntil: "load", timeout: 90000 };

/**
 * Waits until a text field has focus after a click on a line (slow devices and remote sites).
 * Polls, because the site's Content Security Policy blocks Playwright's `waitForFunction`.
 */
async function waitForTextField(page) {
  for (const end = Date.now() + 20000; Date.now() < end; await page.waitForTimeout(50)) {
    const focused = await page.evaluate(() => {
      const field = document.activeElement;
      return field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement;
    });
    if (focused) return;
  }
}
const fixtures = path.join(here, "../../mobile-app/fixtures");
const MAX_CHANGED_PIXELS = 0.001;

async function openPdf(page, file, pageIndex) {
  await page.goto(baseUrl + "/tools/edit-hindi-pdf/" + (planB ? "?planB=1" : ""), NAVIGATION);
  await page.locator("input[type=file]").setInputFiles(file);
  await page.getByText("Edit text — click any line").waitFor({ timeout: 120000 });
  for (let i = 0; i < pageIndex; i++) await page.getByRole("button", { name: "Next page" }).click();
  await page.getByText("Edit text — click any line").waitFor({ timeout: 120000 });
  // The hint also shows before a page has been read; wait for its detected lines.
  await page.locator(".ocr-highlight-layer__box").first().waitFor({ timeout: 120000 });
}

async function tapLine(page, index) {
  const line = page.locator(".ocr-highlight-layer__box").nth(index);
  await line.scrollIntoViewIfNeeded();
  const box = await line.boundingBox();
  assert.ok(box, "detected line " + index + " exists");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await waitForTextField(page);
  await page.waitForTimeout(700);
}

async function exportPdf(page) {
  const download = page.waitForEvent("download", { timeout: 120000 });
  await page.getByRole("button", { name: /Download|Export|Save/ }).first().click();
  const file = await (await download).path();
  return new Uint8Array(await import("node:fs").then((fs) => fs.readFileSync(file)));
}

async function pageText(bytes, pageIndex) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const content = await (await doc.getPage(pageIndex + 1)).getTextContent();
  await doc.destroy();
  return content.items.map((item) => item.str ?? "").join("");
}

/**
 * Height of the ink just right of `word` on its line in the rendered page, as a share of the
 * word's font size. The edited word follows it, so a much smaller share means the replacement was
 * drawn at the wrong size.
 */
async function inkHeightAfterWord(bytes, pageIndex, word) {
  const scale = 1.5;
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const pdfPage = await doc.getPage(pageIndex + 1);
  // Printed PDFs split words across text items: take the item where the word ends.
  let joined = "";
  const item = (await pdfPage.getTextContent()).items.find((i) => {
    joined += i.str ?? "";
    return i.str && joined.includes(word);
  });
  assert.ok(item, "kept word " + word + " is on the page");
  const viewport = pdfPage.getViewport({ scale });
  await doc.destroy();
  const pixels = await pagePixels(bytes, pageIndex);
  const width = Math.floor(viewport.width);
  const size = item.height * scale;
  const [x, y] = viewport.convertToViewportPoint(item.transform[4] + item.width, item.transform[5]);
  let top = Infinity;
  let bottom = -Infinity;
  for (let row = Math.floor(y - 1.6 * size); row < y + 0.6 * size; row++) {
    for (let col = Math.ceil(x + 1); col < Math.min(width, x + 12 * size); col++) {
      const i = (row * width + col) * 4;
      if (0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2] < 140) {
        top = Math.min(top, row);
        bottom = Math.max(bottom, row);
      }
    }
  }
  return bottom >= top ? (bottom - top + 1) / size : 0;
}

async function pagePixels(bytes, pageIndex, scale = 1.5) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const pdfPage = await doc.getPage(pageIndex + 1);
  const viewport = pdfPage.getViewport({ scale });
  const canvas = createCanvas(viewport.width, viewport.height);
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, viewport.width, viewport.height);
  await pdfPage.render({ canvasContext: context, viewport, canvas }).promise;
  await doc.destroy();
  return context.getImageData(0, 0, viewport.width, viewport.height).data;
}

function changedShare(a, b) {
  let changed = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 96) changed++;
  }
  return changed / (a.length / 4);
}

async function noOpCase(browser, name, file, pageIndex, lineIndexes) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await openPdf(page, file, pageIndex);
  for (const index of lineIndexes) {
    await tapLine(page, index);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  }
  const exported = await exportPdf(page);
  const original = new Uint8Array(await import("node:fs").then((fs) => fs.readFileSync(file)));
  assert.equal(await pageText(exported, pageIndex), await pageText(original, pageIndex), name + ": text unchanged");
  const share = changedShare(await pagePixels(original, pageIndex), await pagePixels(exported, pageIndex));
  assert.ok(share <= MAX_CHANGED_PIXELS, name + ": " + (share * 100).toFixed(3) + " % of pixels changed");
  console.log("NO_OP_OK", name, (share * 100).toFixed(3) + " % pixels changed");
  await page.close();
}

async function oneWordCase(browser) {
  const file = path.join(fixtures, "translation-bilingual-fixture.pdf");
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await openPdf(page, file, 1);
  // Use the first detected line with at least four words, so "untouched words" means something.
  // A tapped line's highlight disappears, so positions are recorded before tapping.
  let before = "";
  const boxes = await page.locator(".ocr-highlight-layer__box").evaluateAll((nodes) =>
    nodes.map((node) => {
      const r = node.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }),
  );
  for (const box of boxes) {
    await page.mouse.click(box.x, box.y);
    await waitForTextField(page);
    await page.waitForTimeout(700);
    before = await page.evaluate(() => document.activeElement.value ?? "");
    if (before.trim().split(/\s+/).length >= 4) break;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  }
  const words = before.trim().split(/\s+/);
  assert.ok(words.length >= 4, "found a line with at least four words");
  const last = words[words.length - 1];
  await page.evaluate(() => {
    const field = document.activeElement;
    field.setSelectionRange(field.value.length, field.value.length);
  });
  for (let i = 0; i < before.length - before.trimEnd().length + last.length; i++) await page.keyboard.press("Backspace");
  // The same letters reversed: a word of the same length, so the line does not grow into the
  // next line of its paragraph (paragraphFlowCase covers that).
  const replacement = [...last].reverse().join("");
  await page.keyboard.type(replacement);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const exported = await exportPdf(page);
  const text = await pageText(exported, 1);
  // Untouched words stay real PDF text; only the edited word becomes an image.
  for (const word of words.slice(0, -1).filter((w) => w.length > 3)) {
    assert.ok(text.includes(word), "one-word edit keeps original text for: " + word);
  }
  const inkShare = await inkHeightAfterWord(exported, 1, words[words.length - 2]);
  assert.ok(inkShare >= 0.5, "edited word drawn at the original size (ink " + inkShare.toFixed(2) + " of the font size)");
  console.log("ONE_WORD_OK", JSON.stringify(last), "→", JSON.stringify(replacement) + "; kept", words.length - 1, "words as original text; new word ink", inkShare.toFixed(2), "of font size");
  await page.close();
}

/** A detected line's box on screen and as a share of the page size. */
async function lineBox(page, index) {
  await page.locator(".ocr-highlight-layer__box").nth(index).waitFor();
  return page.evaluate((i) => {
    const r = document.querySelectorAll(".ocr-highlight-layer__box")[i].getBoundingClientRect();
    const p = document.querySelector(".pdf-page-viewer__image").getBoundingClientRect();
    return {
      screen: { x: r.x, y: r.y, w: r.width, h: r.height },
      share: { x: (r.x - p.x) / p.width, y: (r.y - p.y) / p.height, w: r.width / p.width, h: r.height / p.height },
    };
  }, index);
}

/** Text of the PDF's text items whose centre lies inside a box given as page-size shares. */
async function textInBox(bytes, pageIndex, share) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const pdfPage = await doc.getPage(pageIndex + 1);
  const viewport = pdfPage.getViewport({ scale: 1 });
  const content = await pdfPage.getTextContent();
  await doc.destroy();
  return content.items
    .filter((item) => {
      const [x, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
      const cx = (x + item.width / 2) / viewport.width;
      const cy = (baseline - item.height * 0.35) / viewport.height;
      return cx >= share.x && cx <= share.x + share.w && cy >= share.y && cy <= share.y + share.h;
    })
    .map((item) => item.str)
    .join(" ");
}

async function dragBox(page, { x, y, w, h }) {
  await page.mouse.move(x - 2, y - 2);
  await page.mouse.down();
  await page.mouse.move(x + w + 2, y + h + 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(500);
}

/** Shares of yellow and of dark pixels inside a box given as page-size shares. */
function boxInk(rgba, width, height, share) {
  const x0 = Math.round(share.x * width);
  const y0 = Math.round(share.y * height);
  const x1 = Math.round((share.x + share.w) * width);
  const y1 = Math.round((share.y + share.h) * height);
  let yellow = 0;
  let dark = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
      if (r > 200 && g > 180 && b < 160) yellow++;
      if (0.299 * r + 0.587 * g + 0.114 * b < 110) dark++;
    }
  }
  const total = Math.max(1, (x1 - x0) * (y1 - y0));
  return { yellow: yellow / total, dark: dark / total };
}

async function boxMarksCase(browser) {
  const file = path.join(fixtures, "translation-bilingual-fixture.pdf");
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await openPdf(page, file, 1);
  const original = new Uint8Array(await import("node:fs").then((fs) => fs.readFileSync(file)));
  // Whiteout one line and highlight another, each with text to check. This PDF splits words into
  // fragments, so text is compared with whitespace removed.
  const squash = (text) => text.replace(/\s+/g, "");
  await page.locator(".ocr-highlight-layer__box").first().waitFor();
  const count = await page.locator(".ocr-highlight-layer__box").count();
  const lines = [];
  for (let i = 0; i < count && lines.length < 2; i++) {
    const line = await lineBox(page, i);
    line.text = await textInBox(original, 1, line.share);
    if (squash(line.text).length >= 12) lines.push(line);
  }
  assert.equal(lines.length, 2, "found two lines with words to check");
  const [hidden, marked] = lines;
  await page.getByRole("button", { name: "Whiteout" }).click();
  await dragBox(page, hidden.screen);
  await page.getByRole("button", { name: "Highlight" }).click();
  await dragBox(page, marked.screen);
  const exported = await exportPdf(page);
  const text = await pageText(exported, 1);
  assert.ok(squash(text).includes(squash(marked.text)), "highlight keeps the marked text: " + marked.text);
  assert.ok(!squash(text).includes(squash(hidden.text)), "whiteout deletes the covered text: " + hidden.text);
  const doc = await pdfjs.getDocument({ data: exported.slice(), verbosity: 0 }).promise;
  const viewport = (await doc.getPage(2)).getViewport({ scale: 1.5 });
  await doc.destroy();
  const rgba = await pagePixels(exported, 1);
  if (process.env.GATE_SAVE_DIR) {
    const fs = await import("node:fs");
    fs.writeFileSync(path.join(process.env.GATE_SAVE_DIR, "box-marks.pdf"), exported);
  }
  const whiteout = boxInk(rgba, Math.round(viewport.width), Math.round(viewport.height), hidden.share);
  const highlight = boxInk(rgba, Math.round(viewport.width), Math.round(viewport.height), marked.share);
  assert.ok(whiteout.dark < 0.005, "whiteout hides the ink (" + (whiteout.dark * 100).toFixed(2) + " % dark)");
  assert.ok(highlight.yellow > 0.3, "highlight is visible (" + (highlight.yellow * 100).toFixed(1) + " % yellow)");
  assert.ok(highlight.dark > 0.02, "text under the highlight stays dark (" + (highlight.dark * 100).toFixed(2) + " % dark)");
  console.log(
    "BOX_MARKS_OK whiteout removed", JSON.stringify(squash(hidden.text)), (whiteout.dark * 100).toFixed(2),
    "% dark; highlight kept", JSON.stringify(squash(marked.text)),
    (highlight.yellow * 100).toFixed(1), "% yellow,", (highlight.dark * 100).toFixed(2), "% dark",
  );
  await page.close();
}

/** An element's box as a share of the page image's size. */
async function shareOf(page, selector) {
  return page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    const p = document.querySelector(".pdf-page-viewer__image").getBoundingClientRect();
    return { x: (r.x - p.x) / p.width, y: (r.y - p.y) / p.height, w: r.width / p.width, h: r.height / p.height };
  }, selector);
}

/** Share of pixels inside a page-share box matching `test(r, g, b)`, with a small inset. */
function boxShare(rgba, width, height, share, test) {
  const inset = 0.15;
  const x0 = Math.round((share.x + share.w * inset) * width);
  const y0 = Math.round((share.y + share.h * inset) * height);
  const x1 = Math.round((share.x + share.w * (1 - inset)) * width);
  const y1 = Math.round((share.y + share.h * (1 - inset)) * height);
  let hits = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      if (test(rgba[i], rgba[i + 1], rgba[i + 2])) hits++;
    }
  }
  return hits / Math.max(1, (x1 - x0) * (y1 - y0));
}

async function imagesCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const file = path.join(fixtures, "translation-bilingual-fixture.pdf");
  const red = createCanvas(200, 100);
  const redContext = red.getContext("2d");
  redContext.fillStyle = "#e01010";
  redContext.fillRect(0, 0, 200, 100);
  const redFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gate-")), "red.png");
  fs.writeFileSync(redFile, red.toBuffer("image/png"));

  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await openPdf(page, file, 1);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Image", exact: true }).click();
  await (await chooser).setFiles(redFile);
  const image = page.getByRole("group", { name: "Image" });
  const placed = await image.boundingBox();
  await page.mouse.move(placed.x + placed.width / 2, placed.y + placed.height / 2);
  await page.mouse.down();
  await page.mouse.move(placed.x + placed.width / 2 - 120, placed.y + placed.height / 2 + 140, { steps: 10 });
  await page.mouse.up();
  const moved = await image.boundingBox();
  assert.ok(Math.abs(moved.x - (placed.x - 120)) < 3 && Math.abs(moved.y - (placed.y + 140)) < 3, "image moves with the pointer");
  const imageShare = await shareOf(page, '[role="group"][aria-label="Image"]');

  await page.getByRole("button", { name: "Signature", exact: true }).click();
  const pad = await page.getByLabel("Signature drawing area").boundingBox();
  await page.mouse.move(pad.x + 40, pad.y + 120);
  await page.mouse.down();
  for (let i = 0; i <= 30; i++) {
    await page.mouse.move(pad.x + 40 + i * 10, pad.y + 120 - Math.sin(i / 3) * 50);
  }
  await page.mouse.up();
  await page.getByRole("button", { name: "Add signature" }).click();
  await page.getByRole("group", { name: "Signature" }).waitFor();
  const signatureShare = await shareOf(page, '[role="group"][aria-label="Signature"]');

  const exported = await exportPdf(page);
  const original = new Uint8Array(fs.readFileSync(file));
  assert.equal(await pageText(exported, 1), await pageText(original, 1), "inserting images leaves the page text as it was");
  const doc = await pdfjs.getDocument({ data: exported.slice(), verbosity: 0 }).promise;
  const viewport = (await doc.getPage(2)).getViewport({ scale: 1.5 });
  await doc.destroy();
  const [w, h] = [Math.round(viewport.width), Math.round(viewport.height)];
  const rgba = await pagePixels(exported, 1);
  const redShare = boxShare(rgba, w, h, imageShare, (r, g, b) => r > 180 && g < 80 && b < 80);
  const inkShare = boxShare(rgba, w, h, signatureShare, (r, g, b) => r + g + b < 300);
  assert.ok(redShare > 0.95, "image is drawn where it was moved (" + (redShare * 100).toFixed(1) + " % red)");
  assert.ok(inkShare > 0.01, "signature ink is drawn where it was placed (" + (inkShare * 100).toFixed(2) + " % ink)");
  console.log("IMAGES_OK image", (redShare * 100).toFixed(1), "% red at its moved place; signature", (inkShare * 100).toFixed(2), "% ink; page text unchanged");
  await page.close();
}

async function autosaveCase(browser) {
  const file = path.join(fixtures, "translation-bilingual-fixture.pdf");
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await context.newPage();
  await openPdf(page, file, 1);
  const original = new Uint8Array(await import("node:fs").then((fs) => fs.readFileSync(file)));
  const squash = (text) => text.replace(/\s+/g, "");
  const line = await lineBox(page, 0);
  line.text = await textInBox(original, 1, line.share);
  await page.getByRole("button", { name: "Whiteout" }).click();
  await dragBox(page, line.screen);
  await page.getByText("Edits kept in this browser").waitFor({ timeout: 10000 });

  await page.reload(NAVIGATION);
  await page.getByText("Continue where you left off?").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Restore edits" }).click();
  await page.locator(".mask-overlay__mask--whiteout").waitFor({ timeout: 120000 });
  const exported = await exportPdf(page);
  // The restored editor opens on the edited (second) page, where the whiteout is.
  assert.ok(!squash(await pageText(exported, 1)).includes(squash(line.text)), "restored whiteout still deletes its text");

  await page.reload(NAVIGATION);
  await page.waitForTimeout(1500);
  assert.equal(await page.getByText("Continue where you left off?").count(), 0, "an exported draft is not offered again");
  console.log("AUTOSAVE_OK whiteout kept across a reload, restored and exported; draft dropped after export");
  await context.close();
}

/** Opens a tool from the row of tools at the top and waits for its page. */
async function switchTool(page, name, toolPath) {
  await page.locator(".tool-shell__tool-switcher").getByRole("link", { name, exact: true }).click();
  await page.waitForURL((url) => url.pathname === toolPath, { waitUntil: "load", timeout: 90000 });
}

/** The open file goes along when another tool is chosen, and unexported edits come back in Edit. */
async function switchToolCase(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await context.newPage();
  // Leaving with unexported edits asks first; the visitor chooses to leave.
  page.on("dialog", (dialog) => void dialog.accept());

  await page.goto(baseUrl + "/tools/compress-pdf/", NAVIGATION);
  await page.locator("input[type=file]").setInputFiles(path.join(fixtures, "translation-bilingual-fixture.pdf"));
  await page.getByText("translation-bilingual-fixture.pdf").first().waitFor();
  await switchTool(page, "Split", "/tools/split-pdf/");
  await page.getByText("translation-bilingual-fixture.pdf").first().waitFor({ timeout: 15000 });
  assert.equal(new URL(page.url()).search, "", "the address is clean once the file is open");

  // A finished file goes along instead of the one it was made from.
  const download = page.waitForEvent("download", { timeout: 60000 });
  await page.getByRole("textbox").first().fill("2");
  await page.getByRole("button", { name: /Extract|Split|Download/ }).last().click();
  const splitName = (await download).suggestedFilename();
  await switchTool(page, "Merge", "/tools/merge-pdf/");
  await page.getByText(splitName).first().waitFor({ timeout: 15000 });

  // A tool that cannot open a PDF starts empty.
  await switchTool(page, "JPG to PDF", "/tools/jpg-to-pdf/");
  await page.locator("input[type=file]").first().waitFor({ state: "attached" });
  assert.equal(await page.getByRole("alert").count(), 0, "no error about a file the tool cannot open");

  // Handed-over files are not left in browser storage.
  await page.goto(baseUrl + "/share/", NAVIGATION);
  await page.getByText("No shared file found").waitFor({ timeout: 10000 });

  // Unexported edits: the next tool gets the file, and Edit brings the edits back.
  await openPdf(page, path.join(fixtures, "translation-bilingual-fixture.pdf"), 1);
  const line = await lineBox(page, 0);
  await page.getByRole("button", { name: "Whiteout" }).click();
  await dragBox(page, line.screen);
  await page.getByText("Edits kept in this browser").waitFor({ timeout: 10000 });
  await switchTool(page, "Compress", "/tools/compress-pdf/");
  await page.getByText("translation-bilingual-fixture.pdf").first().waitFor({ timeout: 15000 });
  await switchTool(page, "Edit PDF", "/tools/edit-hindi-pdf/");
  await page.locator(".mask-overlay__mask--whiteout").waitFor({ timeout: 60000 });
  console.log("SWITCH_TOOL_OK file carried to the next tool, finished file preferred, edits restored on return to Edit");
  await context.close();
}

/**
 * Median width of horizontal ink runs (stems) between two x positions in a band, in px; runs
 * wider than 30 px (bars, joined letters) are left out.
 */
function medianStemPx(rgba, width, x0, x1, y0, y1) {
  const runs = [];
  for (let y = y0; y < y1; y++) {
    let run = 0;
    for (let x = x0; x <= x1; x++) {
      const i = (y * width + x) * 4;
      const ink = x < x1 && rgba[i] + rgba[i + 1] + rgba[i + 2] < 384;
      if (ink) run++;
      else if (run) {
        if (run < 30) runs.push(run);
        run = 0;
      }
    }
  }
  runs.sort((a, b) => a - b);
  return runs[Math.floor(runs.length / 2)] ?? 0;
}

/** Ink width of the last word on a line band (right of the last word space), in px. */
async function lastWordInkWidth(rgba, width, x, y0, y1, size) {
  const inkAt = (col) => {
    for (let y = y0; y < y1; y++) {
      const i = (y * width + col) * 4;
      if (rgba[i] + rgba[i + 1] + rgba[i + 2] < 384) return true;
    }
    return false;
  };
  let right = width - 1;
  while (right > x && !inkAt(right)) right--;
  const wordSpace = Math.round(size * 0.2);
  let start = right;
  for (let blank = 0; start > x && blank < wordSpace; start--) blank = inkAt(start) ? 0 : blank + 1;
  return right + 1 - (start + wordSpace);
}

async function fauxBoldCase(browser) {
  const file = path.join(fixtures, "faux-bold-fixture.pdf");
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await openPdf(page, file, 0);
  await page.locator(".ocr-highlight-layer__box").first().waitFor();
  const boxes = await page.locator(".ocr-highlight-layer__box").evaluateAll((nodes) =>
    nodes.map((node) => {
      const r = node.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }),
  );
  // Lines 1 and 2 are faux bold (stroke 0.025 and 0.05 of the font size). Their last word is
  // replaced by itself reversed: same letters and length, so the line is not shrunk to fit and
  // stems compare like for like.
  for (const box of boxes.slice(1, 3)) {
    await page.mouse.click(box.x, box.y);
    await waitForTextField(page);
    await page.waitForTimeout(800);
    const last = await page.evaluate(() => {
      const field = document.activeElement;
      const keep = field.value.trimEnd().replace(/\S+$/u, "");
      field.setSelectionRange(keep.length, field.value.length);
      return field.value.trimEnd().slice(keep.length);
    });
    await page.keyboard.type([...last].reverse().join(""));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  }
  const exported = await exportPdf(page);
  if (process.env.GATE_SAVE_DIR) {
    const fs = await import("node:fs");
    fs.writeFileSync(path.join(process.env.GATE_SAVE_DIR, "faux-bold.pdf"), exported);
  }
  const scale = 4;
  const doc = await pdfjs.getDocument({ data: exported.slice(), verbosity: 0 }).promise;
  const pdfPage = await doc.getPage(1);
  const viewport = pdfPage.getViewport({ scale });
  const items = (await pdfPage.getTextContent()).items.filter((item) => item.str?.trim());
  await doc.destroy();
  const width = Math.round(viewport.width);
  const rgba = await pagePixels(exported, 0, scale);
  const sourceRgba = await pagePixels(new Uint8Array((await import("node:fs")).readFileSync(file)), 0, scale);
  const results = [];
  for (const prefix of ["Faux bold", "Heavy faux"]) {
    const item = items.find((it) => it.str.replace(/\s+/g, "").startsWith(prefix.replace(/\s+/g, "")));
    assert.ok(item, "kept words of the line are still PDF text: " + prefix);
    const [x, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    const size = item.height * scale;
    const y0 = Math.round(baseline - size * 0.7);
    const y1 = Math.round(baseline);
    // The new word is the last one on the line: the ink right of the last word space.
    const inkAt = (col) => {
      for (let y = y0; y < y1; y++) {
        const i = (y * width + col) * 4;
        if (rgba[i] + rgba[i + 1] + rgba[i + 2] < 384) return true;
      }
      return false;
    };
    let right = width - 1;
    while (right > x && !inkAt(right)) right--;
    const wordSpace = Math.round(size * 0.2);
    let start = right;
    for (let blank = 0; start > x && blank < wordSpace; start--) blank = inkAt(start) ? 0 : blank + 1;
    const newWordStart = start + wordSpace;
    const original = medianStemPx(rgba, width, Math.round(x), start, y0, y1);
    const replaced = medianStemPx(rgba, width, newWordStart, right + 1, y0, y1);
    const ratio = replaced / original;
    assert.ok(ratio > 0.85 && ratio < 1.2, prefix + ": new word stems " + replaced + " px vs original " + original + " px");
    // Faux bold keeps the regular letter shapes: the reversed word is as wide as the original
    // word, where a bold face would be wider.
    const originalWordPx = await lastWordInkWidth(sourceRgba, width, x, y0, y1, size);
    const newWordPx = right + 1 - newWordStart;
    const widthRatio = newWordPx / originalWordPx;
    assert.ok(Math.abs(widthRatio - 1) < 0.04, prefix + ": new word " + newWordPx + " px wide vs original " + originalWordPx + " px");
    results.push(prefix + " stems " + replaced + "/" + original + " px, width " + (widthRatio * 100).toFixed(1) + " %");
  }
  console.log("FAUX_BOLD_OK new word stems match the stroked original:", results.join("; "));
  await page.close();
}

/** Top and bottom of each row of ink in a box given as page-size shares, in px. */
function inkRows(rgba, width, height, share) {
  const x0 = Math.round(share.x * width);
  const x1 = Math.round((share.x + share.w) * width);
  const y0 = Math.round(share.y * height);
  const y1 = Math.round((share.y + share.h) * height);
  const rows = [];
  let start = null;
  for (let y = y0; y <= y1; y++) {
    let ink = false;
    for (let x = x0; x < x1 && !ink && y < y1; x++) {
      const i = (y * width + x) * 4;
      ink = rgba[i] + rgba[i + 1] + rgba[i + 2] < 450;
    }
    if (ink && start === null) start = y;
    if (!ink && start !== null) {
      rows.push([start, y - 1]);
      start = null;
    }
  }
  return rows;
}

async function paragraphFlowCase(browser) {
  const file = path.join(fixtures, "translation-bilingual-fixture.pdf");
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await openPdf(page, file, 1);
  // "Please approve the application after verifying all supporting" / "documents."
  const first = await lineBox(page, 3);
  const second = await lineBox(page, 4);
  const region = {
    x: first.share.x - 0.01,
    y: first.share.y - first.share.h * 0.5,
    w: 0.85 - first.share.x,
    h: second.share.y + second.share.h * 1.5 - (first.share.y - first.share.h * 0.5),
  };
  await page.mouse.click(first.screen.x + first.screen.w / 2, first.screen.y + first.screen.h / 2);
  await waitForTextField(page);
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const field = document.activeElement;
    const at = field.value.indexOf("application") + "application".length;
    field.setSelectionRange(at, at);
  });
  await page.keyboard.type(" and the attached forms", { delay: 10 });
  await page.waitForTimeout(300);
  const typed = await page.evaluate(() => document.activeElement.value);
  assert.ok(typed.endsWith("supporting documents."), "the next line of the paragraph is taken into the edit: " + typed);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  const exported = await exportPdf(page);
  const original = new Uint8Array((await import("node:fs")).readFileSync(file));
  const text = await pageText(exported, 1);
  const compact = text.replace(/\s+/g, "");
  if (planB) {
    assert.ok(compact.includes("andtheattachedformsafterverifyingallsupportingdocuments."), "Plan B keeps reflowed paragraph as PDF text");
    assert.equal(compact.split("documents.").length - 1, 1, "original second line was removed before drawing the reflowed paragraph");
  } else {
    assert.ok(!compact.includes("documents."), "the taken line is redrawn with the paragraph, not left as text");
  }
  assert.ok(compact.includes("EmployeeName:SeemaSharma"), "lines outside the paragraph keep their text");
  const doc = await pdfjs.getDocument({ data: exported.slice(), verbosity: 0 }).promise;
  const viewport = (await doc.getPage(2)).getViewport({ scale: 1.5 });
  await doc.destroy();
  const [w, h] = [Math.round(viewport.width), Math.round(viewport.height)];
  const before = inkRows(await pagePixels(original, 1), w, h, region);
  const after = inkRows(await pagePixels(exported, 1), w, h, region);
  assert.equal(after.length, before.length, "the paragraph keeps its number of lines: " + JSON.stringify(after));
  for (const [k, [top]] of before.entries()) {
    assert.ok(Math.abs(after[k][0] - top) <= 3, "line " + (k + 1) + " stays on its row (" + after[k][0] + " vs " + top + " px)");
  }
  console.log("PARAGRAPH_FLOW_OK grown line took in the next line; rows", JSON.stringify(after), "vs original", JSON.stringify(before));
  await page.close();
}

async function pageOpsCase(browser) {
  const file = path.join(fixtures, "multipage-fixture.pdf");
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await openPdf(page, file, 0);
  // Whiteout the first line (the print date) of page 1, then move page 1 after page 2.
  const date = await lineBox(page, 0);
  await page.getByRole("button", { name: "Whiteout" }).click();
  await dragBox(page, date.screen);
  await page.locator(".mask-overlay__mask--whiteout").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Pages", exact: true }).click();
  await page.getByRole("button", { name: "Move page 1 later" }).click();
  await page.getByText("Page 1 is now page 2.").waitFor();
  await page.getByRole("button", { name: "Delete page 3" }).click();
  await page.getByText("Page 3 deleted.").waitFor();
  assert.equal(await page.locator(".pages-panel__card").count(), 2, "a deleted page leaves the list");
  await page.getByRole("button", { name: "Undo" }).first().click();
  await page.waitForTimeout(500);
  assert.equal(await page.locator(".pages-panel__card").count(), 3, "Undo brings a deleted page back");
  await page.getByRole("button", { name: "Add a blank page after page 3" }).click();
  await page.getByText("Blank page added as page 4.").waitFor();

  const exported = await exportPdf(page);
  const doc = await pdfjs.getDocument({ data: exported.slice(), verbosity: 0 }).promise;
  const texts = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    texts.push(content.items.map((item) => item.str).join("").replace(/\s+/g, ""));
  }
  await doc.destroy();
  assert.equal(texts.length, 4, "four pages after a move, a deleted-and-restored page and a blank page");
  assert.ok(texts[0].startsWith("Page2of3") && texts[1].startsWith("Page1of3") && texts[2].startsWith("Page3of3"), "pages in their new order: " + texts.map((t) => t.slice(0, 8)).join(", "));
  assert.equal(texts[3], "", "the added page is blank");
  const dateText = (t) => /\d{2}\/\d{2}\/\d{4}/.test(t);
  assert.ok(!dateText(texts[1]) && dateText(texts[0]) && dateText(texts[2]), "the whiteout moved with its page");
  console.log("PAGE_OPS_OK moved, deleted and restored, added a blank page; order", texts.map((t) => t.slice(0, 8)).join(", "), "; whiteout stayed on its page");
  await page.close();
}

async function glyphRepairCase(browser) {
  // Chrome printed this fixture with subset fonts that leave the reph, conjuncts, ें and ि without
  // Unicode. The label row reads "→" only from the PDF (OCR reads it as ">"), so reading it
  // exactly shows the PDF's own text was repaired.
  const file = path.join(fixtures, "devanagari-fixture.pdf");
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await openPdf(page, file, 0);
  const expected = [
    "धर्म और क्षेत्र में गुरुजी ने ज्ञान दिया।",
    // The whole label row (pdf.js used to cut it after "क्ष", measuring conjuncts as 0 wide).
    "धर्म → reph (र्) | क्षेत्र → क्ष conjunct +े (matra above baseline) + bonus त्र conjunct | गुरुजी →ु",
    "विद्यालय में सूर्य की रोशनी आती है।",
  ];
  const read = [];
  const count = await page.locator(".ocr-highlight-layer__box").count();
  for (let i = 0; i < count; i++) {
    // Each tapped line is undone again, so every line stays in the list at its index.
    await tapLine(page, i);
    read.push(await page.evaluate(() => document.activeElement.value ?? ""));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(250);
    if (expected.every((line) => read.includes(line))) break;
  }
  for (const line of expected) assert.ok(read.includes(line), "reads as written: " + line + " (read: " + JSON.stringify(read) + ")");
  console.log("GLYPH_REPAIR_OK", expected.length, "Hindi lines read exactly from the PDF's repaired text");
  await page.close();
}

async function findReplaceFlowCase(browser) {
  const file = path.join(fixtures, "translation-bilingual-fixture.pdf");
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await openPdf(page, file, 1);
  await page.getByRole("button", { name: "Find & replace" }).click();
  await page.getByLabel("Find", { exact: true }).fill("the application");
  await page.getByLabel("Replace with").fill("the application and the attached forms");
  await page.getByRole("button", { name: /^Replace all/ }).click();
  await page.getByText(/Replaced in \d+ place/).waitFor();
  const exported = await exportPdf(page);
  const text = (await pageText(exported, 1)).replace(/\s+/g, "");
  if (planB) {
    assert.ok(text.includes("andtheattachedformsafterverifyingallsupportingdocuments."), "Plan B keeps find-replaced reflowed paragraph as PDF text");
    assert.equal(text.split("documents.").length - 1, 1, "original second line was removed before drawing the reflowed paragraph");
  } else {
    // The grown line takes in "documents." from the next line: neither stays as PDF text.
    assert.ok(!text.includes("documents."), "a longer replacement flows into the next line of its paragraph");
  }
  assert.ok(text.includes("EmployeeName:SeemaSharma"), "other lines keep their text");
  console.log("FIND_REPLACE_FLOW_OK longer replacement took in the next line of its paragraph");
  await page.close();
}

async function spellCheckCase(browser) {
  const file = path.join(fixtures, "devanagari-fixture.pdf");
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await openPdf(page, file, 0);
  const count = await page.locator(".ocr-highlight-layer__box").count();
  for (let i = 0; i < count; i++) {
    await tapLine(page, i);
    if ((await page.evaluate(() => document.activeElement.value ?? "")).startsWith("धर्म और")) break;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(200);
  }
  // Typed before the next word with no space yet: the virama must not pull the caret into it.
  await page.evaluate(() => {
    const field = document.activeElement;
    const at = field.value.indexOf("दिया");
    field.setSelectionRange(at, at);
  });
  await page.keyboard.type("कार्यलय ");
  assert.equal(
    await page.evaluate(() => document.activeElement.value),
    "धर्म और क्षेत्र में गुरुजी ने ज्ञान कार्यलय दिया।",
    "typing before a word keeps the letters in order",
  );
  const fix = page.getByRole("button", { name: "Replace कार्यलय with कार्यालय" });
  await fix.waitFor({ timeout: 20000 });
  assert.equal(await page.locator(".spelling-panel__word").count(), 1, "only the added misspelling is flagged, not the line's own words");
  await fix.click();
  await page.waitForTimeout(300);
  assert.equal(
    await page.evaluate(() => document.activeElement.value),
    "धर्म और क्षेत्र में गुरुजी ने ज्ञान कार्यालय दिया।",
    "the suggestion replaces the word",
  );
  console.log("SPELL_CHECK_OK typed word kept in order, misspelling flagged and fixed from a suggestion");
  await page.close();
}

async function lineCheckCase(browser) {
  // A digital page read straight from its text has nothing to check.
  const digital = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await openPdf(digital, path.join(fixtures, "devanagari-fixture.pdf"), 0);
  await digital.waitForTimeout(1000);
  assert.equal(await digital.getByRole("button", { name: /to check$/ }).count(), 0, "no lines to check on a digital page");
  await digital.close();
  // A scan is read by OCR: every line is listed, one at a time, highlighted on the page.
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  await openPdf(page, path.join(here, "../benchmark/notice-scanned.pdf"), 0);
  const chip = page.getByRole("button", { name: /lines? to check$/ });
  await chip.waitFor({ timeout: 60000 });
  const total = Number((await chip.innerText()).match(/\d+/)[0]);
  assert.ok(total >= 5, "a scanned page lists its OCR lines: " + total);
  await chip.click();
  const panel = page.locator(".line-check");
  assert.match(await panel.innerText(), /Read by OCR/, "the panel says where the text came from");
  assert.equal(await page.locator(".ocr-highlight-layer__box--active").count(), 1, "one line is highlighted");
  await page.waitForTimeout(500);
  const active = await page.locator(".ocr-highlight-layer__box--active").boundingBox();
  const sheet = await panel.boundingBox();
  assert.ok(active.y >= 0 && active.y + active.height <= sheet.y, "the highlighted line is in view above the panel");
  const first = await panel.locator(".line-check__text").innerText();
  await page.getByRole("button", { name: `Next 2/${total}` }).click();
  assert.notEqual(await panel.locator(".line-check__text").innerText(), first, "Next moves to another line");
  await page.getByRole("button", { name: "Edit this line" }).click();
  await page.locator("[data-edit-id]").first().waitFor({ timeout: 20000 });
  assert.equal(await panel.count(), 0, "the panel steps aside while the line is edited");
  console.log(`LINE_CHECK_OK ${total} OCR lines listed on a scan, none on a digital page; highlighted in view, Next and Edit work at 390 px`);
  await page.close();
}

async function signCase(browser) {
  const file = path.join(fixtures, "multipage-fixture.pdf");
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await page.goto(baseUrl + "/tools/sign-pdf/", NAVIGATION);
  await page.locator("input[type=file]").first().setInputFiles(file);
  await page.getByRole("button", { name: "Type", exact: true }).click();
  await page.getByLabel("Your name (Hindi or English)").fill("मनीष शर्मा");
  await page.getByRole("button", { name: "Use this signature" }).click();
  await page.getByRole("radio", { name: "Every page" }).click();
  await page.getByRole("radio", { name: "Bottom right" }).click();
  const download = page.waitForEvent("download", { timeout: 120000 });
  await page.getByRole("button", { name: /Download signed PDF/ }).click();
  const signed = new Uint8Array((await import("node:fs")).readFileSync(await (await download).path()));
  const original = new Uint8Array((await import("node:fs")).readFileSync(file));
  const doc = await pdfjs.getDocument({ data: signed.slice(), verbosity: 0 }).promise;
  assert.equal(doc.numPages, 3, "every page is kept");
  const viewport = (await doc.getPage(1)).getViewport({ scale: 1.5 });
  await doc.destroy();
  const [w, h] = [Math.round(viewport.width), Math.round(viewport.height)];
  for (let i = 0; i < 3; i++) {
    assert.equal(await pageText(signed, i), await pageText(original, i), "page text is unchanged");
    const a = await pagePixels(original, i);
    const b = await pagePixels(signed, i);
    let inCorner = 0;
    let elsewhere = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const k = (y * w + x) * 4;
        if (Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]) <= 96) continue;
        if (x > w / 2 && y > h * 0.75) inCorner++;
        else elsewhere++;
      }
    }
    assert.ok(inCorner > 200 && elsewhere === 0, "page " + (i + 1) + ": signature only at the bottom right (" + inCorner + " / " + elsewhere + " px)");
  }
  console.log("SIGN_OK typed Hindi signature on all 3 pages at the bottom right; page text unchanged");
  await page.close();
}

// Every page at a custom spot dragged on page 1, page 2 moved on its own, page 3 left unsigned.
async function signPositionsCase(browser) {
  const file = path.join(fixtures, "multipage-fixture.pdf");
  const page = await browser.newPage({ viewport: { width: 1280, height: 1800 } });
  await page.goto(baseUrl + "/tools/sign-pdf/", NAVIGATION);
  await page.locator("input[type=file]").first().setInputFiles(file);
  await page.getByRole("button", { name: "Type", exact: true }).click();
  await page.getByLabel("Your name (Hindi or English)").fill("मनीष शर्मा");
  await page.getByRole("button", { name: "Use this signature" }).click();
  await page.getByRole("radio", { name: "Every page" }).click();
  await page.getByRole("radio", { name: /Custom/ }).click();
  const dragTo = async (fx, fy) => {
    const box = await page.locator(".image-edit-overlay").boundingBox();
    const sheet = await page.locator(".sign-tool__page").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(sheet.x + sheet.width * fx, sheet.y + sheet.height * fy, { steps: 10 });
    await page.mouse.up();
  };
  await dragTo(0.25, 0.2);
  await page.getByRole("button", { name: "Next page" }).click();
  await page.getByRole("radio", { name: "This page only" }).click();
  await dragTo(0.5, 0.5);
  assert.ok(await page.getByText("Own position on this page").isVisible(), "page 2 is marked as adjusted");
  await page.getByRole("button", { name: "Next page" }).click();
  await page.locator(".image-edit-overlay").click();
  await page.getByRole("button", { name: "Remove from this page" }).click();
  assert.ok(await page.getByText("Not signed on this page").isVisible(), "page 3 is marked as unsigned");
  assert.ok(await page.getByText("2 signatures will be added.").isVisible(), "two signatures counted");
  const download = page.waitForEvent("download", { timeout: 120000 });
  await page.getByRole("button", { name: /Download signed PDF/ }).click();
  const signed = new Uint8Array((await import("node:fs")).readFileSync(await (await download).path()));
  const original = new Uint8Array((await import("node:fs")).readFileSync(file));
  const doc = await pdfjs.getDocument({ data: signed.slice(), verbosity: 0 }).promise;
  const viewport = (await doc.getPage(1)).getViewport({ scale: 1.5 });
  await doc.destroy();
  const [w, h] = [Math.round(viewport.width), Math.round(viewport.height)];
  const centres = [];
  for (let i = 0; i < 3; i++) {
    const a = await pagePixels(original, i);
    const b = await pagePixels(signed, i);
    let n = 0, sx = 0, sy = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]) <= 96) continue;
      n++; sx += x; sy += y;
    }
    centres.push(n ? [sx / n / w, sy / n / h, n] : [0, 0, 0]);
  }
  const near = ([cx, cy, n], fx, fy) => n > 200 && Math.abs(cx - fx) < 0.06 && Math.abs(cy - fy) < 0.06;
  const fmt = centres.map(([cx, cy, n]) => `(${cx.toFixed(2)}, ${cy.toFixed(2)}; ${n} px)`).join(" ");
  assert.ok(near(centres[0], 0.25, 0.2), "page 1 signature at the custom spot " + fmt);
  assert.ok(near(centres[1], 0.5, 0.5), "page 2 signature at its own spot " + fmt);
  assert.equal(centres[2][2], 0, "page 3 unsigned " + fmt);
  console.log("SIGN_POSITIONS_OK custom spot on page 1, own spot on page 2, page 3 unsigned: " + fmt);
  await page.close();
}

// A KrutiDev page with English in its own font (as real files have): PDF to Word converts only the
// KrutiDev runs and keeps the English, numbers and email exactly.
async function krutiDevMixedCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { unzipSync, strFromU8 } = require(path.join(editorModules, "fflate"));
  const { PDFDict, PDFDocument, PDFName, StandardFonts } = await import(path.join(editorModules, "@cantoo/pdf-lib/es/index.js"));
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([595, 842]);
  const kruti = await doc.embedFont(StandardFonts.Helvetica);
  const times = await doc.embedFont(StandardFonts.TimesRoman);
  sheet.drawText("rFkk dsUnz ljdkj ds deZpkfj;ksa dks le; le; ij ns; lkekU; HkÙkksa lfgr", { x: 50, y: 760, size: 12, font: kruti });
  sheet.drawText("Application No. CISF/2026/0457, Email: office@example.org", { x: 50, y: 720, size: 12, font: times });
  // pdf-lib writes font dicts at save time: rename the first font on a reloaded copy.
  const named = await PDFDocument.load(await doc.save({ useObjectStreams: false }));
  for (const [, ref] of named.getPage(0).node.Resources().lookup(PDFName.of("Font"), PDFDict).entries()) {
    const font = named.context.lookup(ref, PDFDict);
    if (String(font.get(PDFName.of("BaseFont"))) === "/Helvetica") font.set(PDFName.of("BaseFont"), PDFName.of("KrutiDev010"));
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  const pdfPath = path.join(dir, "krutidev-mixed.pdf");
  fs.writeFileSync(pdfPath, await named.save({ useObjectStreams: false }));
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await page.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
  await page.locator("input[type=file]").first().setInputFiles(pdfPath);
  const download = page.waitForEvent("download", { timeout: 120000 });
  await page.getByRole("button", { name: /Convert & download Word/ }).click();
  const docx = path.join(dir, "out.docx");
  fs.copyFileSync(await (await download).path(), docx);
  const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(docx)))["word/document.xml"]);
  const text = [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("\n");
  assert.ok(text.includes("तथा केन्द्र सरकार के कर्मचारियों को समय समय पर देय सामान्य भत्तों सहित"), "KrutiDev converted: " + text);
  assert.ok(text.includes("Application No. CISF/2026/0457, Email: office@example.org"), "English kept: " + text);
  console.log("KRUTIDEV_MIXED_OK KrutiDev line converted to Unicode; English line in its own font kept exactly");
  await page.close();
}

// A Hindi heading drawn as an image (as Word exports text with effects) beside real text: PDF to
// Word reads the image with OCR instead of dropping it.
async function textImageCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { unzipSync, strFromU8 } = require(path.join(editorModules, "fflate"));
  const { PDFDocument, StandardFonts } = await import(path.join(editorModules, "@cantoo/pdf-lib/es/index.js"));
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await page.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
  // The browser shapes the Devanagari; the image is about 600 ppi, like Word's.
  const pngBase64 = await page.evaluate(async () => {
    const face = new FontFace("GateNoto", "url(/edit/fonts/NotoSansDevanagari-Variable.ttf)");
    document.fonts.add(await face.load());
    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 220;
    const context = canvas.getContext("2d");
    context.fillStyle = "#000";
    context.font = "150px GateNoto";
    context.textBaseline = "middle";
    context.fillText("केन्द्रीय औद्योगिक सुरक्षा बल", 20, 115);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([595, 842]);
  sheet.drawText("Recruitment notice for the year 2026", { x: 60, y: 760, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) });
  const image = await doc.embedPng(Buffer.from(pngBase64, "base64"));
  sheet.drawImage(image, { x: 60, y: 700, width: 288, height: 26.4 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  const pdfPath = path.join(dir, "text-image.pdf");
  fs.writeFileSync(pdfPath, await doc.save());
  await page.locator("input[type=file]").first().setInputFiles(pdfPath);
  const download = page.waitForEvent("download", { timeout: 120000 });
  await page.getByRole("button", { name: /Convert & download Word/ }).click();
  const docx = path.join(dir, "out.docx");
  fs.copyFileSync(await (await download).path(), docx);
  const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(docx)))["word/document.xml"]);
  const text = [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("\n");
  assert.ok(text.includes("Recruitment notice for the year 2026"), "real text kept: " + text);
  assert.ok(text.includes("औद्योगिक") && text.includes("सुरक्षा"), "Hindi heading drawn as an image read: " + text);
  console.log("TEXT_IMAGE_OK Hindi heading drawn as an image read into the Word file; real text kept");
  await page.close();
}

// A ruled table (borders drawn as lines, as Word does) becomes a Word table with each value in
// its own cell.
async function wordTableCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { unzipSync, strFromU8 } = require(path.join(editorModules, "fflate"));
  const { PDFDocument, StandardFonts } = await import(path.join(editorModules, "@cantoo/pdf-lib/es/index.js"));
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  sheet.drawText("Vacancies by zone", { x: 60, y: 760, size: 14, font });
  const xs = [60, 220, 340, 460];
  const ys = [720, 696, 672, 648];
  for (const y of ys) sheet.drawLine({ start: { x: xs[0], y }, end: { x: xs[3], y }, thickness: 0.75 });
  for (const x of xs) sheet.drawLine({ start: { x, y: ys[0] }, end: { x, y: ys[3] }, thickness: 0.75 });
  const values = [["Post", "North", "South"], ["Cook", "14", "9"], ["Tailor", "2", "17"]];
  values.forEach((row, r) => row.forEach((text, c) => sheet.drawText(text, { x: xs[c] + 6, y: ys[r] - 17, size: 11, font })));
  sheet.drawText("Apply online before the last date.", { x: 60, y: 610, size: 11, font });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  const pdfPath = path.join(dir, "table.pdf");
  fs.writeFileSync(pdfPath, await doc.save());
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await page.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
  await page.locator("input[type=file]").first().setInputFiles(pdfPath);
  const download = page.waitForEvent("download", { timeout: 120000 });
  await page.getByRole("button", { name: /Convert & download Word/ }).click();
  const docx = path.join(dir, "out.docx");
  fs.copyFileSync(await (await download).path(), docx);
  const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(docx)))["word/document.xml"]);
  const cellText = (cell) => [...cell.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(" ");
  const tables = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) ?? [];
  assert.equal(tables.length, 1, "one Word table");
  const grid = (tables[0].match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) ?? []).map((row) => (row.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? []).map(cellText));
  assert.deepEqual(grid, values, "each value in its own cell");
  const before = xml.indexOf("Vacancies by zone");
  const after = xml.indexOf("Apply online before the last date.");
  assert.ok(before >= 0 && before < xml.indexOf("<w:tbl>") && after > xml.indexOf("</w:tbl>"), "paragraphs above and below the table in order");
  console.log("WORD_TABLE_OK ruled 3x3 table became a Word table with each value in its cell; text above and below kept in order");
  await page.close();
}

// A table aligned by space alone (no drawn lines) becomes a Word table without borders.
async function wordAlignedTableCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { unzipSync, strFromU8 } = require(path.join(editorModules, "fflate"));
  const { PDFDocument, StandardFonts } = await import(path.join(editorModules, "@cantoo/pdf-lib/es/index.js"));
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  sheet.drawText("Vacancies by zone", { x: 60, y: 760, size: 14, font });
  const xs = [60, 220, 340];
  const values = [["Post", "North", "South"], ["Cook", "14", "9"], ["Tailor", "2", "17"], ["Barber", "5", "6"]];
  values.forEach((row, r) => row.forEach((text, c) => sheet.drawText(text, { x: xs[c], y: 720 - r * 20, size: 11, font })));
  sheet.drawText("Apply online before the last date.", { x: 60, y: 620, size: 11, font });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  const pdfPath = path.join(dir, "aligned-table.pdf");
  fs.writeFileSync(pdfPath, await doc.save());
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await page.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
  await page.locator("input[type=file]").first().setInputFiles(pdfPath);
  const download = page.waitForEvent("download", { timeout: 120000 });
  await page.getByRole("button", { name: /Convert & download Word/ }).click();
  const docx = path.join(dir, "out.docx");
  fs.copyFileSync(await (await download).path(), docx);
  const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(docx)))["word/document.xml"]);
  const cellText = (cell) => [...cell.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(" ");
  const tables = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) ?? [];
  assert.equal(tables.length, 1, "one Word table");
  const grid = (tables[0].match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) ?? []).map((row) => (row.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? []).map(cellText));
  assert.deepEqual(grid, values, "each value in its own cell");
  const borders = tables[0].match(/<w:tblBorders>[\s\S]*?<\/w:tblBorders>/)?.[0] ?? "";
  assert.ok(borders.includes('w:val="none"') && !borders.includes('w:val="single"'), "no borders drawn");
  const before = xml.indexOf("Vacancies by zone");
  const after = xml.indexOf("Apply online before the last date.");
  assert.ok(before >= 0 && before < xml.indexOf("<w:tbl>") && after > xml.indexOf("</w:tbl>"), "paragraphs above and below the table in order");
  console.log("WORD_ALIGNED_TABLE_OK 3x4 table without lines became a borderless Word table with each value in its cell");
  await page.close();
}

// A 3-page two-column PDF with a running header, running footer with page numbers, Hindi
// paragraphs and a ruled table must convert in column-by-column reading order with the running
// header and footer appearing at most once in the body.
async function wordStructureCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { unzipSync, strFromU8 } = require(path.join(editorModules, "fflate"));
  const { headerFooterLeakage, readingOrder, score } = await import(path.join(here, "../benchmark/score.mjs"));
  const pdfPath = path.join(fixtures, "two-column-structure-fixture.pdf");
  const truthText = fs.readFileSync(path.join(fixtures, "two-column-structure-truth.txt"), "utf8");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  try {
    await page.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
    await page.locator("input[type=file]").first().setInputFiles(pdfPath);
    const download = page.waitForEvent("download", { timeout: 120000 });
    await page.getByRole("button", { name: /Convert & download Word/ }).click();
    const docx = path.join(dir, "out.docx");
    fs.copyFileSync(await (await download).path(), docx);
    const files = unzipSync(new Uint8Array(fs.readFileSync(docx)));
    const xml = strFromU8(files["word/document.xml"]);
    const bodyText = xml
      .replace(/<w:tab\/>/g, " ")
      .replace(/<\/w:p>/g, String.fromCharCode(10))
      .replace(/<[^>]+>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">");

    const wordScore = score(bodyText, truthText);
    assert.equal(wordScore.recall, 1, `expected 100% Hindi word recall, got ${wordScore.correct}/${wordScore.total}`);

    const order = readingOrder(bodyText, truthText);
    assert.equal(
      order.order,
      1,
      `expected 100% reading order across columns, got ${order.kept}/${order.totalPairs} (${(order.order * 100).toFixed(1)}%)`,
    );

    // Explicit column-order checks across all three pages.
    const markers = [
      "Quarterly Operations and Hindi Documentation Review",
      "1. Digital Archive Standards",
      "2. Devanagari Preservation",
      "3. Column Layout Verification",
      "4. Release Sign-off Checklist",
      "5. Field Station Notes",
      "6. Regional Language Note",
      "7. Summary of Findings",
      "8. Hindi Verification Sample",
      "North Division",
      "End of quarterly bulletin. Retain this copy for audit review.",
    ];
    let prev = -1;
    for (const marker of markers) {
      const idx = bodyText.indexOf(marker);
      assert.ok(idx > prev, `expected "${marker}" after previous marker (prev=${prev}, got=${idx})`);
      prev = idx;
    }

    // Table on page 3 stays a Word table with its rules. Short sections set side by side become
    // borderless layout tables (web ADR 0033); only ruled tables are counted here.
    const tables = (xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) ?? []).filter((table) => table.includes('w:val="single"'));
    assert.equal(tables.length, 1, "page 3 ruled table kept as one Word table");

    // Running header and footer must appear at most once in the body.
    const leakage = headerFooterLeakage(bodyText, [
      "Regional Engineering Bulletin - Quarterly Issue 2026",
      "Internal Circulation Copy - Page 1 of 3",
    ]);
    assert.ok(
      leakage.maxCount <= 1,
      `running header/footer leaked into body: ${JSON.stringify(leakage.items)}`,
    );

    console.log(
      `WORD_STRUCTURE_OK 3-page two-column PDF kept 100% reading order (${order.kept}/${order.totalPairs}), 100% Hindi recall (${wordScore.correct}/${wordScore.total}), table intact, header/footer body leakage=${leakage.total}`,
    );
  } finally {
    await page.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Edit PDF: a Hindi heading drawn as an image (as Word exports text with effects) becomes an
// editable line; replacing it cleans the image's pixels and draws the new text.
async function editTextImageCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { PDFDocument, StandardFonts } = await import(path.join(editorModules, "@cantoo/pdf-lib/es/index.js"));
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await page.goto(baseUrl + "/tools/edit-hindi-pdf/", NAVIGATION);
  const pngBase64 = await page.evaluate(async () => {
    const face = new FontFace("GateNoto", "url(/edit/fonts/NotoSansDevanagari-Variable.ttf)");
    document.fonts.add(await face.load());
    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 220;
    const context = canvas.getContext("2d");
    context.fillStyle = "#000";
    context.font = "150px GateNoto";
    context.textBaseline = "middle";
    context.fillText("केन्द्रीय औद्योगिक सुरक्षा बल", 20, 115);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([595, 842]);
  sheet.drawText("Recruitment notice for the year 2026", { x: 60, y: 760, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) });
  sheet.drawImage(await doc.embedPng(Buffer.from(pngBase64, "base64")), { x: 60, y: 700, width: 288, height: 26.4 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  const pdfPath = path.join(dir, "edit-text-image.pdf");
  const original = await doc.save();
  fs.writeFileSync(pdfPath, original);
  await openPdf(page, pdfPath, 0);
  // The heading arrives after the page's own text (read in the background).
  let headingBox = null;
  for (let i = 0; i < 60 && !headingBox; i++) {
    await page.waitForTimeout(500);
    const boxes = await page.locator(".ocr-highlight-layer__box").evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().toJSON()));
    const sheetBox = await page.locator(".pdf-page-canvas, .page-canvas, img[alt^='Page']").first().boundingBox().catch(() => null);
    headingBox = boxes.find((b) => sheetBox && b.y - sheetBox.y > sheetBox.height * 0.12 && b.y - sheetBox.y < sheetBox.height * 0.2) ?? (boxes.length >= 2 ? boxes.sort((a, b) => b.y - a.y)[0] : null);
  }
  assert.ok(headingBox, "the image heading became an editable line");
  await page.mouse.click(headingBox.x + headingBox.width / 2, headingBox.y + headingBox.height / 2);
  await waitForTextField(page);
  await page.waitForTimeout(700);
  const value = await page.evaluate(() => document.activeElement.value ?? "");
  assert.ok(value.includes("सुरक्षा"), "the line reads the image heading: " + value);
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("NEW HEADING 2026");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const exported = await exportPdf(page);
  if (process.env.GATE_DUMP) fs.writeFileSync(process.env.GATE_DUMP, exported);
  // Heading area at 1.5 px/pt: x 60–348 pt, top 842 − 726.4 = 115.6 pt, 26.4 pt tall.
  const w = Math.round(595 * 1.5);
  // Of the old heading's ink, how much is still dark after the edit: nearly all if it was not
  // cleaned; only where the new letters happen to cross it if it was.
  const a = await pagePixels(original, 0);
  const b = await pagePixels(exported, 0);
  let oldInk = 0;
  let kept = 0;
  let newInk = 0;
  for (let y = Math.round(113 * 1.5); y < Math.round(145 * 1.5); y++) {
    for (let x = 85; x < Math.round(352 * 1.5); x++) {
      const k = (y * w + x) * 4;
      const wasDark = a[k] + a[k + 1] + a[k + 2] < 300;
      const isDark = b[k] + b[k + 1] + b[k + 2] < 300;
      if (wasDark) oldInk++;
      if (wasDark && isDark) kept++;
      if (isDark) newInk++;
    }
  }
  const share = kept / Math.max(1, oldInk);
  assert.ok(oldInk > 300, "the original heading has ink (" + oldInk + " px)");
  assert.ok(share < 0.35 && newInk > 300, "old heading cleaned and new text drawn (" + (share * 100).toFixed(0) + " % of old ink left, new ink " + newInk + " px)");
  assert.ok((await pageText(exported, 0)).includes("Recruitment notice for the year 2026"), "the page's own text is kept");
  console.log("EDIT_TEXT_IMAGE_OK image heading became an editable line; replaced: " + (share * 100).toFixed(0) + " % of old ink left, new text drawn; page text kept");
  await page.close();
}

// Pictures (a photo, and a logo inside a table cell) are carried into the Word file in place.
async function wordPictureCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { unzipSync, strFromU8 } = require(path.join(editorModules, "fflate"));
  const { PDFDocument, StandardFonts } = await import(path.join(editorModules, "@cantoo/pdf-lib/es/index.js"));
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await page.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
  const png = async (color) =>
    Buffer.from(
      (await page.evaluate((c) => {
        const canvas = document.createElement("canvas");
        canvas.width = 200;
        canvas.height = 150;
        const context = canvas.getContext("2d");
        context.fillStyle = c;
        context.fillRect(0, 0, 200, 150);
        context.fillStyle = "#fff";
        context.fillRect(40, 40, 120, 70);
        return canvas.toDataURL("image/png");
      }, color)).split(",")[1],
      "base64",
    );
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  sheet.drawText("Candidate details", { x: 60, y: 770, size: 14, font });
  sheet.drawImage(await doc.embedPng(await png("#c0392b")), { x: 60, y: 640, width: 120, height: 90 });
  sheet.drawText("Photo above, table below.", { x: 60, y: 610, size: 11, font });
  const xs = [60, 200, 400];
  const ys = [590, 520, 490];
  for (const y of ys) sheet.drawLine({ start: { x: xs[0], y }, end: { x: xs[2], y }, thickness: 0.75 });
  for (const x of xs) sheet.drawLine({ start: { x, y: ys[0] }, end: { x, y: ys[2] }, thickness: 0.75 });
  sheet.drawImage(await doc.embedPng(await png("#1f3a93")), { x: 70, y: 525, width: 56, height: 56 });
  sheet.drawText("Office emblem", { x: 210, y: 550, size: 11, font });
  sheet.drawText("Name", { x: 70, y: 500, size: 11, font });
  sheet.drawText("Seema", { x: 210, y: 500, size: 11, font });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  const pdfPath = path.join(dir, "pictures.pdf");
  fs.writeFileSync(pdfPath, await doc.save());
  await page.locator("input[type=file]").first().setInputFiles(pdfPath);
  const download = page.waitForEvent("download", { timeout: 120000 });
  await page.getByRole("button", { name: /Convert & download Word/ }).click();
  const docx = path.join(dir, "out.docx");
  fs.copyFileSync(await (await download).path(), docx);
  const files = unzipSync(new Uint8Array(fs.readFileSync(docx)));
  const xml = strFromU8(files["word/document.xml"]);
  const media = Object.keys(files).filter((name) => name.startsWith("word/media/"));
  assert.equal(media.length, 2, "two pictures carried over: " + media.join(", "));
  const table = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/)?.[0] ?? "";
  assert.equal((table.match(/<w:drawing>/g) ?? []).length, 1, "the emblem is inside the table");
  const photoAt = xml.indexOf("<w:drawing>");
  assert.ok(xml.indexOf("Candidate details") < photoAt && photoAt < xml.indexOf("Photo above, table below."), "the photo sits between the text above and below it");
  for (const text of ["Office emblem", "Name", "Seema"]) assert.ok(table.includes(text), "table text kept: " + text);
  console.log("WORD_PICTURE_OK photo placed between its paragraphs and emblem inside its table cell; 2 pictures, table text kept");
  await page.close();
}

// A scanned table (the page is one image, no drawn lines to read): PDF to Word finds its lines in
// the image and reads each cell on its own.
async function scanTableCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { unzipSync, strFromU8 } = require(path.join(editorModules, "fflate"));
  const { PDFDocument, StandardFonts } = await import(path.join(editorModules, "@cantoo/pdf-lib/es/index.js"));
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  sheet.drawText("Vacancies by zone", { x: 60, y: 760, size: 16, font });
  const xs = [60, 240, 380, 520];
  const ys = [720, 690, 660, 630];
  for (const y of ys) sheet.drawLine({ start: { x: xs[0], y }, end: { x: xs[3], y }, thickness: 1 });
  for (const x of xs) sheet.drawLine({ start: { x, y: ys[0] }, end: { x, y: ys[3] }, thickness: 1 });
  const values = [["Post", "North", "South"], ["Cook", "14", "9"], ["Tailor", "2", "17"]];
  values.forEach((row, r) => row.forEach((text, c) => sheet.drawText(text, { x: xs[c] + 8, y: ys[r] - 21, size: 14, font })));
  // Scan it: render the page and make a PDF of just that image.
  const scale = 3;
  const pixels = await pagePixels(await doc.save(), 0, scale);
  const canvas = createCanvas(595 * scale, 842 * scale);
  const imageData = canvas.getContext("2d").createImageData(595 * scale, 842 * scale);
  imageData.data.set(pixels);
  canvas.getContext("2d").putImageData(imageData, 0, 0);
  const scan = await PDFDocument.create();
  const scanPage = scan.addPage([595, 842]);
  scanPage.drawImage(await scan.embedJpg(canvas.toBuffer("image/jpeg")), { x: 0, y: 0, width: 595, height: 842 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  const pdfPath = path.join(dir, "scan-table.pdf");
  fs.writeFileSync(pdfPath, await scan.save());
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await page.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
  await page.locator("input[type=file]").first().setInputFiles(pdfPath);
  const download = page.waitForEvent("download", { timeout: 180000 });
  await page.getByRole("button", { name: /Convert & download Word/ }).click();
  const docx = path.join(dir, "out.docx");
  fs.copyFileSync(await (await download).path(), docx);
  const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(docx)))["word/document.xml"]);
  const cellText = (cell) => [...cell.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(" ").trim();
  const tables = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) ?? [];
  assert.equal(tables.length, 1, "one Word table from the scan");
  const grid = (tables[0].match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) ?? []).map((row) => (row.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? []).map(cellText));
  assert.deepEqual(grid, values, "each scanned value read into its own cell");
  assert.ok(xml.indexOf("Vacancies by zone") >= 0 && xml.indexOf("Vacancies by zone") < xml.indexOf("<w:tbl>"), "heading above the table");
  console.log("SCAN_TABLE_OK scanned 3x3 table found in the image and each cell read into its own Word cell");
  await page.close();
}

// A scanned Hindi notice carrying an invisible (3 Tr) English-only OCR junk layer: PDF to Word
// must ignore the junk layer, read the page with Hindi+English OCR, and recover the notice's Hindi.
async function invisibleEnglishOcrCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { readOutput, score } = await import(path.join(here, "../benchmark/score.mjs"));
  const pdfPath = path.join(fixtures, "invisible-english-ocr-fixture.pdf");
  const truthText = fs.readFileSync(path.join(here, "../benchmark/ground-truth.txt"), "utf8");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  try {
    await page.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
    await page.locator("input[type=file]").first().setInputFiles(pdfPath);
    // A locator, not waitForFunction: the site's CSP forbids evaluating code in the page.
    await page.locator(".utility-tool__note", { hasText: /1 of 1 pages look scanned/ }).waitFor({ timeout: 15000 });
    const download = page.waitForEvent("download", { timeout: 180000 });
    await page.getByRole("button", { name: /Convert & download Word/ }).click();
    const docx = path.join(dir, "out.docx");
    fs.copyFileSync(await (await download).path(), docx);
    const bodyText = await readOutput(docx);
    const wordScore = score(bodyText, truthText);
    assert.ok(
      wordScore.recall >= 0.9,
      `expected >=90% Hindi recall on scanned notice with invisible English OCR junk, got ${wordScore.correct}/${wordScore.total} (${(wordScore.recall * 100).toFixed(1)}%)`,
    );
    assert.ok(!bodyText.includes("6Rqlull") && !bodyText.includes("tluNeII;T"), "invisible English-OCR junk must not appear in output");
    console.log(
      `INVISIBLE_OCR_OK ignored invisible English-OCR junk layer and recovered ${wordScore.correct}/${wordScore.total} Hindi words (${(wordScore.recall * 100).toFixed(1)}% recall)`,
    );
  } finally {
    await page.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// A scanned Hindi notice whose raster image is rotated 90° CCW inside a portrait page (/Rotate 0):
// both PDF to Word and the editor must detect the sideways orientation, read it upright, map
// editor highlight boxes back onto the rotated ink, and lay out upright paragraphs in Word.
async function rotatedScanCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { unzipSync, strFromU8 } = require(path.join(editorModules, "fflate"));
  const { readOutput, score } = await import(path.join(here, "../benchmark/score.mjs"));
  const pdfPath = path.join(fixtures, "rotated-scanned-fixture.pdf");
  const truthText = fs.readFileSync(path.join(here, "../benchmark/ground-truth.txt"), "utf8");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  try {
    // 1. PDF to Word
    await page.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
    await page.locator("input[type=file]").first().setInputFiles(pdfPath);
    await page.locator(".utility-tool__note", { hasText: /1 of 1 pages look scanned/ }).waitFor({ timeout: 15000 });
    const download = page.waitForEvent("download", { timeout: 180000 });
    await page.getByRole("button", { name: /Convert & download Word/ }).click();
    const docx = path.join(dir, "rotated.docx");
    fs.copyFileSync(await (await download).path(), docx);
    const bodyText = await readOutput(docx);
    const wordScore = score(bodyText, truthText);
    assert.ok(
      wordScore.recall >= 0.85,
      `expected >=85% Hindi recall on rotated-scanned-fixture.pdf, got ${wordScore.correct}/${wordScore.total} (${(wordScore.recall * 100).toFixed(1)}%)`,
    );
    const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(docx)))["word/document.xml"]);
    const fontHalfPts = [...xml.matchAll(/<w:sz w:val="(\d+)"/g)].map((m) => Number(m[1]));
    const maxFontPt = fontHalfPts.length ? Math.max(...fontHalfPts) / 2 : 0;
    assert.ok(maxFontPt > 0 && maxFontPt <= 40, `expected upright font sizes in Word (<=40pt), got max ${maxFontPt}pt`);

    // 2. Editor: sideways lines are not offered for editing (a replacement would be drawn
    // upright across them); the page says to turn it, and once turned it reads upright.
    await page.goto(baseUrl + "/tools/edit-hindi-pdf/" + (planB ? "?planB=1" : ""), NAVIGATION);
    await page.locator("input[type=file]").setInputFiles(pdfPath);
    await page.getByText("This page's text is sideways").waitFor({ timeout: 180000 });
    const sidewaysBoxes = await page.locator(".ocr-highlight-layer__box").count();
    assert.equal(sidewaysBoxes, 0, "no editable boxes while the page is sideways");
    await page.getByRole("button", { name: "Pages", exact: true }).click();
    await page.getByRole("button", { name: "Turn page 1 clockwise" }).click();
    await page.getByRole("button", { name: "Pages", exact: true }).click();
    await page.getByText("Edit text — click any line").waitFor({ timeout: 180000 });
    const boxes = page.locator(".ocr-highlight-layer__box");
    await boxes.first().waitFor({ timeout: 180000 });
    const count = await boxes.count();
    let hindiBoxes = 0;
    let wideBoxes = 0;
    for (let i = 0; i < count; i += 1) {
      const title = (await boxes.nth(i).getAttribute("title")) ?? "";
      if (/[\u0900-\u097F]/u.test(title)) hindiBoxes += 1;
      const b = await boxes.nth(i).boundingBox();
      if (b && b.width > b.height) wideBoxes += 1;
    }
    assert.ok(hindiBoxes >= 10, `expected >=10 Hindi lines after turning the page, got ${hindiBoxes}`);
    assert.ok(wideBoxes >= Math.floor(count * 0.8), `expected upright boxes after turning, got ${wideBoxes}/${count}`);
    console.log(
      `ROTATED_SCAN_OK wordRecall=${wordScore.correct}/${wordScore.total} (${(wordScore.recall * 100).toFixed(1)}%), maxFont=${maxFontPt}pt, sideways notice with 0 boxes; after turning ${count} lines (hindi=${hindiBoxes}, upright=${wideBoxes})`,
    );
  } finally {
    await page.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// A scanned Hindi exam calendar: each date cell holds Latin digits and a Hindi weekday, which
// neither OCR model reads alone (Hindi drops the 1 of 14, English turns सोमवार into THAR).
async function scannedCalendarCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { readOutput } = await import(path.join(here, "../benchmark/score.mjs"));
  const pdfPath = path.join(fixtures, "scanned-calendar-fixture.pdf");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  try {
    await page.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
    await page.locator("input[type=file]").first().setInputFiles(pdfPath);
    const download = page.waitForEvent("download", { timeout: 180000 });
    await page.getByRole("button", { name: /Convert & download Word/ }).click();
    const docx = path.join(dir, "calendar.docx");
    fs.copyFileSync(await (await download).path(), docx);
    const text = await readOutput(docx);
    const dates = [
      "14.03.2026 (शनिवार)", "17.03.2026 (मंगलवार)", "22.03.2026 (रविवार)", "26.03.2026 (बृहस्पतिवार)",
      "30.03.2026 (सोमवार)", "03.04.2026 (शुक्रवार)", "08.04.2026 (बुधवार)",
    ];
    const exact = dates.filter((date) => text.includes(date));
    // 1 of 7 before word-by-word cell merging; the one left is Hindi OCR misreading बृहस्पतिवार.
    assert.ok(exact.length >= 6, `expected >=6/7 date cells exact, got ${exact.length}: missing ${dates.filter((d) => !exact.includes(d)).join(", ")}`);
    // Serial numbers: each model alone was too unsure of "6"; both read it the same.
    const lines = text.split("\n").map((line) => line.trim());
    const serials = ["1", "2", "3", "4", "5", "6", "7"].filter((n) => lines.includes(n));
    assert.equal(serials.length, 7, `expected serial numbers 1-7, got ${serials.join(",")}`);
    console.log(`SCANNED_CALENDAR_OK ${exact.length}/${dates.length} date cells exact, ${serials.length}/7 serial numbers on a 150 dpi scan`);
  } finally {
    await page.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Sparse invisible (3 Tr) Devanagari layer over a full scan must fall back to OCR, while a full,
// accurate invisible Devanagari layer over the same scan must be kept without full-page OCR.
async function sparseInvisibleDevanagariCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { readOutput, score } = await import(path.join(here, "../benchmark/score.mjs"));
  const sparsePath = path.join(fixtures, "sparse-invisible-devanagari-fixture.pdf");
  const fullPath = path.join(fixtures, "full-invisible-devanagari-fixture.pdf");
  const truthText = fs.readFileSync(path.join(here, "../benchmark/ground-truth.txt"), "utf8");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-"));
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  try {
    // 1. Sparse invisible Devanagari -> PDF to Word runs OCR and recovers the notice
    await page.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
    await page.locator("input[type=file]").first().setInputFiles(sparsePath);
    await page.locator(".utility-tool__note", { hasText: /1 of 1 pages look scanned/ }).waitFor({ timeout: 15000 });
    const sparseDownload = page.waitForEvent("download", { timeout: 180000 });
    await page.getByRole("button", { name: /Convert & download Word/ }).click();
    const sparseDocx = path.join(dir, "sparse.docx");
    fs.copyFileSync(await (await sparseDownload).path(), sparseDocx);
    const sparseText = await readOutput(sparseDocx);
    const sparseScore = score(sparseText, truthText);
    assert.ok(
      sparseScore.recall >= 0.9,
      `expected >=90% Hindi recall after rejecting sparse invisible Devanagari layer, got ${sparseScore.correct}/${sparseScore.total} (${(sparseScore.recall * 100).toFixed(1)}%)`,
    );

    // 2. Sparse invisible Devanagari -> Editor also rejects the 2-line layer and finds full lines
    await openPdf(page, sparsePath, 0);
    const editorBoxes = await page.locator(".ocr-highlight-layer__box").count();
    assert.ok(editorBoxes >= 12, `expected >=12 lines in editor after rejecting 2-line sparse layer, got ${editorBoxes}`);

    // 3. Full invisible Devanagari -> PDF to Word keeps the layer (not marked scanned) and gets 100%
    await page.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
    await page.locator("input[type=file]").first().setInputFiles(fullPath);
    await page.getByRole("button", { name: /Convert & download Word/ }).waitFor({ timeout: 15000 });
    const scannedNoteCount = await page.locator(".utility-tool__note", { hasText: /pages look scanned/ }).count();
    assert.equal(scannedNoteCount, 0, "full invisible Devanagari layer must not be flagged as scanned");
    const fullDownload = page.waitForEvent("download", { timeout: 180000 });
    await page.getByRole("button", { name: /Convert & download Word/ }).click();
    const fullDocx = path.join(dir, "full.docx");
    fs.copyFileSync(await (await fullDownload).path(), fullDocx);
    const fullText = await readOutput(fullDocx);
    const fullScore = score(fullText, truthText);
    assert.equal(
      fullScore.correct,
      fullScore.total,
      `expected 100% recall keeping full invisible Devanagari layer, got ${fullScore.correct}/${fullScore.total}`,
    );

    console.log(
      `SPARSE_INVISIBLE_DEVANAGARI_OK sparseRecall=${sparseScore.correct}/${sparseScore.total} (${(sparseScore.recall * 100).toFixed(1)}%), editorBoxes=${editorBoxes}; fullKeptRecall=${fullScore.correct}/${fullScore.total} (100.0%)`,
    );
  } finally {
    await page.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function convertersCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { unzipSync, strFromU8 } = require(path.join(editorModules, "fflate"));
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await page.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
  await page.locator("input[type=file]").first().setInputFiles(path.join(fixtures, "devanagari-fixture.pdf"));
  let download = page.waitForEvent("download", { timeout: 240000 });
  await page.getByRole("button", { name: /Convert & download Word/ }).click();
  const docxPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gate-")), "fixture.docx");
  fs.copyFileSync(await (await download).path(), docxPath);
  const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(docxPath)))["word/document.xml"]);
  const text = [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("\n");
  for (const line of ["धर्म और क्षेत्र में गुरुजी ने ज्ञान दिया।", "विद्यालय में सूर्य की रोशनी आती है।", "धर्म → reph (र्) | क्षेत्र → क्ष"]) {
    assert.ok(text.includes(line), "the Word file has the PDF's text: " + line);
  }
  await page.goto(baseUrl + "/tools/word-to-pdf/", NAVIGATION);
  await page.locator("input[type=file]").first().setInputFiles(docxPath);
  await page.locator(".word-to-pdf__preview section.docx").first().waitFor({ timeout: 60000 });
  download = page.waitForEvent("download", { timeout: 240000 });
  await page.getByRole("button", { name: "Download image PDF", exact: true }).click();
  const pdf = new Uint8Array(fs.readFileSync(await (await download).path()));
  const doc = await pdfjs.getDocument({ data: pdf.slice(), verbosity: 0 }).promise;
  const pages = doc.numPages;
  await doc.destroy();
  const rgba = await pagePixels(pdf, 0);
  let ink = 0;
  for (let i = 0; i < rgba.length; i += 4) if (rgba[i] + rgba[i + 1] + rgba[i + 2] < 300) ink++;
  assert.ok(pages >= 1 && ink > 5000, "the PDF from the Word file has its text drawn (" + ink + " dark px)");
  console.log("CONVERTERS_OK PDF to Word kept the Hindi text exactly; Word to PDF made", pages, "pages");
  await page.close();
}

async function fillFormCase(browser) {
  const fs = await import("node:fs");
  const { PDFDocument, PDFName } = await import(path.join(editorModules, "@cantoo/pdf-lib/es/index.js"));
  const file = path.join(fixtures, "form-fixture.pdf");
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await page.goto(baseUrl + "/tools/fill-pdf-form/", NAVIGATION);
  await page.locator("input[type=file]").first().setInputFiles(file);
  const side = page.locator(".fill-form__list");
  await side.getByLabel("Full name").fill("मनीष शर्मा");
  await side.getByLabel("applicant.address").fill("12, गांधी मार्ग\nलखनऊ");
  await side.getByLabel("applicant.city").fill("Lucknow");
  await side.getByLabel("applicant.agree").check();
  await side.getByLabel("Other").check();
  await side.getByLabel("applicant.state").selectOption("Bihar");
  await side.getByLabel("applicant.languages").selectOption(["Hindi", "Urdu"]);
  assert.equal(await page.locator(".fill-form__overlay").first().inputValue(), "मनीष शर्मा", "the on-page box shows the answer");
  // Page 2 is turned 90 degrees with its field: the on-page box must read upright.
  await page.getByRole("button", { name: "Next page" }).click();
  await side.getByLabel("Remarks").fill("सब ठीक है");
  const remarksBox = page.locator(".fill-form__overlay").first();
  assert.equal(await remarksBox.inputValue(), "सब ठीक है");
  assert.equal(await remarksBox.evaluate((el) => getComputedStyle(el).transform), "none", "the turned field's box is upright on screen");
  const download = page.waitForEvent("download", { timeout: 120000 });
  await page.getByRole("button", { name: /Download filled PDF/ }).click();
  const filled = new Uint8Array(fs.readFileSync(await (await download).path()));
  const form = (await PDFDocument.load(filled)).getForm();
  assert.equal(form.getTextField("applicant.name").getText(), "मनीष शर्मा", "the Hindi answer is stored as Unicode");
  assert.equal(form.getTextField("applicant.address").getText(), "12, गांधी मार्ग\nलखनऊ");
  assert.equal(form.getTextField("applicant.city").getText(), "Lucknow");
  assert.ok(form.getCheckBox("applicant.agree").isChecked(), "the box is ticked");
  assert.equal(form.getRadioGroup("applicant.category").getSelected(), "Other");
  assert.deepEqual(form.getDropdown("applicant.state").getSelected(), ["Bihar"]);
  assert.deepEqual(form.getOptionList("applicant.languages").getSelected(), ["Hindi", "Urdu"], "both list choices are selected");
  assert.equal(form.getTextField("applicant.remarks").getText(), "सब ठीक है");
  assert.equal(String(form.acroForm.dict.get(PDFName.of("NeedAppearances"))), "false", "viewers keep the drawn Hindi");
  // The Hindi answer is drawn in its box: ink inside the name field, none outside the fields.
  const original = new Uint8Array(fs.readFileSync(file));
  const a = await pagePixels(original, 0, 2);
  const b = await pagePixels(filled, 0, 2);
  const doc = await pdfjs.getDocument({ data: filled.slice(), verbosity: 0 }).promise;
  const w = Math.round((await doc.getPage(1)).getViewport({ scale: 2 }).width);
  await doc.destroy();
  const inBox = (x0, y0, x1, y1) => {
    let n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = (y * w + x) * 4;
      if (b[k] + b[k + 1] + b[k + 2] < 300 && a[k] + a[k + 1] + a[k + 2] > 600) n++;
    }
    return n;
  };
  // Name field: x 200–520 pt, top 842-724 = 118 pt, height 24 pt; at 2 px/pt.
  const nameInk = inBox(400, 236, 1040, 284);
  assert.ok(nameInk > 300, "the Hindi name is drawn in its field (" + nameInk + " px)");
  // The turned field: user space x 76–100, y 160–480 pt shows at x 160–480, y 76–100 pt on screen.
  const a2 = await pagePixels(original, 1, 2);
  const b2 = await pagePixels(filled, 1, 2);
  const w2 = 842 * 2;
  const band = (x0, y0, x1, y1) => {
    let n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = (y * w2 + x) * 4;
      if (b2[k] + b2[k + 1] + b2[k + 2] < 300 && a2[k] + a2[k + 1] + a2[k + 2] > 600) n++;
    }
    return n;
  };
  const remarksInk = band(324, 156, 956, 196);
  // Upright Devanagari has its headline (shirorekha) as one long dark row; turned text has none.
  let headline = 0;
  for (let y = 156; y < 196; y++) {
    let run = 0;
    for (let x = 324; x < 956; x++) {
      const k = (y * w2 + x) * 4;
      run = b2[k] + b2[k + 1] + b2[k + 2] < 300 ? run + 1 : 0;
      headline = Math.max(headline, run);
    }
  }
  assert.ok(remarksInk > 300 && headline > 20, "the turned field's Hindi answer reads upright (" + remarksInk + " px, headline " + headline + " px)");
  console.log("FILL_FORM_OK Hindi and English answers stored, Hindi drawn in its box (" + nameInk + " px), box, radio, dropdown and list set; turned field upright (headline " + headline + " px)");
  await page.close();
}

async function planBDevanagariCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { execFileSync } = await import("node:child_process");
  const { loadImage } = require(path.join(editorModules, "@napi-rs/canvas"));
  const { unzipSync, strFromU8 } = require(path.join(editorModules, "fflate"));
  const file = path.join(fixtures, "devanagari-fixture.pdf");
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await openPdf(page, file, 0);

  // Edit both canonical Hindi lines so every canonical word (reph, conjuncts, pre-base ि,
  // below/above matras) is actively rewritten by the editor rather than left untouched.
  const edits = new Map([
    ["धर्म और क्षेत्र", "सूर्य, धर्म और क्षेत्र में गुरुजी ने ज्ञान प्रकृति दिया।"],
    ["विद्यालय में सूर्य", "किताब, विद्यालय में सूर्य की रोशनी क्षितिज है।"],
  ]);
  const targets = new Map();
  const count = await page.locator(".ocr-highlight-layer__box").count();
  for (let i = 0; i < count && targets.size < edits.size; i++) {
    const box = page.locator(".ocr-highlight-layer__box").nth(i);
    await box.scrollIntoViewIfNeeded();
    const bb = await box.boundingBox();
    await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await waitForTextField(page);
    await page.waitForTimeout(400);
    const current = await page.evaluate(() => document.activeElement.value ?? "");
    for (const key of edits.keys()) {
      if (!targets.has(key) && current.startsWith(key)) targets.set(key, i);
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(200);
  }
  assert.equal(targets.size, edits.size, "found both canonical Devanagari lines");
  for (const [key, index] of targets.entries()) {
    const box = page.locator(".ocr-highlight-layer__box").nth(index);
    await box.scrollIntoViewIfNeeded();
    const bb = await box.boundingBox();
    await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await waitForTextField(page);
    await page.waitForTimeout(450);
    await page.locator("textarea:focus, input:focus").first().fill(edits.get(key));
    await page.waitForTimeout(200);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
  }

  const exported = await exportPdf(page);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plan-b-gate-"));
  try {
    const pdfPath = path.join(dir, "edited-devanagari.pdf");
    fs.writeFileSync(pdfPath, exported);

    // 1. pdftotext must return exact Unicode for every edited canonical sentence and word.
    const extracted = execFileSync("pdftotext", [pdfPath, "-"], { encoding: "utf8" });
    const normalized = extracted.replace(/\s+/g, " ");
    for (const expectedLine of edits.values()) {
      assert.ok(
        normalized.includes(expectedLine),
        "pdftotext returns exact Unicode for edited line: " + expectedLine + " (got: " + JSON.stringify(normalized.trim()) + ")",
      );
    }

    // 2. pdffonts must show a newly added embedded, subsetted CID TrueType Identity-H font with ToUnicode.
    const originalFonts = execFileSync("pdffonts", [file], { encoding: "utf8" }).trim().split("\n").slice(2);
    const exportedFonts = execFileSync("pdffonts", [pdfPath], { encoding: "utf8" }).trim().split("\n").slice(2);
    const addedFonts = exportedFonts.slice(originalFonts.length);
    const hasAddedSubset = addedFonts.some((line) =>
      line.includes("CID TrueType") && line.includes("Identity-H") && /\byes\s+yes\s+yes\b/.test(line),
    );
    assert.ok(hasAddedSubset, "pdffonts shows a newly embedded CID TrueType Identity-H subset with ToUnicode:\n" + exportedFonts.join("\n"));

    // 3. Render with Poppler (pdftoppm) and pdf.js at 150 DPI, check raw pdf.js getTextContent(),
    // and compare pixel diff.
    const dpi = 150;
    const prefix = path.join(dir, "poppler");
    execFileSync("pdftoppm", ["-png", "-r", String(dpi), "-singlefile", pdfPath, prefix]);
    const popplerImg = await loadImage(prefix + ".png");
    const popCanvas = createCanvas(popplerImg.width, popplerImg.height);
    popCanvas.getContext("2d").drawImage(popplerImg, 0, 0);
    const popRgba = popCanvas.getContext("2d").getImageData(0, 0, popplerImg.width, popplerImg.height).data;

    const doc = await pdfjs.getDocument({ data: exported.slice(), verbosity: 0 }).promise;
    const pdfPage = await doc.getPage(1);
    const textContent = await pdfPage.getTextContent();
    const pdfJsRawText = textContent.items.map((item) => item.str ?? "").join(" ").replace(/\s+/g, " ");
    const pdfJsCompact = pdfJsRawText.replace(/\s+/g, "");
    const viewport = pdfPage.getViewport({ scale: dpi / 72 });
    const jsCanvas = createCanvas(popplerImg.width, popplerImg.height);
    const jsCtx = jsCanvas.getContext("2d");
    jsCtx.fillStyle = "#ffffff";
    jsCtx.fillRect(0, 0, jsCanvas.width, jsCanvas.height);
    await pdfPage.render({ canvasContext: jsCtx, viewport }).promise;
    await doc.destroy();
    const jsRgba = jsCtx.getImageData(0, 0, jsCanvas.width, jsCanvas.height).data;

    // 4. Raw pdf.js getTextContent() must have zero Identity/CID fallback garbage (every GID mapped
    // in ToUnicode) and clean Devanagari for every edited word/conjunct.
    const cidGarbage = pdfJsRawText.match(/[\u0100-\u02FF]/g);
    assert.equal(
      cidGarbage,
      null,
      "pdf.js getTextContent() has no CID-fallback characters (found " + JSON.stringify(cidGarbage) + " in " + JSON.stringify(pdfJsRawText) + ")",
    );
    for (const token of ["सूयर्", "धमर्", "क्षेत्र", "में", "गुरुजी", "ज्ञान", "प्रकृित", "िदया।", "िकताब", "िवद्यालय", "की", "रोशनी", "िक्षितज", "है।"]) {
      assert.ok(
        pdfJsCompact.includes(token),
        "pdf.js getTextContent() maps ToUnicode for " + token + " (got: " + JSON.stringify(pdfJsRawText) + ")",
      );
    }

    // 5. Re-read exported PDF through the editor's pdf.js + ActualText extraction path: both exact
    // edited lines must appear in logical reading order.
    const reopenPage = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    try {
      await openPdf(reopenPage, pdfPath, 0);
      const reopenedLines = [];
      const reopenedCount = await reopenPage.locator(".ocr-highlight-layer__box").count();
      for (let i = 0; i < reopenedCount; i++) {
        const box = reopenPage.locator(".ocr-highlight-layer__box").nth(i);
        await box.scrollIntoViewIfNeeded();
        const bb = await box.boundingBox();
        await reopenPage.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
        await waitForTextField(reopenPage);
        await reopenPage.waitForTimeout(300);
        reopenedLines.push(await reopenPage.evaluate(() => document.activeElement.value ?? ""));
        await reopenPage.keyboard.press("Escape");
        await reopenPage.waitForTimeout(120);
        await reopenPage.keyboard.press("Control+z");
        await reopenPage.waitForTimeout(150);
      }
      for (const expectedLine of edits.values()) {
        assert.ok(
          reopenedLines.some((line) => line.replace(/\s+/g, " ").trim() === expectedLine),
          "editor ActualText path reads exact edited line: " + expectedLine + " (got: " + JSON.stringify(reopenedLines) + ")",
        );
      }
    } finally {
      await reopenPage.close();
    }

    // 6. Editor's PDF to Word on the exported Plan B PDF must contain both exact edited lines.
    const wordPage = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    try {
      await wordPage.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
      await wordPage.locator("input[type=file]").first().setInputFiles(pdfPath);
      const wordDownload = wordPage.waitForEvent("download", { timeout: 240000 });
      await wordPage.getByRole("button", { name: /Convert & download Word/ }).click();
      const docxPath = path.join(dir, "plan-b-export.docx");
      fs.copyFileSync(await (await wordDownload).path(), docxPath);
      const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(docxPath)))["word/document.xml"]);
      const wordText = [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("\n").replace(/\s+/g, " ");
      for (const expectedLine of edits.values()) {
        assert.ok(
          wordText.includes(expectedLine),
          "PDF to Word on Plan B export contains exact edited line: " + expectedLine + " (got: " + JSON.stringify(wordText) + ")",
        );
      }
    } finally {
      await wordPage.close();
    }

    // Compare pixel diff (both raw and 1px-neighborhood structural diff, allowing FreeType vs
    // Skia 1-px edge hinting while catching any missing glyph, broken conjunct, or shifted matra).
    const w = popplerImg.width;
    const h = popplerImg.height;
    const isDark = (buf, x, y) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return false;
      const idx = (y * w + x) * 4;
      return buf[idx] + buf[idx + 1] + buf[idx + 2] < 600;
    };
    const hasNearDark = (buf, x, y) => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (isDark(buf, x + dx, y + dy)) return true;
        }
      }
      return false;
    };
    let diffPx = 0;
    let structuralDiffPx = 0;
    const totalPx = w * h;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const delta = Math.abs(popRgba[i] - jsRgba[i]) + Math.abs(popRgba[i + 1] - jsRgba[i + 1]) + Math.abs(popRgba[i + 2] - jsRgba[i + 2]);
        if (delta > 120) {
          diffPx++;
          const pDark = popRgba[i] + popRgba[i + 1] + popRgba[i + 2] < 600;
          const jDark = jsRgba[i] + jsRgba[i + 1] + jsRgba[i + 2] < 600;
          if ((pDark && !hasNearDark(jsRgba, x, y)) || (jDark && !hasNearDark(popRgba, x, y))) {
            structuralDiffPx++;
          }
        }
      }
    }
    const diffShare = diffPx / totalPx;
    const structuralShare = structuralDiffPx / totalPx;
    assert.ok(diffShare < 0.015, "pdf.js and Poppler render identically (raw diff " + (diffShare * 100).toFixed(3) + " %)");
    assert.ok(structuralShare < 0.001, "pdf.js and Poppler match structurally within 1px (structural diff " + (structuralShare * 100).toFixed(4) + " %)");
    console.log("PLAN_B_DEVANAGARI_OK pdftotext, pdf.js ToUnicode, editor ActualText, and PDF to Word matched both edited canonical lines; CID/Identity-H subset embedded; pdf.js vs Poppler raw diff", (diffShare * 100).toFixed(3), "%, structural diff", (structuralShare * 100).toFixed(4), "%");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await page.close();
  }
}

async function planBOwnFontCase(browser) {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const { unzipSync, strFromU8 } = require(path.join(editorModules, "fflate"));
  const { PDFDocument, PDFDict, PDFName, PDFArray, PDFRef } = require(path.join(editorModules, "@cantoo/pdf-lib"));
  const { buildSubsetOwnFontFixtureBytes, SUBSET_FIXTURE_ORIGINAL_LINE } = await import("./make-subset-own-font-fixture.mjs");

  const collectPageFontFile2Refs = async (pdfBytes) => {
    const doc = await PDFDocument.load(pdfBytes);
    const page = doc.getPage(0);
    const fonts = page.node.Resources()?.lookup(PDFName.of("Font"), PDFDict);
    const result = new Map();
    if (!fonts) return result;
    for (const [key, val] of fonts.entries()) {
      const f = doc.context.lookup(val);
      if (!(f instanceof PDFDict)) continue;
      const sub = doc.context.lookup(f.get(PDFName.of("Subtype")));
      if (!(sub instanceof PDFName) || sub.decodeText() !== "Type0") continue;
      const descArr = doc.context.lookup(f.get(PDFName.of("DescendantFonts")));
      const cid = descArr instanceof PDFArray ? doc.context.lookup(descArr.get(0)) : null;
      if (!(cid instanceof PDFDict)) continue;
      const fd = doc.context.lookup(cid.get(PDFName.of("FontDescriptor")));
      if (!(fd instanceof PDFDict)) continue;
      const ff2 = fd.get(PDFName.of("FontFile2"));
      const base = doc.context.lookup(f.get(PDFName.of("BaseFont")));
      result.set(key.decodeText(), {
        baseFont: base instanceof PDFName ? base.decodeText() : "",
        fontFile2Ref: ff2 instanceof PDFRef ? ff2.toString() : null,
        toUnicodeRef: f.get(PDFName.of("ToUnicode"))?.toString() ?? null,
      });
    }
    return result;
  };

  const countDarkInkInCrop = async (pdfBytes, cropPt, dpi = 150) => {
    const doc = await pdfjs.getDocument({ data: pdfBytes.slice(), verbosity: 0 }).promise;
    const pdfPage = await doc.getPage(1);
    const viewport = pdfPage.getViewport({ scale: dpi / 72 });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await pdfPage.render({ canvasContext: ctx, viewport }).promise;
    await doc.destroy();
    const scale = dpi / 72;
    const x0 = Math.max(0, Math.floor(cropPt.x * scale));
    const y0 = Math.max(0, Math.floor(cropPt.y * scale));
    const x1 = Math.min(canvas.width, Math.ceil((cropPt.x + cropPt.w) * scale));
    const y1 = Math.min(canvas.height, Math.ceil((cropPt.y + cropPt.h) * scale));
    const data = ctx.getImageData(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)).data;
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] + data[i + 1] + data[i + 2] < 600) dark++;
    }
    return dark;
  };

  const readLineViaReopen = async (pdfPath) => {
    const reopenPage = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    try {
      await openPdf(reopenPage, pdfPath, 0);
      const lines = [];
      const count = await reopenPage.locator(".ocr-highlight-layer__box").count();
      for (let i = 0; i < count; i++) {
        const box = reopenPage.locator(".ocr-highlight-layer__box").nth(i);
        await box.scrollIntoViewIfNeeded();
        const bb = await box.boundingBox();
        await reopenPage.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
        await waitForTextField(reopenPage);
        await reopenPage.waitForTimeout(300);
        lines.push(await reopenPage.evaluate(() => document.activeElement.value ?? ""));
        await reopenPage.keyboard.press("Escape");
        await reopenPage.waitForTimeout(120);
        await reopenPage.keyboard.press("Control+z");
        await reopenPage.waitForTimeout(150);
      }
      return lines;
    } finally {
      await reopenPage.close();
    }
  };

  const readTextViaPdfToWord = async (pdfPath, docxPath) => {
    const wordPage = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    try {
      await wordPage.goto(baseUrl + "/tools/pdf-to-word/", NAVIGATION);
      await wordPage.locator("input[type=file]").first().setInputFiles(pdfPath);
      const wordDownload = wordPage.waitForEvent("download", { timeout: 240000 });
      await wordPage.getByRole("button", { name: /Convert & download Word/ }).click();
      fs.copyFileSync(await (await wordDownload).path(), docxPath);
      const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(docxPath)))["word/document.xml"]);
      return [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("\n").replace(/\s+/g, " ");
    } finally {
      await wordPage.close();
    }
  };

  const editTargetLine = async (file, matchPrefix, newText, usePlanBFlag) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    try {
      await page.goto(baseUrl + "/tools/edit-hindi-pdf/" + (usePlanBFlag ? "?planB=1" : ""), NAVIGATION);
      await page.locator("input[type=file]").setInputFiles(file);
      await page.getByText("Edit text — click any line").waitFor({ timeout: 120000 });
      await page.locator(".ocr-highlight-layer__box").first().waitFor({ timeout: 120000 });

      const count = await page.locator(".ocr-highlight-layer__box").count();
      let foundIndex = -1;
      let cropFrac = null;
      for (let i = 0; i < count; i++) {
        const box = page.locator(".ocr-highlight-layer__box").nth(i);
        await box.scrollIntoViewIfNeeded();
        const boxFrac = await page.evaluate((idx) => {
          const boxEl = document.querySelectorAll(".ocr-highlight-layer__box")[idx];
          const stage = boxEl?.closest(".ocr-highlight-layer");
          if (!boxEl || !stage) return null;
          const sr = stage.getBoundingClientRect();
          const br = boxEl.getBoundingClientRect();
          return {
            xFrac: Math.max(0, (br.left - sr.left) / sr.width - 0.01),
            yFrac: Math.max(0, (br.top - sr.top) / sr.height - 0.01),
            wFrac: Math.min(1, br.width / sr.width + 0.15),
            hFrac: Math.min(1, br.height / sr.height + 0.03),
          };
        }, i);
        const bb = await box.boundingBox();
        await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
        await waitForTextField(page);
        await page.waitForTimeout(350);
        const current = await page.evaluate(() => document.activeElement.value ?? "");
        if (current.includes(matchPrefix)) {
          foundIndex = i;
          cropFrac = boxFrac;
          await page.evaluate((value) => {
            const el = document.activeElement;
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
            setter.call(el, value);
            el.dispatchEvent(new Event("input", { bubbles: true }));
          }, newText);
          await page.waitForTimeout(250);
          await page.keyboard.press("Escape");
          await page.waitForTimeout(250);
          break;
        }
        await page.keyboard.press("Escape");
        await page.waitForTimeout(120);
        await page.keyboard.press("Control+z");
        await page.waitForTimeout(150);
      }
      assert.ok(foundIndex >= 0 && cropFrac, "found target Hindi line containing " + JSON.stringify(matchPrefix));

      const exported = await exportPdf(page);
      const doc = await pdfjs.getDocument({ data: exported.slice(), verbosity: 0 }).promise;
      const vp = (await doc.getPage(1)).getViewport({ scale: 1 });
      await doc.destroy();
      return {
        exported,
        cropPt: {
          x: cropFrac.xFrac * vp.width,
          y: cropFrac.yFrac * vp.height,
          w: cropFrac.wFrac * vp.width,
          h: cropFrac.hFrac * vp.height,
        },
      };
    } finally {
      await page.close();
    }
  };

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plan-b-own-font-gate-"));
  try {
    const editedLine = "सूर्य, धर्म और क्षेत्र में विद्यालय";

    // Part 1: Own-font positive case on mismapped-tounicode-fixture.pdf (embeds full Noto with GSUB).
    const fixtureFile = path.join(fixtures, "mismapped-tounicode-fixture.pdf");
    const origBytes = new Uint8Array(fs.readFileSync(fixtureFile));
    const origFonts = await collectPageFontFile2Refs(origBytes);
    const origHindiRefs = new Set(
      [...origFonts.entries()]
        .filter(([k]) => k.startsWith("HpeVec"))
        .map(([, info]) => info.fontFile2Ref)
        .filter(Boolean),
    );
    assert.ok(origHindiRefs.size > 0, "fixture has embedded Hindi FontFile2 stream");

    const { exported: ownExported, cropPt } = await editTargetLine(fixtureFile, "किताब, विद्यालय", editedLine, true);
    const ownPdfPath = path.join(dir, "own-font-export.pdf");
    fs.writeFileSync(ownPdfPath, ownExported);

    // 1a. Exported page must reuse the original FontFile2 stream ref (no Noto added for the edit)
    //     and must not mutate any original font dictionary.
    const exportedFonts = await collectPageFontFile2Refs(ownExported);
    for (const [key, origInfo] of origFonts.entries()) {
      const after = exportedFonts.get(key);
      assert.ok(after, "original font dict kept: " + key);
      assert.equal(after.toUnicodeRef, origInfo.toUnicodeRef, "original font ToUnicode untouched: " + key);
    }
    const addedFonts = [...exportedFonts.entries()].filter(([k]) => !origFonts.has(k));
    assert.ok(addedFonts.length > 0, "a new font dict was added for the edited line");
    for (const [key, info] of addedFonts) {
      assert.ok(
        origHindiRefs.has(info.fontFile2Ref),
        "new font " + key + " (" + info.baseFont + ") reuses original FontFile2 ref " + [...origHindiRefs].join(",") + " instead of adding a new Noto stream (got " + info.fontFile2Ref + ")",
      );
    }

    // 1b. pdf.js getTextContent() has zero CID-fallback garbage and maps every edited word cleanly.
    const doc = await pdfjs.getDocument({ data: ownExported.slice(), verbosity: 0 }).promise;
    const tc = await (await doc.getPage(1)).getTextContent();
    await doc.destroy();
    const rawText = tc.items.map((item) => item.str ?? "").join(" ");
    assert.equal(rawText.match(/[\u0100-\u02FF]/g), null, "pdf.js getTextContent() has no CID-fallback garbage");
    const compact = rawText.replace(/\s+/g, "");
    for (const token of ["सूयर्", "धमर्", "और", "क्षेत्र", "में", "िवद्यालय"]) {
      assert.ok(compact.includes(token), "pdf.js getTextContent() maps ToUnicode for " + token + " (got: " + JSON.stringify(rawText) + ")");
    }

    // 1c. Editor's ActualText reopen path reads exact edited line.
    const reopenedLines = await readLineViaReopen(ownPdfPath);
    assert.ok(
      reopenedLines.some((l) => l.replace(/\s+/g, " ").trim() === editedLine),
      "editor ActualText path reads exact own-font edited line: " + editedLine + " (got: " + JSON.stringify(reopenedLines) + ")",
    );

    // 1d. Editor's PDF to Word reads exact edited line.
    const wordText = await readTextViaPdfToWord(ownPdfPath, path.join(dir, "own-font.docx"));
    assert.ok(
      wordText.includes(editedLine),
      "PDF to Word reads exact own-font edited line: " + editedLine + " (got: " + JSON.stringify(wordText) + ")",
    );

    // 1e. Rendered crop is not blank and has similar ink to a Plan A render of the exact same edit.
    const { exported: planAExported } = await editTargetLine(fixtureFile, "किताब, विद्यालय", editedLine, false);
    const ownInk = await countDarkInkInCrop(ownExported, cropPt);
    const planAInk = await countDarkInkInCrop(planAExported, cropPt);
    assert.ok(ownInk > 200, "own-font rendered crop is not blank (dark px=" + ownInk + ")");
    const inkRatio = ownInk / Math.max(1, planAInk);
    assert.ok(
      inkRatio >= 0.55 && inkRatio <= 1.8,
      "own-font rendered crop has similar ink to Plan A (own=" + ownInk + ", planA=" + planAInk + ", ratio=" + inkRatio.toFixed(2) + ")",
    );

    // Part 2: Fallback case — subset font missing needed glyphs falls back to bundled Noto Plan B
    // and still reads back exactly.
    const subsetFixturePath = path.join(dir, "subset-missing-glyphs.pdf");
    const subsetFixtureBytes = await buildSubsetOwnFontFixtureBytes(SUBSET_FIXTURE_ORIGINAL_LINE);
    fs.writeFileSync(subsetFixturePath, subsetFixtureBytes);
    const subsetOrigFonts = await collectPageFontFile2Refs(subsetFixtureBytes);
    const subsetOrigRefs = new Set([...subsetOrigFonts.values()].map((i) => i.fontFile2Ref).filter(Boolean));

    const { exported: fallbackExported, cropPt: fbCrop } = await editTargetLine(
      subsetFixturePath,
      "कमल भारत",
      editedLine,
      true,
    );
    const fallbackPdfPath = path.join(dir, "fallback-export.pdf");
    fs.writeFileSync(fallbackPdfPath, fallbackExported);

    const fbFonts = await collectPageFontFile2Refs(fallbackExported);
    const fbAdded = [...fbFonts.entries()].filter(([k]) => !subsetOrigFonts.has(k));
    assert.ok(
      fbAdded.some(([, info]) => info.fontFile2Ref && !subsetOrigRefs.has(info.fontFile2Ref)),
      "subset missing glyphs fell back to bundled Noto Plan B (new FontFile2 stream added)",
    );

    const fbDoc = await pdfjs.getDocument({ data: fallbackExported.slice(), verbosity: 0 }).promise;
    const fbTc = await (await fbDoc.getPage(1)).getTextContent();
    await fbDoc.destroy();
    const fbRaw = fbTc.items.map((item) => item.str ?? "").join(" ");
    assert.equal(fbRaw.match(/[\u0100-\u02FF]/g), null, "fallback pdf.js getTextContent() has no CID garbage");
    for (const token of ["सूयर्", "धमर्", "और", "क्षेत्र", "में", "िवद्यालय"]) {
      assert.ok(fbRaw.replace(/\s+/g, "").includes(token), "fallback pdf.js maps " + token);
    }
    const fbReopened = await readLineViaReopen(fallbackPdfPath);
    assert.ok(
      fbReopened.some((l) => l.replace(/\s+/g, " ").trim() === editedLine),
      "fallback editor ActualText reads exact line: " + editedLine + " (got: " + JSON.stringify(fbReopened) + ")",
    );
    const fbWordText = await readTextViaPdfToWord(fallbackPdfPath, path.join(dir, "fallback.docx"));
    assert.ok(
      fbWordText.includes(editedLine),
      "fallback PDF to Word reads exact line: " + editedLine + " (got: " + JSON.stringify(fbWordText) + ")",
    );
    const fbInk = await countDarkInkInCrop(fallbackExported, fbCrop);
    assert.ok(fbInk > 200, "fallback rendered crop is not blank (dark px=" + fbInk + ")");

    console.log(
      "PLAN_B_OWN_FONT_OK own-font reused original FontFile2 ref (ink own=" +
        ownInk +
        " vs planA=" +
        planAInk +
        ", ratio=" +
        inkRatio.toFixed(2) +
        "); subset-missing-glyph fell back to Noto Plan B (ink=" +
        fbInk +
        "); pdf.js, ActualText, and PDF to Word all matched exact line",
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// The installed app offline (web ADR 0026): after the app keeps its files, with the network
// off, Edit PDF opens, edits a digital Hindi page and exports a PDF that opens again.
/** Sends what the page sends in the installed app, and returns the worker's report. */
function keepOffline(page) {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return new Promise((resolve) => {
      navigator.serviceWorker.addEventListener("message", (event) => {
        if (event.data?.type === "offline-kept") resolve(event.data);
      });
      registration.active.postMessage({ type: "keep-offline" });
    });
  });
}

async function offlineAppCase(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await context.newPage();
  await page.goto(baseUrl + "/tools/edit-hindi-pdf/", NAVIGATION);
  // A website visit (worker running, page reloaded under its control) keeps nothing.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(NAVIGATION);
  assert.equal(await page.evaluate(() => caches.has("hpe-offline")), false, "a website visitor gets no offline copy");
  const kept = await keepOffline(page);
  assert.equal(kept.failed, 0, "every offline file downloaded: " + JSON.stringify(kept));
  assert.ok(kept.downloaded >= 50, "the editor's files were kept: " + JSON.stringify(kept));
  const again = await keepOffline(page);
  assert.equal(again.downloaded, 0, "a second launch downloads nothing: " + JSON.stringify(again));

  const failed = [];
  // The app's own files and pages; analytics beacons (/cdn-cgi/rum, the tag gateway) may fail.
  page.on("requestfailed", (request) => {
    const url = new URL(request.url());
    const own = request.isNavigationRequest() || /^\/(edit|assets)\//.test(url.pathname) || url.pathname === "/manifest.webmanifest";
    if (url.origin === new URL(baseUrl).origin && own) failed.push(request.url());
  });
  await context.setOffline(true);
  await page.goto(baseUrl + "/?source=app", { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: /Edit/ }).first().waitFor({ timeout: 30000 });
  const file = path.join(fixtures, "devanagari-fixture.pdf");
  await page.goto(baseUrl + "/tools/edit-hindi-pdf/", { waitUntil: "domcontentloaded" });
  await page.locator("input[type=file]").setInputFiles(file);
  await page.locator(".ocr-highlight-layer__box").first().waitFor({ timeout: 120000 });
  await tapLine(page, 0);
  await page.keyboard.press("End");
  await page.keyboard.type(" नया");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const exported = await exportPdf(page);
  const original = new Uint8Array(await import("node:fs").then((fs) => fs.readFileSync(file)));
  const reread = await pdfjs.getDocument({ data: exported.slice(), verbosity: 0 }).promise;
  const source = await pdfjs.getDocument({ data: original.slice(), verbosity: 0 }).promise;
  assert.equal(reread.numPages, source.numPages, "offline export opens with every page");
  const share = changedShare(await pagePixels(original, 0), await pagePixels(exported, 0));
  assert.ok(share > 0, "offline export carries the edit");
  assert.deepEqual(failed, [], "no file of the site was missing offline");
  console.log("OFFLINE_APP_OK kept", kept.downloaded, "files, second launch downloaded 0; offline export", exported.length, "bytes,", (share * 100).toFixed(2) + " % of page 1 changed");
  await context.close();
}

// GATE_ONLY=fillFormCase,signCase runs only the named cases.
const only = process.env.GATE_ONLY?.split(",");
const wanted = (name) => !only || only.includes(name);
const browser = await chromium.launch({ headless: true, channel: "chrome" });
try {
  if (wanted("noOpCase")) await noOpCase(browser, "English digital page", path.join(fixtures, "translation-bilingual-fixture.pdf"), 1, [1, 3]);
  if (wanted("noOpCase")) await noOpCase(browser, "Hindi fixture page", path.join(fixtures, "devanagari-fixture.pdf"), 0, [1]);
  if (wanted("oneWordCase")) await oneWordCase(browser);
  if (wanted("boxMarksCase")) await boxMarksCase(browser);
  if (wanted("imagesCase")) await imagesCase(browser);
  if (wanted("autosaveCase")) await autosaveCase(browser);
  if (wanted("switchToolCase")) await switchToolCase(browser);
  if (wanted("fauxBoldCase")) await fauxBoldCase(browser);
  if (wanted("paragraphFlowCase")) await paragraphFlowCase(browser);
  if (wanted("pageOpsCase")) await pageOpsCase(browser);
  if (wanted("glyphRepairCase")) await glyphRepairCase(browser);
  if (wanted("findReplaceFlowCase")) await findReplaceFlowCase(browser);
  if (wanted("spellCheckCase")) await spellCheckCase(browser);
  if (wanted("lineCheckCase")) await lineCheckCase(browser);
  if (wanted("signCase")) await signCase(browser);
  if (wanted("signPositionsCase")) await signPositionsCase(browser);
  if (wanted("convertersCase")) await convertersCase(browser);
  if (wanted("krutiDevMixedCase")) await krutiDevMixedCase(browser);
  if (wanted("textImageCase")) await textImageCase(browser);
  if (wanted("editTextImageCase")) await editTextImageCase(browser);
  if (wanted("wordTableCase")) await wordTableCase(browser);
  if (wanted("wordAlignedTableCase")) await wordAlignedTableCase(browser);
  if (wanted("wordStructureCase")) await wordStructureCase(browser);
  if (wanted("wordPictureCase")) await wordPictureCase(browser);
  if (wanted("scanTableCase")) await scanTableCase(browser);
  if (wanted("scannedCalendarCase")) await scannedCalendarCase(browser);
  if (wanted("invisibleEnglishOcrCase")) await invisibleEnglishOcrCase(browser);
  if (wanted("rotatedScanCase")) await rotatedScanCase(browser);
  if (wanted("sparseInvisibleDevanagariCase")) await sparseInvisibleDevanagariCase(browser);
  if (wanted("fillFormCase")) await fillFormCase(browser);
  if (wanted("offlineAppCase")) await offlineAppCase(browser);
  if ((planB && !only) || only?.includes("planBDevanagariCase")) await planBDevanagariCase(browser);
  if ((planB && !only) || only?.includes("planBOwnFontCase")) await planBOwnFontCase(browser);
} finally {
  await browser.close();
}
