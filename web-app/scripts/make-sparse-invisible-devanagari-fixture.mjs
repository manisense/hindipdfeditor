// Generates two committed fixtures derived from web-app/benchmark/notice-scanned.pdf (never
// mutating the source PDF and never calling pdf-lib drawText() for Devanagari):
//   1. mobile-app/fixtures/sparse-invisible-devanagari-fixture.pdf
//      Adds a sparse invisible (3 Tr) Devanagari GlyphLessFont layer carrying only 2 heading lines
//      over the full scanned Hindi notice, reproducing scans whose invisible OCR layer missed ~95%
//      of the page. Both the editor and PDF to Word must reject the sparse layer and run OCR.
//   2. mobile-app/fixtures/full-invisible-devanagari-fixture.pdf
//      Adds a complete, accurate invisible (3 Tr) Devanagari GlyphLessFont layer covering all 18
//      visual lines of web-app/benchmark/ground-truth.txt at the exact visual coordinates of
//      notice-scanned.pdf. Both the editor and PDF to Word must keep this good invisible layer
//      without running full-page OCR.
//   node web-app/scripts/make-sparse-invisible-devanagari-fixture.mjs
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const editorDir = path.join(here, "../editor");
const require = createRequire(path.join(editorDir, "package.json"));
const {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFOperator,
  PDFOperatorNames,
  PDFString,
  TextRenderingMode,
  beginText,
  endText,
  popGraphicsState,
  pushGraphicsState,
  setTextMatrix,
  setTextRenderingMode,
} = require("@cantoo/pdf-lib");

const scannedPath = path.join(here, "../benchmark/notice-scanned.pdf");
const sparseOutPath = path.join(here, "../../mobile-app/fixtures/sparse-invisible-devanagari-fixture.pdf");
const fullOutPath = path.join(here, "../../mobile-app/fixtures/full-invisible-devanagari-fixture.pdf");

// Exact 18 visual lines of web-app/benchmark/ground-truth.txt positioned at notice-scanned.pdf's
// visual line coordinates (PDF user space, bottom-left origin).
const FULL_NOTICE_LINES = [
  { x: 62, y: 763, w: 277, h: 9, text: "नमूना दस्तावेज़ — केवल परीक्षण के लिए / Sample document for testing only" },
  { x: 279, y: 721, w: 38, h: 17, text: "सूचना" },
  { x: 221, y: 699, w: 154, h: 12, text: "विद्यालय प्रबंधन समिति, आदर्श नगर" },
  { x: 57, y: 670, w: 481, h: 12, text: "पत्रांक: वि.प्र.स./२०२६/४७ दिनांक: 12/11/2026" },
  { x: 57, y: 639, w: 477, h: 12, text: "सभी अभिभावकों को सूचित किया जाता है कि विद्यालय का वार्षिक कार्यक्रम शुक्रवार, २८ नवंबर को प्रातः १० बजे" },
  { x: 57, y: 620, w: 458, h: 12, text: "से आयोजित होगा। कार्यक्रम में छात्र-छात्राओं की सांस्कृतिक प्रस्तुतियाँ, विज्ञान प्रदर्शनी और पुरस्कार वितरण" },
  { x: 57, y: 600, w: 25, h: 12, text: "होगा।" },
  { x: 57, y: 570, w: 471, h: 12, text: "कक्षा ९ से १२ के विद्यार्थी अपना पहचान पत्र साथ लाएँ। जिन विद्यार्थियों ने अभी तक शुल्क जमा नहीं किया है, वे" },
  { x: 57, y: 550, w: 413, h: 12, text: "कार्यालय में संपर्क करें। आर्थिक रूप से कमज़ोर परिवारों के लिए छात्रवृत्ति के फ़ॉर्म भी उपलब्ध हैं।" },
  { x: 64, y: 515, w: 339, h: 12, text: "कार्यक्रम समय स्थान" },
  { x: 64, y: 489, w: 373, h: 12, text: "स्वागत और दीप प्रज्वलन 10:00 मुख्य सभागार" },
  { x: 64, y: 463, w: 386, h: 12, text: "विज्ञान प्रदर्शनी 11:30 प्रयोगशाला भवन" },
  { x: 64, y: 438, w: 359, h: 12, text: "पुरस्कार वितरण 01:00 खेल मैदान" },
  { x: 57, y: 402, w: 456, h: 12, text: "अधिक जानकारी के लिए श्री राजेंद्र प्रसाद त्रिपाठी (प्रधानाचार्य) से फ़ोन नंबर 98765 43210 पर संपर्क करें।" },
  { x: 57, y: 383, w: 456, h: 12, text: "ज़रूरी सूचनाएँ विद्यालय की वेबसाइट और WhatsApp समूह पर भी दी जाएँगी। अतः सभी से अनुरोध है कि" },
  { x: 57, y: 364, w: 67, h: 12, text: "समय पर पहुँचें।" },
  { x: 493, y: 327, w: 46, h: 12, text: "प्रधानाचार्य" },
  { x: 393, y: 308, w: 145, h: 12, text: "आदर्श उच्चतर माध्यमिक विद्यालय" },
];

function hex4(n) {
  return (n & 0xffff).toString(16).toUpperCase().padStart(4, "0");
}

function encodeUtf16BeHex(text) {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    out += hex4(text.charCodeAt(i));
  }
  return out;
}

function registerGlyphLessType0Font(doc, lines) {
  const ctx = doc.context;
  const codes = new Set();
  for (const line of lines) {
    const nfc = line.text.normalize("NFC");
    for (let i = 0; i < nfc.length; i += 1) {
      codes.add(nfc.charCodeAt(i));
    }
  }
  const LF = String.fromCharCode(10);
  const sorted = [...codes].sort((a, b) => a - b);
  const sections = [];
  for (let i = 0; i < sorted.length; i += 100) {
    const slice = sorted.slice(i, i + 100);
    const body = slice.map((c) => `<${hex4(c)}> <${hex4(c)}>`).join(LF);
    sections.push(`${slice.length} beginbfchar${LF}${body}${LF}endbfchar`);
  }
  const cmap = [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<0000> <FFFF>",
    "endcodespacerange",
    ...sections,
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  ].join(LF);

  const toUnicodeRef = ctx.register(ctx.flateStream(cmap));
  const fdRef = ctx.register(
    ctx.obj({
      Type: "FontDescriptor",
      FontName: PDFName.of("GlyphLessFont"),
      Flags: 4,
      FontBBox: [0, -250, 1000, 900],
      ItalicAngle: 0,
      Ascent: 880,
      Descent: -220,
      CapHeight: 700,
      StemV: 80,
    }),
  );
  const cidRef = ctx.register(
    ctx.obj({
      Type: "Font",
      Subtype: "CIDFontType2",
      BaseFont: PDFName.of("GlyphLessFont"),
      CIDSystemInfo: {
        Registry: PDFString.of("Adobe"),
        Ordering: PDFString.of("Identity"),
        Supplement: 0,
      },
      FontDescriptor: fdRef,
      DW: 500,
    }),
  );
  return ctx.register(
    ctx.obj({
      Type: "Font",
      Subtype: "Type0",
      BaseFont: PDFName.of("GlyphLessFont"),
      Encoding: PDFName.of("Identity-H"),
      DescendantFonts: [cidRef],
      ToUnicode: toUnicodeRef,
    }),
  );
}

async function buildFixture(lines, outPath) {
  const sourceBytes = fs.readFileSync(scannedPath);
  const doc = await PDFDocument.load(sourceBytes);
  const page = doc.getPage(0);
  const fontRef = registerGlyphLessType0Font(doc, lines);
  const fontKey = PDFName.of("FInvDeva");
  page.node.setFontDictionary(fontKey, fontRef);

  const ops = [
    pushGraphicsState(),
    setTextRenderingMode(TextRenderingMode.Invisible),
  ];
  for (const line of lines) {
    const nfc = line.text.normalize("NFC");
    const nominalEm = Math.max(1, nfc.length * 0.5);
    const a = line.w / nominalEm;
    const d = line.h;
    ops.push(
      beginText(),
      PDFOperator.of(PDFOperatorNames.SetFontAndSize, [fontKey, doc.context.obj(1)]),
      setTextMatrix(a, 0, 0, d, line.x, line.y),
      PDFOperator.of(PDFOperatorNames.ShowText, [PDFHexString.of(encodeUtf16BeHex(nfc))]),
      endText(),
    );
  }
  ops.push(popGraphicsState());
  page.pushOperators(...ops);

  const outBytes = await doc.save();
  fs.writeFileSync(outPath, outBytes);
  console.log(`Wrote ${path.relative(process.cwd(), outPath)} (${outBytes.length} bytes, ${lines.length} invisible Devanagari lines)`);
}

// Sparse: keep only the 2 short title lines ("सूचना" and "विद्यालय प्रबंधन समिति, आदर्श नगर").
await buildFixture(FULL_NOTICE_LINES.slice(1, 3), sparseOutPath);
await buildFixture(FULL_NOTICE_LINES, fullOutPath);
