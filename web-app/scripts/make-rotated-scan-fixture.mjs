// Generates mobile-app/fixtures/rotated-scanned-fixture.pdf: renders
// web-app/benchmark/notice-scanned.pdf (an upright scanned Hindi notice), rotates the page image
// 90 degrees counter-clockwise inside a portrait A4 page (595 x 842 pt, /Rotate 0, no text layer),
// reproducing sideways scanned documents whose text reads bottom-to-top until turned 90° clockwise.
//   node web-app/scripts/make-rotated-scan-fixture.mjs
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const editorDir = path.join(here, "../editor");
const require = createRequire(path.join(editorDir, "package.json"));
const { createCanvas } = require("@napi-rs/canvas");
const { PDFDocument } = require("@cantoo/pdf-lib");
const pdfjs = await import(path.join(editorDir, "node_modules/pdfjs-dist/legacy/build/pdf.mjs"));

const sourcePath = path.join(here, "../benchmark/notice-scanned.pdf");
const outPath = path.join(here, "../../mobile-app/fixtures/rotated-scanned-fixture.pdf");

const sourceBytes = new Uint8Array(fs.readFileSync(sourcePath));
const doc = await pdfjs.getDocument({ data: sourceBytes, verbosity: 0 }).promise;
const srcPage = await doc.getPage(1);
// Render at 3 px/pt so even after fitting the rotated image inside portrait A4 the glyphs stay
// sharp enough for clean OCR once turned upright.
const vp = srcPage.getViewport({ scale: 3 });
const upright = createCanvas(Math.round(vp.width), Math.round(vp.height));
const uctx = upright.getContext("2d");
uctx.fillStyle = "#ffffff";
uctx.fillRect(0, 0, upright.width, upright.height);
await srcPage.render({ canvasContext: uctx, viewport: vp }).promise;
srcPage.cleanup();
await doc.destroy();

// Rotate 90° counter-clockwise (270° CW): text now runs vertically bottom-to-top inside a
// portrait page, so turning the rendered page 90° clockwise brings it upright.
const rotated = createCanvas(upright.height, upright.width);
const rctx = rotated.getContext("2d");
rctx.fillStyle = "#ffffff";
rctx.fillRect(0, 0, rotated.width, rotated.height);
rctx.translate(rotated.width / 2, rotated.height / 2);
rctx.rotate((-90 * Math.PI) / 180);
rctx.drawImage(upright, -upright.width / 2, -upright.height / 2);

// Crop the rotated image vertically (which was horizontal margins on the upright notice) so the
// text block fills the portrait page cleanly without shrinking font size below readable scale.
// Original upright notice is 595 x 842 pt with ~40pt side margins and content in top ~600pt;
// after 90° CCW rotation, content occupies left ~600/842 of width and middle ~515/595 of height.
// Place it into a portrait 595 x 842 pt page (/Rotate 0), preserving exact aspect ratio.
const PAGE_W = 595;
const PAGE_H = 842;
const canvasW = Math.round(PAGE_W * 3);
const canvasH = Math.round(PAGE_H * 3);
const portrait = createCanvas(canvasW, canvasH);
const pctx = portrait.getContext("2d");
pctx.fillStyle = "#ffffff";
pctx.fillRect(0, 0, canvasW, canvasH);
// Crop tight around the ink of the rotated notice (ignoring 20px border speckle) so the notice
// fills the portrait frame cleanly without shrinking glyphs unnecessarily.
const imgData = rctx.getImageData(0, 0, rotated.width, rotated.height).data;
const edge = 24;
let minX = rotated.width;
let minY = rotated.height;
let maxX = 0;
let maxY = 0;
for (let y = edge; y < rotated.height - edge; y += 2) {
  for (let x = edge; x < rotated.width - edge; x += 2) {
    const i = (y * rotated.width + x) * 4;
    if (imgData[i] < 160 && imgData[i + 1] < 160 && imgData[i + 2] < 160) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
}
const pad = 24;
const sx = Math.max(0, minX - pad);
const sy = Math.max(0, minY - pad);
const sw = Math.min(rotated.width - sx, maxX - minX + 2 * pad);
const sh = Math.min(rotated.height - sy, maxY - minY + 2 * pad);
const margin = 48;
const fitScale = Math.min((canvasW - 2 * margin) / sw, (canvasH - 2 * margin) / sh);
const dw = sw * fitScale;
const dh = sh * fitScale;
pctx.drawImage(rotated, sx, sy, sw, sh, (canvasW - dw) / 2, (canvasH - dh) / 2, dw, dh);

// @napi-rs/canvas expects integer JPEG quality 0..100 (not 0..1).
const jpegBytes = portrait.toBuffer("image/jpeg", 92);
const outDoc = await PDFDocument.create();
const page = outDoc.addPage([PAGE_W, PAGE_H]);
const jpg = await outDoc.embedJpg(jpegBytes);
page.drawImage(jpg, { x: 0, y: 0, width: PAGE_W, height: PAGE_H });

const outBytes = await outDoc.save();
fs.writeFileSync(outPath, outBytes);
console.log(
  `Wrote ${path.relative(process.cwd(), outPath)} (${outBytes.length} bytes, ${PAGE_W}x${PAGE_H} pt, /Rotate 0, text rotated 90° CCW)`,
);
