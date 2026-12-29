import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFStream,
  type PDFContext,
  type PDFObject,
} from '@cantoo/pdf-lib';

/** One page of the output, in order. */
export type ComposedPage =
  /** Page `sourceIndex` (0-based) of the source, copied unchanged. */
  | { kind: 'source'; sourceIndex: number }
  /**
   * A one-page PDF from the print pipeline, in base64. It takes the place of source page
   * `sourceIndex` (0-based), or is a new page when that is undefined.
   */
  | { kind: 'printed'; base64: string; sourceIndex?: number };

/**
 * Builds the edited PDF from a copy of the source: unedited pages keep their own text, fonts and
 * pictures, and each edited page is swapped for its printed version. What only the old pages used
 * is removed, so replaced text cannot be read back out of the file. Never draws text itself.
 *
 * `pages` must hold every source page once and in source order, with new pages anywhere between.
 *
 * @param sourceBase64 The source PDF, base64. Files locked only against changes are accepted.
 * @returns The new PDF, base64. Throws when the source can't be parsed or needs a password.
 */
export async function composeEditedPdf(
  sourceBase64: string,
  pages: readonly ComposedPage[],
): Promise<string> {
  const doc = await PDFDocument.load(sourceBase64, { password: '', updateMetadata: false });
  const sourceOrder = pages.flatMap((page) =>
    page.sourceIndex === undefined ? [] : [page.sourceIndex],
  );
  if (
    sourceOrder.length !== doc.getPageCount() ||
    sourceOrder.some((sourceIndex, position) => sourceIndex !== position)
  ) {
    throw new Error('composeEditedPdf: the page list does not match the source pages');
  }

  const sourcePages = doc.getPages();
  const removedWidgets = new Set<PDFRef>();
  let replacedAny = false;
  for (const [position, page] of pages.entries()) {
    if (page.kind === 'source') continue;
    const printed = await PDFDocument.load(page.base64);
    const [copy] = await doc.copyPages(printed, [0]);
    if (page.sourceIndex === undefined) {
      doc.insertPage(position, copy);
      continue;
    }
    replacedAny = true;
    const old = sourcePages[page.sourceIndex];
    for (const annotation of old.node.Annots()?.asArray() ?? []) {
      if (annotation instanceof PDFRef) removedWidgets.add(annotation);
    }
    // The page tree can hand down a rotation or crop meant for the old page.
    const { width, height } = copy.getSize();
    copy.node.set(PDFName.of('Rotate'), PDFNumber.of(0));
    copy.node.set(PDFName.of('CropBox'), doc.context.obj([0, 0, width, height]));
    const parent = old.node.get(PDFName.of('Parent'));
    if (parent instanceof PDFRef) copy.node.setParent(parent);
    // Under the old page's own reference, bookmarks and links keep pointing at it.
    doc.context.assign(old.ref, copy.node);
    doc.context.delete(copy.ref);
  }

  if (replacedAny) {
    removeFormWidgets(doc, removedWidgets);
    // The accessibility tree can repeat the replaced words.
    doc.catalog.delete(PDFName.of('StructTreeRoot'));
    doc.catalog.delete(PDFName.of('MarkInfo'));
  }
  deleteUnreachableObjects(doc.context);
  return doc.saveAsBase64({ updateFieldAppearances: false });
}

/** Takes the widgets of replaced pages, and fields left with none, out of the form. */
function removeFormWidgets(doc: PDFDocument, removed: ReadonlySet<PDFRef>): void {
  const form = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (!form || removed.size === 0) return;
  const { context } = doc;

  /** Prunes `parent[key]`, an array of fields or widgets; returns how many remain. */
  const prune = (parent: PDFDict, key: 'Fields' | 'Kids'): number => {
    const items = parent.lookupMaybe(PDFName.of(key), PDFArray);
    if (!items) return 0;
    const kept = items.asArray().filter((item) => {
      if (item instanceof PDFRef && removed.has(item)) return false;
      const field = context.lookup(item);
      if (!(field instanceof PDFDict) || !field.has(PDFName.of('Kids'))) return true;
      return prune(field, 'Kids') > 0;
    });
    parent.set(PDFName.of(key), context.obj(kept));
    return kept.length;
  };

  if (prune(form, 'Fields') === 0) {
    doc.catalog.delete(PDFName.of('AcroForm'));
    return;
  }
  // XFA and the calculation order describe the form as it was, answers included.
  form.delete(PDFName.of('XFA'));
  form.delete(PDFName.of('CO'));
}

/** Deletes every object that the document catalog and info no longer lead to. */
function deleteUnreachableObjects(context: PDFContext): void {
  const reached = new Set<PDFRef>();
  const queue: (PDFObject | undefined)[] = [context.trailerInfo.Root, context.trailerInfo.Info];
  while (queue.length > 0) {
    const object = queue.pop();
    if (object instanceof PDFRef) {
      if (reached.has(object)) continue;
      reached.add(object);
      queue.push(context.lookup(object));
    } else if (object instanceof PDFDict) {
      queue.push(...object.values());
    } else if (object instanceof PDFArray) {
      queue.push(...object.asArray());
    } else if (object instanceof PDFStream) {
      queue.push(object.dict);
    }
  }
  for (const [ref] of context.enumerateIndirectObjects()) {
    if (!reached.has(ref)) context.delete(ref);
  }
}
