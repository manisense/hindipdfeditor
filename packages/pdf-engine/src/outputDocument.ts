import { PDFDocument } from '@cantoo/pdf-lib';

/**
 * A pdf-lib document loaded from a copy of `sourcePdfBytes` (the source array is never changed),
 * or null when pdf-lib cannot open it.
 *
 * @param sourcePdfBytes Bytes of the opened PDF.
 */
export async function loadOutputDocument(sourcePdfBytes: Uint8Array): Promise<PDFDocument | null> {
  try {
    return await PDFDocument.load(sourcePdfBytes.slice());
  } catch {
    try {
      // Owner-password PDFs (common for government notices) open with an empty user password.
      return await PDFDocument.load(sourcePdfBytes.slice(), { ignoreEncryption: true, password: '' });
    } catch {
      return null;
    }
  }
}
