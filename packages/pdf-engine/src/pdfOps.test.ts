import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";

import { mergePdfFiles, splitPdfFile } from "./pdfOps";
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
    const split = await splitPdfFile(await pdfFile("LOCKED", OWNER_LOCK), 1, 1);
    expect(await pageContents(split, 0)).toContain(drawn("LOCKED"));
  });

  it("merge refuses a PDF that needs a password to open", async () => {
    const secret = await pdfFile("SECRET", { ownerPassword: "owner", userPassword: "user" });
    await expect(mergePdfFiles([secret, await pdfFile("OPEN")])).rejects.toThrow(/password/i);
  });
});
