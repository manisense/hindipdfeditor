import { useCallback, useEffect, useRef, useState } from 'react';
import * as FileSystem from 'expo-file-system/legacy';

import { detectTextLines } from '../../lib/ocr';
import { PAGE_RASTER_SCALE, renderPage } from '../../lib/pdfToImages';
import { pageKey, useEditStore } from '../../state/editStore';
import { nextPageToRead, nextPageToRender, type TextStatus } from './pageQueue';

/**
 * Renders the page on screen and the next one, and finds their text lines, writing both to the
 * edit store. Renders run one at a time, and so does text detection: each decodes a full page
 * image (about 18 MB for A4), so many at once could need hundreds of MB. Made for one document per
 * mount, which is how the editor uses it.
 *
 * @param currentPageIndex 0-based index of the page on screen.
 * @returns `textStatus` by `pageKey`, `failedRenders` (`pageKey`s), and `retry`, which tries the
 *   failed work of a page again.
 */
export function usePagePreparation(currentPageIndex: number) {
  const sourceUri = useEditStore((s) => s.document?.sourceUri);
  const currentKey = useEditStore((s) => {
    const page = s.document?.pages[currentPageIndex];
    return page && pageKey(page);
  });
  const [textStatus, setTextStatus] = useState<ReadonlyMap<string, TextStatus>>(new Map());
  const [failedRenders, setFailedRenders] = useState<ReadonlySet<string>>(new Set());
  const textStatusRef = useRef(new Map<string, TextStatus>());
  const failedRendersRef = useRef(new Set<string>());
  const currentRef = useRef(currentPageIndex);
  const renderingRef = useRef(false);
  const readingRef = useRef(false);

  const markText = useCallback((key: string, status: TextStatus) => {
    textStatusRef.current.set(key, status);
    setTextStatus(new Map(textStatusRef.current));
  }, []);

  const readPages = useCallback(async () => {
    if (readingRef.current) return;
    readingRef.current = true;
    try {
      for (;;) {
        const doc = useEditStore.getState().document;
        const page = doc && nextPageToRead(doc, currentRef.current, textStatusRef.current);
        if (!page) return;
        const key = pageKey(page);
        const isLive = () => useEditStore.getState().document?.sourceUri === doc.sourceUri;
        markText(key, 'running');
        try {
          const lines = await detectTextLines(page);
          if (!isLive()) continue;
          // A page added meanwhile shifts indexes; the key still names this one.
          const live = useEditStore.getState();
          const index = live.document?.pages.findIndex((p) => pageKey(p) === key) ?? -1;
          if (index >= 0) live.setOcrLines(index, lines);
          markText(key, 'done');
        } catch (error) {
          console.warn(`Text detection failed on ${key}`, error);
          if (isLive()) markText(key, 'failed');
        }
      }
    } finally {
      readingRef.current = false;
    }
  }, [markText]);

  const renderPages = useCallback(async () => {
    if (renderingRef.current) return;
    renderingRef.current = true;
    try {
      for (;;) {
        const doc = useEditStore.getState().document;
        const page = doc && nextPageToRender(doc, currentRef.current, failedRendersRef.current);
        if (!page || page.sourcePageIndex === undefined) return;
        const key = pageKey(page);
        const isLive = () => useEditStore.getState().document?.sourceUri === doc.sourceUri;
        try {
          const image = await renderPage(doc.sourceUri, page.sourcePageIndex, PAGE_RASTER_SCALE);
          if (!isLive()) {
            FileSystem.deleteAsync(image.uri, { idempotent: true }).catch(() => undefined);
            continue;
          }
          useEditStore.getState().setPageRender(key, {
            widthPt: image.widthPt,
            heightPt: image.heightPt,
            backgroundImageUri: image.uri,
            imagePxWidth: image.pxWidth,
            imagePxHeight: image.pxHeight,
          });
          void readPages();
        } catch (error) {
          console.warn(`Editor could not render ${key}`, error);
          if (!isLive()) continue;
          failedRendersRef.current.add(key);
          setFailedRenders(new Set(failedRendersRef.current));
        }
      }
    } finally {
      renderingRef.current = false;
    }
  }, [readPages]);

  useEffect(() => {
    currentRef.current = currentPageIndex;
    if (currentKey === undefined) return;
    void renderPages();
    void readPages();
  }, [sourceUri, currentPageIndex, currentKey, renderPages, readPages]);

  const retry = useCallback(
    (key: string) => {
      if (failedRendersRef.current.delete(key)) setFailedRenders(new Set(failedRendersRef.current));
      if (textStatusRef.current.get(key) === 'failed') {
        textStatusRef.current.delete(key);
        setTextStatus(new Map(textStatusRef.current));
      }
      void renderPages();
      void readPages();
    },
    [renderPages, readPages],
  );

  return { textStatus, failedRenders, retry };
}
