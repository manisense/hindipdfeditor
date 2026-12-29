const mockWriteAsStringAsync = jest.fn();
const mockReadAsStringAsync = jest.fn();
const mockGetInfoAsync = jest.fn();
const mockReadDirectoryAsync = jest.fn();
const FILES = 'file:///data/user/0/com.hindipdfeditor.app/files/';
const CACHE = 'file:///data/user/0/com.hindipdfeditor.app/cache/';

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///data/user/0/com.hindipdfeditor.app/files/',
  writeAsStringAsync: (...args: unknown[]) => mockWriteAsStringAsync(...args),
  readAsStringAsync: (...args: unknown[]) => mockReadAsStringAsync(...args),
  getInfoAsync: (...args: unknown[]) => mockGetInfoAsync(...args),
  readDirectoryAsync: (...args: unknown[]) => mockReadDirectoryAsync(...args),
  cacheDirectory: 'file:///data/user/0/com.hindipdfeditor.app/cache/',
}));
jest.mock('../lib/verifyPdf', () => ({ verifyPdfOutput: jest.fn() }));
// Imported after native module mocks.
// eslint-disable-next-line import/first
import { useRecentFilesStore } from './recentFilesStore';

describe('recentFilesStore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockReadDirectoryAsync.mockRejectedValue(new Error('no folder'));
    useRecentFilesStore.setState({ files: [], loaded: false });
  });

  test('addFile adds a new file and persists to storage', async () => {
    mockWriteAsStringAsync.mockResolvedValueOnce(undefined);

    await useRecentFilesStore.getState().addFile({
      name: 'Sample.pdf',
      hindiName: 'सैंपल.pdf',
      uri: 'file:///storage/Sample.pdf',
      sizeBytes: 1024,
      pageCount: 2,
      category: 'all',
      folder: 'Download',
    });

    const files = useRecentFilesStore.getState().files;
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('Sample.pdf');
    expect(files[0].folder).toBe('Download');
    expect(mockWriteAsStringAsync).toHaveBeenCalledTimes(1);
  });

  test('addFile records openedAt in epoch ms', async () => {
    mockWriteAsStringAsync.mockResolvedValueOnce(undefined);
    const before = Date.now();

    await useRecentFilesStore.getState().addFile({
      name: 'Opened.pdf',
      uri: 'file:///storage/Opened.pdf',
      sizeBytes: 1024,
      pageCount: 1,
      category: 'all',
    });

    const openedAt = useRecentFilesStore.getState().files[0].openedAt;
    expect(openedAt).toBeGreaterThanOrEqual(before);
    expect(openedAt).toBeLessThanOrEqual(Date.now());
  });

  test('initStore converts dateModified saved in seconds to ms', async () => {
    mockGetInfoAsync.mockResolvedValueOnce({ exists: true });
    mockReadAsStringAsync.mockResolvedValueOnce(
      JSON.stringify([
        {
          id: 'a',
          name: 'A.pdf',
          uri: 'file:///a.pdf',
          sizeBytes: 1,
          pageCount: 1,
          date: 'x',
          category: 'all',
          dateModified: 1_793_000_000,
        },
        {
          id: 'b',
          name: 'B.pdf',
          uri: 'file:///b.pdf',
          sizeBytes: 1,
          pageCount: 1,
          date: 'x',
          category: 'all',
          dateModified: 1_793_000_000_000,
        },
      ]),
    );

    await useRecentFilesStore.getState().initStore();

    const files = useRecentFilesStore.getState().files;
    expect(files.map((f) => f.dateModified)).toEqual([1_793_000_000_000, 1_793_000_000_000]);
  });

  test('addFile deduplicates files by URI and name', async () => {
    mockWriteAsStringAsync.mockResolvedValue(undefined);

    await useRecentFilesStore.getState().addFile({
      name: 'Duplicate.pdf',
      uri: 'file:///storage/Duplicate.pdf',
      sizeBytes: 2048,
      pageCount: 1,
      category: 'all',
    });

    await useRecentFilesStore.getState().addFile({
      name: 'Duplicate.pdf',
      uri: 'file:///storage/Duplicate.pdf',
      sizeBytes: 2048,
      pageCount: 3,
      category: 'downloads',
    });

    const files = useRecentFilesStore.getState().files;
    expect(files).toHaveLength(1);
    expect(files[0].pageCount).toBe(3);
  });

  test('toggleStar toggles starred status and persists', async () => {
    mockWriteAsStringAsync.mockResolvedValue(undefined);

    await useRecentFilesStore.getState().addFile({
      name: 'Doc.pdf',
      uri: 'file:///storage/Doc.pdf',
      sizeBytes: 500,
      pageCount: 1,
      category: 'all',
      starred: false,
    });

    const fileId = useRecentFilesStore.getState().files[0].id;
    await useRecentFilesStore.getState().toggleStar(fileId);

    expect(useRecentFilesStore.getState().files[0].starred).toBe(true);

    await useRecentFilesStore.getState().toggleStar(fileId);
    expect(useRecentFilesStore.getState().files[0].starred).toBe(false);
  });

  test('removeFile removes item by ID and persists', async () => {
    mockWriteAsStringAsync.mockResolvedValue(undefined);

    await useRecentFilesStore.getState().addFile({
      name: 'Doc1.pdf',
      uri: 'file:///storage/Doc1.pdf',
      sizeBytes: 500,
      pageCount: 1,
      category: 'all',
    });

    const fileId = useRecentFilesStore.getState().files[0].id;
    await useRecentFilesStore.getState().removeFile(fileId);

    expect(useRecentFilesStore.getState().files).toHaveLength(0);
  });
});

test('stars survive reopening the file and many newer files', async () => {
  mockWriteAsStringAsync.mockResolvedValue(undefined);
  const file = (name: string, starred: boolean) => ({
    name,
    uri: `file:///storage/${name}`,
    sizeBytes: 1,
    pageCount: 1,
    category: 'all' as const,
    starred,
  });
  const { addFile } = useRecentFilesStore.getState();
  await addFile(file('kept.pdf', true));
  await addFile(file('kept.pdf', false)); // the editor adds the file again on open
  for (let i = 0; i < 35; i++) await addFile(file(`n${i}.pdf`, false));

  const { files } = useRecentFilesStore.getState();
  expect(files.find((f) => f.name === 'kept.pdf')?.starred).toBe(true);
  expect(files.filter((f) => !f.starred)).toHaveLength(30);
});

test('a different file with the same name does not replace a starred one', async () => {
  mockWriteAsStringAsync.mockResolvedValue(undefined);
  const bill = (folder: string, starred: boolean) => ({
    name: 'bill.pdf',
    uri: `file:///storage/${folder}/bill.pdf`,
    sizeBytes: 1,
    pageCount: 1,
    category: 'all' as const,
    starred,
  });
  const { addFile } = useRecentFilesStore.getState();
  await addFile(bill('home', true));
  await addFile(bill('office', false));

  const bills = useRecentFilesStore.getState().files.filter((f) => f.name === 'bill.pdf');
  expect(bills.map((f) => [f.uri, f.starred])).toEqual([
    ['file:///storage/office/bill.pdf', false],
    ['file:///storage/home/bill.pdf', true],
  ]);
});

test('saved outputs are never dropped by newer files or by another file with their name', async () => {
  mockWriteAsStringAsync.mockResolvedValue(undefined);
  const file = (uri: string, name: string) => ({
    name,
    uri,
    sizeBytes: 1,
    pageCount: 1,
    category: 'all' as const,
  });
  useRecentFilesStore.setState({ files: [], loaded: true });
  const { addFile } = useRecentFilesStore.getState();
  await addFile(file(`${FILES}Edited/form.pdf`, 'form.pdf'));
  await addFile(file(`${FILES}Split/form.pdf`, 'form.pdf'));
  await addFile(file(`${CACHE}DocumentPicker/form.pdf`, 'form.pdf'));
  for (let i = 0; i < 35; i++) await addFile(file(`${CACHE}n${i}.pdf`, `n${i}.pdf`));

  const uris = useRecentFilesStore.getState().files.map((f) => f.uri);
  expect(uris).toEqual(
    expect.arrayContaining([`${FILES}Edited/form.pdf`, `${FILES}Split/form.pdf`]),
  );
  expect(uris.filter((uri) => uri.startsWith(CACHE))).toHaveLength(30);
});

test('initStore finds saved outputs the list lost and drops cache copies that are gone', async () => {
  const stored = [`${CACHE}gone.pdf`, `${CACHE}here.pdf`, `${FILES}Edited/a.pdf`].map((uri) => ({
    id: uri,
    name: uri.split('/').pop(),
    uri,
    sizeBytes: 1,
    pageCount: 1,
    date: 'x',
    category: 'all',
  }));
  mockReadAsStringAsync.mockResolvedValue(JSON.stringify(stored));
  mockReadDirectoryAsync.mockImplementation((dir: string) =>
    dir === `${FILES}Edited/`
      ? Promise.resolve(['a.pdf', 'पत्र.pdf', 'notes.txt'])
      : Promise.reject(new Error('no folder')),
  );
  mockGetInfoAsync.mockImplementation((uri: string) =>
    Promise.resolve(
      uri.endsWith('gone.pdf')
        ? { exists: false }
        : { exists: true, isDirectory: false, size: 9, modificationTime: 1_793_000_000 },
    ),
  );
  useRecentFilesStore.setState({ files: [], loaded: false });

  await useRecentFilesStore.getState().initStore();

  const { files } = useRecentFilesStore.getState();
  expect(files.map((f) => f.name)).toEqual(['here.pdf', 'a.pdf', 'पत्र.pdf']);
  expect(files[2]).toMatchObject({
    uri: `${FILES}Edited/${encodeURIComponent('पत्र.pdf')}`,
    sizeBytes: 9,
    openedAt: 1_793_000_000_000,
    pageCount: 0,
  });
});
