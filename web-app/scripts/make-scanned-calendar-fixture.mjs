// Writes mobile-app/fixtures/scanned-calendar-fixture.pdf: a Hindi exam calendar (ruled table of
// dates with their weekdays, like a UPPSC calendar), laid out and shaped by Chrome with the
// repo's Noto Sans Devanagari, then saved as a 150 dpi JPEG scan in a PDF. Never draws
// Devanagari with pdf-lib.
//   NODE_PATH=<dir with playwright> node web-app/scripts/make-scanned-calendar-fixture.mjs
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const here = path.dirname(fileURLToPath(import.meta.url));
const { PDFDocument } = await import(path.join(here, "../editor/node_modules/@cantoo/pdf-lib/es/index.js"));
const font = path.join(here, "../edit/fonts/NotoSansDevanagari-Variable.ttf");
const out = path.join(here, "../../mobile-app/fixtures/scanned-calendar-fixture.pdf");
const dpi = 150;
const rows = [
  ["क्र.सं.", "परीक्षा का नाम", "परीक्षा तिथि"],
  ["1", "सम्मिलित राज्य/प्रवर अधीनस्थ सेवा (प्रारम्भिक) परीक्षा-2025", "14.03.2026 (शनिवार)"],
  ["2", "सहायक अभियोजन अधिकारी (मुख्य) परीक्षा-2025", "17.03.2026 (मंगलवार)"],
  ["3", "प्रवक्ता राजकीय इण्टर कालेज (प्रारम्भिक) परीक्षा", "22.03.2026 (रविवार)"],
  ["4", "सहायक अध्यापक, प्रशिक्षित स्नातक श्रेणी परीक्षा", "26.03.2026 (बृहस्पतिवार)"],
  ["5", "कृषि सेवा (मुख्य) परीक्षा-2025", "30.03.2026 (सोमवार)"],
  ["6", "आरक्षित पदों हेतु विशेष चयन परीक्षा", "03.04.2026 (शुक्रवार)"],
  ["7", "राजकीय महाविद्यालय प्रवक्ता परीक्षा", "08.04.2026 (बुधवार)"],
];
const html = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:N;src:url(file://${font})}
body{margin:0;width:595pt;height:842pt;background:#fff;font-family:N;font-size:10pt}
h1{font-size:13pt;text-align:center;margin:40pt 0 16pt}
table{border-collapse:collapse;margin:0 40pt;width:515pt}
td{border:0.8pt solid #000;padding:5pt 6pt;vertical-align:top}
td:first-child{width:30pt;text-align:center} td:last-child{width:140pt}
</style><h1>उत्तर प्रदेश लोक सेवा आयोग — परीक्षा कार्यक्रम 2026</h1><table>${rows
  .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
  .join("")}</table>`;
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const scale = dpi / 72;
const page = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: scale * 0.75 });
await page.setContent(html, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
const png = await page.screenshot({ type: "jpeg", quality: 70, clip: { x: 0, y: 0, width: 794, height: 1123 } });
await browser.close();
const pdf = await PDFDocument.create();
const p = pdf.addPage([595, 842]);
p.drawImage(await pdf.embedJpg(png), { x: 0, y: 0, width: 595, height: 842 });
fs.writeFileSync(out, await pdf.save());
console.log("wrote", path.relative(process.cwd(), out));
