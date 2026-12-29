import { useEffect, useEffectEvent, useState } from 'react';
import { Linking } from 'react-native';

import { useTx } from '../i18n';
import { importIncomingPdf, incomingPdfUri } from '../lib/incomingPdf';
import type { RecentFile } from '../state/recentFilesStore';
import { Dialog } from '../ui/Dialog';
import { commonErrors, useErrorDialog } from '../ui/useErrorDialog';

/**
 * Opens a PDF that another app sent through "Open with" or "Share". When `busy` (a tool that may
 * hold unsaved work is open) it asks first. Mount it once, after the Files list has loaded.
 */
export function IncomingPdfHandler({
  busy,
  onOpen,
}: {
  busy: boolean;
  onOpen: (file: RecentFile) => void;
}) {
  const tx = useTx();
  const { errorDialog, showError } = useErrorDialog();
  const [waiting, setWaiting] = useState<RecentFile | null>(null);

  const handleLink = useEffectEvent(async (link: string) => {
    const contentUri = incomingPdfUri(link);
    if (!contentUri) return;
    try {
      const pdf = await importIncomingPdf(contentUri);
      const file: RecentFile = { ...pdf, id: pdf.uri, date: '', pageCount: 0, category: 'all' };
      if (busy) setWaiting(file);
      else onOpen(file);
    } catch (error) {
      console.warn('Opening a PDF from another app failed', error);
      showError(commonErrors(tx).open);
    }
  });

  useEffect(() => {
    void Linking.getInitialURL().then((link) => {
      if (link) void handleLink(link);
    });
    const subscription = Linking.addEventListener('url', ({ url }) => void handleLink(url));
    return () => subscription.remove();
  }, []);

  return (
    <>
      <Dialog
        visible={waiting !== null}
        icon="file-open"
        title={tx('Open the new PDF?', 'नई PDF खोलें?')}
        body={tx(
          `${waiting?.name ?? ''} came from another app. Changes you haven't saved here will be lost.`,
          `${waiting?.name ?? ''} दूसरे ऐप से आई है। यहाँ जो बदलाव सेव नहीं किए, वे हट जाएँगे।`,
        )}
        confirmLabel={tx('Open', 'खोलें')}
        cancelLabel={tx('Stay here', 'यहीं रहें')}
        onConfirm={() => {
          const file = waiting;
          setWaiting(null);
          if (file) onOpen(file);
        }}
        onCancel={() => setWaiting(null)}
      />
      {errorDialog}
    </>
  );
}
