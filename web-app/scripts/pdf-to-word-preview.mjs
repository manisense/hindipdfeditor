// PDF to Word preview: converts PDFs with the real tool in Chrome, saves each Word file, and
// renders it (docx-preview) beside the PDF page so layout, colour and fills can be compared.
//   TOOL_URL=http://127.0.0.1:5173/edit/?tool=pdf-to-word node web-app/scripts/pdf-to-word-preview.mjs out-dir a.pdf [b.pdf …]
// Writes <name>.docx, <name>.docx.png (the Word file) and <name>.pdf.png (page 1 of the PDF).
// Requires Playwright (resolvable through NODE_PATH), poppler (pdftoppm) and system Chrome.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const here = path.dirname(fileURLToPath(import.meta.url));
const editorModules = path.join(here, "../editor/node_modules");

// The Vite dev server serves the editor under /edit/; a preview build serves /tools/pdf-to-word/.
const toolUrl = process.env.TOOL_URL || "http://127.0.0.1:5173/edit/?tool=pdf-to-word";
const [outDir, ...pdfs] = process.argv.slice(2);
if (!outDir || pdfs.length === 0) {
  console.error("usage: pdf-to-word-preview.mjs out-dir a.pdf [b.pdf …]");
  process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1000, height: 1300 } });
try {
  for (const pdf of pdfs) {
    const name = path.basename(pdf, ".pdf");
    const page = await context.newPage();
    await page.goto(toolUrl, { waitUntil: "networkidle" });
    await page.locator("input[type=file]").setInputFiles(pdf);
    const download = page.waitForEvent("download", { timeout: 300000 });
    await page.getByRole("button", { name: "Convert & download Word" }).click();
    const docx = path.join(outDir, name + ".docx");
    await (await download).saveAs(docx);

    const viewer = await context.newPage();
    await viewer.setContent("<!doctype html><body style='margin:0;background:#888'><div id=out></div></body>");
    await viewer.addScriptTag({ path: path.join(editorModules, "jszip/dist/jszip.min.js") });
    await viewer.addScriptTag({ path: path.join(editorModules, "docx-preview/dist/docx-preview.min.js") });
    const base64 = fs.readFileSync(docx).toString("base64");
    await viewer.evaluate(async (data) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      await window.docx.renderAsync(bytes, document.getElementById("out"), undefined, { ignoreLastRenderedPageBreak: false });
    }, base64);
    await viewer.locator("section.docx").first().screenshot({ path: docx + ".png" });

    // The PDF page, rendered by poppler, so it does not depend on the app's own renderer.
    execFileSync("pdftoppm", ["-r", "108", "-png", "-f", "1", "-l", "1", "-singlefile", pdf, path.join(outDir, name + ".pdf")]);
    console.log("wrote", docx);
    await Promise.all([page.close(), viewer.close()]);
  }
} finally {
  await browser.close();
}
