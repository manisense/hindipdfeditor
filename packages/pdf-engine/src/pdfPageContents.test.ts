import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { expect, it } from "vitest";

import { pageContents } from "./pdfPageContents";

it("decrypts the content of an owner-locked page", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([300, 300]).drawText("LOCKED", { x: 20, y: 100, font });
  doc.encrypt({ ownerPassword: "owner", userPassword: "" });
  const bytes = await doc.save({ useObjectStreams: false });
  expect(await pageContents(bytes, 0)).toContain("Tj");
});
