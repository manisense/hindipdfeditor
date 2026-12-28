import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import { outputFileName } from './outputFileName';
import { getDisplayName } from './pdfToImages';

/** A PDF another app handed over, copied into the app's cache. */
export type IncomingPdf = {
  uri: string;
  name: string;
  /** Size of the copy, in bytes. */
  sizeBytes: number;
};

/** What `expo-sharing` opens the app with after another app's Share menu picked it. */
const SHARE_LINK = /^[\w+.-]+:\/\/expo-sharing/;

/**
 * The `content://` URI of the PDF behind an app link: the link itself for "Open with", or the
 * shared file for "Share". Null for every other link. A shared file is handed out once.
 */
export function incomingPdfUri(link: string): string | null {
  if (link.startsWith('content://')) return link;
  if (!SHARE_LINK.test(link)) return null;
  const shared = Sharing.getSharedPayloads().find((p) => p.value.startsWith('content://'));
  Sharing.clearSharedPayloads();
  return shared?.value ?? null;
}

/**
 * Copies the PDF at a `content://` URI into the app's cache. The other app's permission to read it
 * ends when this app closes, so the original URI can't be kept. Rejects when nothing was copied.
 */
export async function importIncomingPdf(contentUri: string): Promise<IncomingPdf> {
  if (!FileSystem.cacheDirectory) throw new Error('App cache is unavailable');
  const uri = `${FileSystem.cacheDirectory}opened-${Crypto.randomUUID()}.pdf`;
  await FileSystem.copyAsync({ from: contentUri, to: uri });
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists || info.size === 0) throw new Error('The other app sent an empty file');
  const name = await getDisplayName(contentUri).catch(() => null);
  return { uri, name: outputFileName(name ?? '', 'document'), sizeBytes: info.size };
}
