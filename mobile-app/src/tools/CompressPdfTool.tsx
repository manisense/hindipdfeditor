import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';

import { useUi } from '../hooks/useAppTheme';
import { useTx } from '../i18n';
import { formatFileSize } from '../lib/fileSize';
import { compressPdfFile, type CompressQuality } from '../lib/pdfOps';
import { getPageCount, renderPage } from '../lib/pdfToImages';
import { discardTemporaryOutput, persistOutput } from '../lib/persistOutput';
import { ToolDoneScreen } from '../screens/ToolDoneScreen';
import { ToolFileRow } from '../screens/tools/ToolFileRow';
import { ToolPickPrompt } from '../screens/tools/ToolPickPrompt';
import { ToolWorking } from '../screens/tools/ToolWorking';
import { pagesLabel } from '../screens/tools/toolText';
import { useSavedFileActions, type SavedFile } from '../screens/tools/useSavedFileActions';
import { useRecentFilesStore, type RecentFile } from '../state/recentFilesStore';
import { Icon } from '../ui/Icon';
import { ListRow } from '../ui/ListRow';
import { ToolScaffold } from '../ui/ToolScaffold';
import { UiText } from '../ui/UiText';
import { commonErrors, useErrorDialog } from '../ui/useErrorDialog';

type SelectedDocument = {
  name: string;
  uri: string;
  pageCount: number;
  /** File size in bytes, when known. */
  size?: number;
  thumbnailUri?: string;
};

type CompressionLevel = 'balanced' | 'strong' | 'high_quality';

/** Page picture settings per level. Below Strong, body text stops being readable. */
const LEVEL_QUALITY: Record<CompressionLevel, CompressQuality> = {
  strong: { scale: 1.25, quality: 45 },
  balanced: { scale: 1.5, quality: 70 },
  high_quality: { scale: 2, quality: 80 },
};

/** Thrown between pages after the person taps Cancel; never shown as an error. */
class CompressionCancelled extends Error {}

/** Loads page count, size and a small first-page thumbnail (thumbnail and size optional). */
async function loadDocument(uri: string, name: string, size?: number): Promise<SelectedDocument> {
  const pageCount = await getPageCount(uri);
  const doc: SelectedDocument = { name, uri, pageCount, size };
  doc.thumbnailUri = await renderPage(uri, 0, 0.5)
    .then((img) => img.uri)
    .catch(() => undefined);
  if (doc.size === undefined) {
    const info = await FileSystem.getInfoAsync(uri).catch(() => null);
    if (info?.exists && typeof info.size === 'number') doc.size = info.size;
  }
  return doc;
}

type Props = {
  initialFileUri?: string;
  initialFileName?: string;
  onClose: () => void;
  onOpenFile: (file: RecentFile) => void;
};

/**
 * Compress tool: saves a smaller copy at the chosen level, or says so when the PDF can't get any
 * smaller. Cancel stops between pages.
 */
export function CompressPdfTool({ initialFileUri, initialFileName, onClose, onOpenFile }: Props) {
  const tx = useTx();
  const ui = useUi();
  const { errorDialog, showError } = useErrorDialog();
  const errors = commonErrors(tx);
  const actions = useSavedFileActions(showError, onOpenFile);
  const addRecentFile = useRecentFilesStore((s) => s.addFile);
  const [document, setDocument] = useState<SelectedDocument | null>(null);
  const [level, setLevel] = useState<CompressionLevel>('balanced');
  /** 1-based page being drawn while a run is going. */
  const [progressPage, setProgressPage] = useState<number | null>(null);
  /** Id of the run that may still update the screen; Cancel and unmount bump it. */
  const runIdRef = useRef(0);
  const [saved, setSaved] = useState<SavedFile | null>(null);
  /** Source size in bytes, for the Saved screen's before → after line. */
  const [originalBytes, setOriginalBytes] = useState(0);
  const [keepsText, setKeepsText] = useState(false);

  const showInitialFileError = useEffectEvent(() => showError(errors.open));

  useEffect(() => {
    if (!initialFileUri) return;
    let isMounted = true;
    loadDocument(initialFileUri, initialFileName ?? 'document.pdf')
      .then((doc) => {
        if (isMounted) setDocument(doc);
      })
      .catch((err) => {
        console.warn('Failed to load initial file in CompressPdfTool', err);
        if (isMounted) showInitialFileError();
      });
    return () => {
      isMounted = false;
    };
  }, [initialFileUri, initialFileName]);

  // Stop a running compression if the tool goes away.
  useEffect(
    () => () => {
      runIdRef.current += 1;
    },
    [],
  );

  const cancel = () => {
    runIdRef.current += 1;
    setProgressPage(null);
  };

  const pickPdf = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets || res.assets.length === 0) return;
      const asset = res.assets[0];
      setDocument(await loadDocument(asset.uri, asset.name, asset.size));
    } catch (error) {
      console.warn('Compress open failed', error);
      showError({ ...errors.open, onRetry: () => void pickPdf() });
    }
  };

  const runCompress = async () => {
    if (!document) return;
    runIdRef.current += 1;
    const runId = runIdRef.current;
    setProgressPage(1);
    try {
      const res = await compressPdfFile(
        document.uri,
        document.pageCount,
        LEVEL_QUALITY[level],
        (page) => {
          if (runIdRef.current !== runId) throw new CompressionCancelled();
          setProgressPage(page);
        },
      );
      if (runIdRef.current !== runId) {
        await discardTemporaryOutput(res.uri);
        return;
      }
      const sourceBytes = res.originalBytes || document.size || 0;
      if (sourceBytes > 0 && res.compressedBytes >= sourceBytes) {
        await discardTemporaryOutput(res.uri);
        showError({
          title: tx('No smaller copy was made', 'छोटी कॉपी नहीं बनी'),
          body:
            level === 'strong'
              ? tx(
                  'This PDF is already as small as this tool can make it.',
                  'यह PDF पहले से इतनी छोटी है कि यह टूल इसे और छोटा नहीं कर सकता।',
                )
              : tx(
                  'At this level the copy would be bigger than your file. Try Strong.',
                  'इस लेवल पर कॉपी आपकी फ़ाइल से बड़ी बनती। "ज़्यादा" चुनकर देखें।',
                ),
        });
        return;
      }
      const base = document.name.replace(/\.pdf$/i, '');
      const output = await persistOutput(
        res.uri,
        'Compressed',
        `${base}_compressed.pdf`,
        document.pageCount,
      );
      await addRecentFile({
        name: output.name,
        hindiName: `${base}_कंप्रेस्ड.pdf`,
        uri: output.uri,
        thumbnailUri: document.thumbnailUri,
        sizeBytes: output.sizeBytes,
        pageCount: output.pageCount,
        category: 'downloads',
        starred: false,
      });
      setOriginalBytes(sourceBytes);
      setKeepsText(res.keepsText);
      setSaved({ ...output, previewUri: document.thumbnailUri });
    } catch (error) {
      if (error instanceof CompressionCancelled || runIdRef.current !== runId) return;
      console.warn('Compression failed', error);
      showError({
        title: tx("Couldn't compress the PDF", 'PDF छोटी नहीं हो सकी'),
        body: tx(
          'The file may be damaged or too large for this phone. Try another level, or another file.',
          'फ़ाइल खराब या इस फ़ोन के लिए बहुत बड़ी हो सकती है। दूसरा लेवल या दूसरी फ़ाइल आज़माएँ।',
        ),
        onRetry: () => void runCompress(),
      });
    } finally {
      if (runIdRef.current === runId) setProgressPage(null);
    }
  };

  const title = tx('Compress', 'छोटा करें');

  if (saved) {
    return (
      <>
        <ToolDoneScreen
          title={title}
          fileName={saved.name}
          fileUri={saved.uri}
          pageCount={saved.pageCount}
          sizeBytes={saved.sizeBytes}
          onOpen={() => actions.open(saved)}
          onShare={() => void actions.share(saved)}
          onSaveCopy={() => void actions.saveCopy(saved)}
          onClose={onClose}
          sizeChange={
            originalBytes > 0 ? { fromBytes: originalBytes, toBytes: saved.sizeBytes } : undefined
          }
          note={
            keepsText
              ? tx(
                  'Pages are exactly as before. Only the space the file takes changed.',
                  'पृष्ठ बिल्कुल पहले जैसे हैं। सिर्फ़ फ़ाइल का साइज़ कम हुआ है।',
                )
              : tx(
                  "Pages were saved as pictures, so their text can't be selected.",
                  'पृष्ठ तस्वीर के रूप में सेव हुए हैं, इसलिए उनका टेक्स्ट चुना नहीं जा सकता।',
                )
          }
        />
        {errorDialog}
      </>
    );
  }

  if (document && progressPage !== null) {
    return (
      <ToolWorking
        title={title}
        icon="compress"
        iconColor={ui.category.size}
        heading={tx('Making it smaller', 'फ़ाइल छोटी हो रही है')}
        message={tx(
          `Page ${progressPage} of ${document.pageCount}`,
          `पृष्ठ ${progressPage} / ${document.pageCount}`,
        )}
        fraction={(progressPage - 1) / document.pageCount}
        onCancel={cancel}
      />
    );
  }

  const levels: { value: CompressionLevel; label: string; desc: string }[] = [
    {
      value: 'strong',
      label: tx('Strong', 'ज़्यादा'),
      desc: tx('Smallest file, pages look softer', 'सबसे छोटी फ़ाइल, पृष्ठ थोड़े धुंधले'),
    },
    {
      value: 'balanced',
      label: tx('Balanced', 'संतुलित'),
      desc: tx('Good for WhatsApp and email', 'WhatsApp और ईमेल के लिए ठीक'),
    },
    {
      value: 'high_quality',
      label: tx('High quality', 'अच्छी क्वालिटी'),
      desc: tx('Sharper pages, bigger file', 'साफ़ पृष्ठ, बड़ी फ़ाइल'),
    },
  ];

  return (
    <ToolScaffold
      title={title}
      onLeading={onClose}
      primary={
        document
          ? { title, onPress: () => void runCompress() }
          : { title: tx('Choose a PDF', 'PDF चुनें'), onPress: () => void pickPdf() }
      }
    >
      {!document ? (
        <ToolPickPrompt
          icon="compress"
          iconColor={ui.category.size}
          title={tx('Choose a PDF to make smaller', 'छोटी करने के लिए PDF चुनें')}
          body={tx(
            'A smaller copy is saved as a new file. The original file is not changed.',
            'छोटी कॉपी नई फ़ाइल के रूप में सेव होती है। मूल फ़ाइल नहीं बदलती।',
          )}
        />
      ) : (
        <View>
          <ToolFileRow
            name={document.name}
            meta={[
              pagesLabel(tx, document.pageCount),
              document.size !== undefined ? formatFileSize(document.size) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            thumbnailUri={document.thumbnailUri}
            onChange={() => void pickPdf()}
          />
          <UiText
            variant="meta"
            accessibilityRole="header"
            color={ui.brandOnSurface}
            style={{ fontWeight: '600', paddingTop: 16, paddingHorizontal: 16, paddingBottom: 4 }}
          >
            {tx('How small?', 'कितनी छोटी?')}
          </UiText>
          <View accessibilityRole="radiogroup" accessibilityLabel={tx('How small?', 'कितनी छोटी?')}>
            {levels.map((option) => {
              const selected = option.value === level;
              return (
                <ListRow
                  key={option.value}
                  title={option.label}
                  subtitle={option.desc}
                  onPress={() => setLevel(option.value)}
                  leading={
                    <Icon
                      name={selected ? 'radio-button-checked' : 'radio-button-unchecked'}
                      size={24}
                      color={selected ? ui.brandOnSurface : ui.inkSecondary}
                      label={selected ? tx('Selected', 'चुना गया') : undefined}
                    />
                  }
                />
              );
            })}
          </View>
          <View
            style={{
              marginTop: 8,
              marginHorizontal: 16,
              paddingVertical: 12,
              paddingHorizontal: 16,
              borderRadius: 12,
              backgroundColor: ui.fill,
            }}
          >
            <UiText variant="meta" color={ui.inkLabel}>
              {tx(
                "Pages are usually saved as pictures, so text in the new file can't be selected.",
                'पृष्ठ आम तौर पर तस्वीर के रूप में सेव होते हैं, इसलिए नई फ़ाइल का टेक्स्ट चुना नहीं जा सकेगा।',
              )}
            </UiText>
          </View>
        </View>
      )}
      {errorDialog}
    </ToolScaffold>
  );
}
