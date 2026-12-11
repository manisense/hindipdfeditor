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
    // lastPage: entries whose truth covers several pages (the two-column fixture).
    await page.locator("#pdf-to-word-pages").fill(entry.lastPage ? `${entry.page}-${entry.lastPage}` : String(entry.page));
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
