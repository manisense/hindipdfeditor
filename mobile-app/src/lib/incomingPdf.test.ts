const mockCopyAsync = jest.fn();
const mockGetInfoAsync = jest.fn();
const mockGetDisplayName = jest.fn();
const mockGetSharedPayloads = jest.fn();
const mockClearSharedPayloads = jest.fn();

jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///data/cache/',
  copyAsync: (...args: unknown[]) => mockCopyAsync(...args),
  getInfoAsync: (...args: unknown[]) => mockGetInfoAsync(...args),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
jest.mock('expo-sharing', () => ({
  getSharedPayloads: () => mockGetSharedPayloads(),
  clearSharedPayloads: () => mockClearSharedPayloads(),
}));
jest.mock('./pdfToImages', () => ({
  getDisplayName: (...args: unknown[]) => mockGetDisplayName(...args),
}));

// Imported after the mocks so the module binds to the test functions above.
// eslint-disable-next-line import/first
import { importIncomingPdf, incomingPdfUri } from './incomingPdf';

const CONTENT = 'content://com.whatsapp.provider.media/item/12';

beforeEach(() => {
  jest.clearAllMocks();
  mockCopyAsync.mockResolvedValue(undefined);
  mockGetInfoAsync.mockResolvedValue({ exists: true, size: 120 });
  mockGetDisplayName.mockResolvedValue('प्रवेश सूचना.pdf');
});

it('takes the file from an "Open with" link and ignores other links', () => {
  expect(incomingPdfUri(CONTENT)).toBe(CONTENT);
  expect(incomingPdfUri('hindipdfeditor://expo-development-client/?url=x')).toBeNull();
  expect(incomingPdfUri('file:///data/data/com.hindipdfeditor.app/files/x.pdf')).toBeNull();
  expect(mockGetSharedPayloads).not.toHaveBeenCalled();
});

it('takes a shared file once', () => {
  mockGetSharedPayloads.mockReturnValue([{ value: CONTENT, mimeType: 'application/pdf' }]);
  expect(incomingPdfUri('hindipdfeditor://expo-sharing')).toBe(CONTENT);
  expect(mockClearSharedPayloads).toHaveBeenCalledTimes(1);
  mockGetSharedPayloads.mockReturnValue([]);
  expect(incomingPdfUri('hindipdfeditor://expo-sharing')).toBeNull();
});

it('copies the file into the cache under the name the other app gives', async () => {
  await expect(importIncomingPdf(CONTENT)).resolves.toEqual({
    uri: 'file:///data/cache/opened-id.pdf',
    name: 'प्रवेश सूचना.pdf',
    sizeBytes: 120,
  });
  expect(mockCopyAsync).toHaveBeenCalledWith({
    from: CONTENT,
    to: 'file:///data/cache/opened-id.pdf',
  });
});

it('uses a plain name when there is none, and rejects an empty file', async () => {
  mockGetDisplayName.mockRejectedValue(new Error('no provider'));
  await expect(importIncomingPdf(CONTENT)).resolves.toMatchObject({ name: 'document.pdf' });
  mockGetInfoAsync.mockResolvedValue({ exists: true, size: 0 });
  await expect(importIncomingPdf(CONTENT)).rejects.toThrow('empty');
});
