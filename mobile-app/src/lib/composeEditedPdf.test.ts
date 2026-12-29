import {
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFString,
  StandardFonts,
  decodePDFRawStream,
  degrees,
} from '@cantoo/pdf-lib';

import { composeEditedPdf } from './composeEditedPdf';

const hex = (text: string) =>
  [...text].map((char) => char.charCodeAt(0).toString(16).toUpperCase()).join('');

/** A PDF with one page per word; the word is drawn on its page. */
async function pdfWith(
  words: string[],
  prepare?: (doc: PDFDocument) => void | Promise<void>,
): Promise<string> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const word of words) doc.addPage([300, 400]).drawText(word, { x: 20, y: 100, font });
  await prepare?.(doc);
  return doc.saveAsBase64();
}

/** Every stream and string of the file, decoded, wherever it sits. */
async function everythingIn(base64: string): Promise<string> {
  const doc = await PDFDocument.load(base64);
  return doc.context
    .enumerateIndirectObjects()
    .map(([, object]) =>
      object instanceof PDFRawStream
        ? Buffer.from(decodePDFRawStream(object).decode()).toString('latin1')
        : object.toString(),
    )
    .join('\n');
}

describe('composeEditedPdf', () => {
  it('swaps the edited page and leaves no trace of its old text', async () => {
    const out = await composeEditedPdf(await pdfWith(['ONE', 'OLDTEXT', 'THREE']), [
      { kind: 'source', sourceIndex: 0 },
      { kind: 'printed', base64: await pdfWith(['NEWTEXT']), sourceIndex: 1 },
      { kind: 'source', sourceIndex: 2 },
    ]);
    const all = await everythingIn(out);
    expect((await PDFDocument.load(out)).getPageCount()).toBe(3);
    for (const word of ['ONE', 'NEWTEXT', 'THREE']) expect(all).toContain(hex(word));
    expect(all).not.toContain(hex('OLDTEXT'));
  });

  it('puts new pages where they were added', async () => {
    const out = await PDFDocument.load(
      await composeEditedPdf(await pdfWith(['ONE', 'TWO']), [
        { kind: 'source', sourceIndex: 0 },
        {
          kind: 'printed',
          base64: await pdfWith(['BLANK'], (doc) => doc.getPage(0).setSize(200, 200)),
        },
        { kind: 'source', sourceIndex: 1 },
      ]),
    );
    expect(out.getPages().map((page) => page.getWidth())).toEqual([300, 200, 300]);
  });

  it('shows the printed page upright and whole when the old page was turned and cropped', async () => {
    const source = await pdfWith(['ONE'], (doc) => {
      doc.getPage(0).setRotation(degrees(90));
      doc.getPage(0).setCropBox(50, 50, 100, 100);
    });
    const out = await PDFDocument.load(
      await composeEditedPdf(source, [
        { kind: 'printed', base64: await pdfWith(['NEW']), sourceIndex: 0 },
      ]),
    );
    expect(out.getPage(0).getRotation().angle).toBe(0);
    expect(out.getPage(0).getCropBox()).toEqual({ x: 0, y: 0, width: 300, height: 400 });
  });

  it('drops the answers of fields on replaced pages and keeps the others', async () => {
    const source = await pdfWith(['ONE', 'TWO'], (doc) => {
      const form = doc.getForm();
      const gone = form.createTextField('gone');
      gone.setText('SECRETANSWER');
      gone.addToPage(doc.getPage(0));
      const stays = form.createTextField('stays');
      stays.setText('KEPTANSWER');
      stays.addToPage(doc.getPage(1));
      doc.catalog.set(
        PDFName.of('StructTreeRoot'),
        doc.context.register(doc.context.obj({ ActualText: PDFString.of('SPOKENOLD') })),
      );
    });
    const out = await composeEditedPdf(source, [
      { kind: 'printed', base64: await pdfWith(['NEW']), sourceIndex: 0 },
      { kind: 'source', sourceIndex: 1 },
    ]);
    const doc = await PDFDocument.load(out);
    expect(
      doc
        .getForm()
        .getFields()
        .map((field) => field.getName()),
    ).toEqual(['stays']);
    expect(doc.getForm().getTextField('stays').getText()).toBe('KEPTANSWER');
    const all = await everythingIn(out);
    expect(all).not.toContain(hex('SECRETANSWER'));
    expect(all).not.toContain('SPOKENOLD');
  });

  it('keeps the pages of a PDF locked against changes, and refuses one that needs a password', async () => {
    const lock = (userPassword: string) => (doc: PDFDocument) => {
      doc.encrypt({ ownerPassword: 'owner', userPassword });
    };
    const list = [{ kind: 'source' as const, sourceIndex: 0 }];
    const out = await composeEditedPdf(await pdfWith(['LOCKED'], lock('')), list);
    expect(await everythingIn(out)).toContain(hex('LOCKED'));
    await expect(composeEditedPdf(await pdfWith(['X'], lock('user')), list)).rejects.toThrow();
  });

  it('refuses a page list that does not match the source', async () => {
    const source = await pdfWith(['ONE', 'TWO']);
    await expect(composeEditedPdf(source, [{ kind: 'source', sourceIndex: 0 }])).rejects.toThrow(
      /does not match/,
    );
  });
});
