import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";

import { compressPdfToSize, extractPdfPages, mergePdfFiles } from "./pdfOps";
import { pageContents } from "./pdfPageContents";

async function pdfFile(
  text: string,
  lock?: { ownerPassword: string; userPassword: string },
): Promise<File> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([300, 300]).drawText(text, { x: 20, y: 100, font });
  if (lock) doc.encrypt(lock);
  const bytes = await doc.save({ useObjectStreams: false });
  return new File([bytes.slice().buffer], `${text}.pdf`, { type: "application/pdf" });
}

/** `text` as pdf-lib writes it in a page's content stream. */
const drawn = (text: string) =>
  [...text].map((char) => char.charCodeAt(0).toString(16).toUpperCase()).join("");

const OWNER_LOCK = { ownerPassword: "owner", userPassword: "" };

describe("locked PDFs", () => {
  it("merge keeps the pages of an owner-locked PDF", async () => {
    const merged = await mergePdfFiles([await pdfFile("LOCKED", OWNER_LOCK), await pdfFile("OPEN")]);
    expect(await pageContents(merged, 0)).toContain(drawn("LOCKED"));
    expect(await pageContents(merged, 1)).toContain(drawn("OPEN"));
  });

  it("split keeps the pages of an owner-locked PDF", async () => {
    const split = await extractPdfPages(await pdfFile("LOCKED", OWNER_LOCK), [0]);
    expect(await pageContents(split, 0)).toContain(drawn("LOCKED"));
  });

  it("merge refuses a PDF that needs a password to open", async () => {
    const secret = await pdfFile("SECRET", { ownerPassword: "owner", userPassword: "user" });
    await expect(mergePdfFiles([secret, await pdfFile("OPEN")])).rejects.toThrow(/password/i);
  });
});

describe("extractPdfPages", () => {
  it("keeps the pages asked for, in that order", async () => {
    const three = await mergePdfFiles([await pdfFile("ONE"), await pdfFile("TWO"), await pdfFile("SIX")]);
    const file = new File([three.slice().buffer], "three.pdf", { type: "application/pdf" });
    const picked = await extractPdfPages(file, [2, 0]);
    expect((await PDFDocument.load(picked)).getPageCount()).toBe(2);
    expect(await pageContents(picked, 0)).toContain(drawn("SIX"));
    expect(await pageContents(picked, 1)).toContain(drawn("ONE"));
  });

  it("refuses no pages and pages outside the document", async () => {
    const file = await pdfFile("ONE");
    await expect(extractPdfPages(file, [])).rejects.toThrow(/between 1 and 1/);
    await expect(extractPdfPages(file, [1])).rejects.toThrow(/between 1 and 1/);
  });
});

describe("compressPdfToSize", () => {
  it("makes nothing when the file already fits", async () => {
    expect(await compressPdfToSize(await pdfFile("SMALL"), 1_000_000)).toEqual({ status: "already-fits" });
  });

  it("repacks without touching the text when that is enough", async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 40; i++) doc.addPage([300, 300]);
    doc.getPage(0).drawText("KEEP", { x: 20, y: 100, font: await doc.embedFont(StandardFonts.Helvetica) });
    const loose = await doc.save({ useObjectStreams: false });
    const file = new File([loose.slice().buffer], "loose.pdf", { type: "application/pdf" });
    const result = await compressPdfToSize(file, Math.round(loose.length * 0.9));
    if (result.status !== "fits") throw new Error(result.status);
    expect(result.keepsText).toBe(true);
    expect(result.pageCount).toBe(40);
    expect(await pageContents(result.bytes, 0)).toContain(drawn("KEEP"));
  });
});
