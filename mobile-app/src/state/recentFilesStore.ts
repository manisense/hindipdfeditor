import * as FileSystem from 'expo-file-system/legacy';
import { create } from 'zustand';

import { normalizeEpochMs } from '../lib/fileTimes';
import { isSavedOutput, listSavedOutputs } from '../lib/persistOutput';

export type RecentFile = {
  id: string;
  name: string;
  hindiName?: string;
  uri: string;
  thumbnailUri?: string;
  sizeBytes: number;
  /** Display date; kept for entries saved before `openedAt` existed. */
  date: string;
  /** File last-modified time in epoch ms (older entries may hold seconds; normalised on load). */
  dateModified?: number;
  /** When the app last saved this entry, epoch ms. */
  openedAt?: number;
  folder?: string;
  path?: string;
  /** Pages in the file; 0 when not known yet. */
  pageCount: number;
  starred?: boolean;
  isRecent?: boolean;
  category: 'all' | 'downloads' | 'starred';
};

/**
 * Most opened files kept in the list. Starred files and the app's own saved outputs don't count:
 * an output exists nowhere else, so dropping it from the list would lose it.
 */
const MAX_RECENT_FILES = 30;

const STORAGE_PATH = `${FileSystem.documentDirectory ?? ''}recent_files_index.json`;

type RecentFilesState = {
  files: RecentFile[];
  loaded: boolean;
  initStore: () => Promise<void>;
  addFile: (file: Omit<RecentFile, 'id' | 'date'>) => Promise<void>;
  toggleStar: (id: string) => Promise<void>;
  removeFile: (id: string) => Promise<void>;
};

async function persistFiles(files: RecentFile[]): Promise<void> {
  try {
    if (!FileSystem.documentDirectory) return;
    await FileSystem.writeAsStringAsync(STORAGE_PATH, JSON.stringify(files));
  } catch (err) {
    console.warn('Failed to persist recent files', err);
  }
}

/** True for a picked file's cache copy that Android has since deleted; it can't be opened again. */
async function isMissingCacheCopy(file: RecentFile): Promise<boolean> {
  const cache = FileSystem.cacheDirectory;
  if (!cache || !file.uri.startsWith(cache)) return false;
  const info = await FileSystem.getInfoAsync(file.uri).catch(() => null);
  return info?.exists === false;
}

/**
 * The stored list made to match the phone: entries whose cache copy is gone are dropped, and
 * saved outputs missing from the list are added back, newest first.
 */
async function reconcile(stored: RecentFile[]): Promise<RecentFile[]> {
  const missing = await Promise.all(stored.map(isMissingCacheCopy));
  const kept = stored.filter((_, i) => !missing[i]);
  const listed = new Set(kept.map((f) => f.uri));
  const found = (await listSavedOutputs()).filter((output) => !listed.has(output.uri));
  const restored = found
    .sort((a, b) => (b.modifiedMs ?? 0) - (a.modifiedMs ?? 0))
    .map((output): RecentFile => ({
      id: `saved-${output.uri}`,
      name: output.name,
      uri: output.uri,
      sizeBytes: output.sizeBytes,
      date: '',
      openedAt: output.modifiedMs,
      pageCount: 0,
      category: 'downloads',
    }));
  return [...kept, ...restored];
}

export const useRecentFilesStore = create<RecentFilesState>((set, get) => ({
  files: [],
  loaded: false,

  initStore: async () => {
    let stored: RecentFile[] = [];
    try {
      if (!FileSystem.documentDirectory) return;
      const info = await FileSystem.getInfoAsync(STORAGE_PATH);
      if (info.exists) {
        const parsed: unknown = JSON.parse(await FileSystem.readAsStringAsync(STORAGE_PATH));
        if (Array.isArray(parsed)) {
          stored = (parsed as RecentFile[]).map((f) => ({
            ...f,
            dateModified: normalizeEpochMs(f.dateModified),
          }));
        }
      }
    } catch {
      // Unreadable list: start empty; the saved outputs are found again below.
    }
    const files = await reconcile(stored);
    set({ files, loaded: true });
  },

  addFile: async (newFile) => {
    const today = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const current = get().files;
    const file: RecentFile = {
      ...newFile,
      // Opening a file adds it again without a star; only toggleStar may remove one.
      starred: newFile.starred || current.some((f) => f.uri === newFile.uri && f.starred),
      id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: today,
      openedAt: Date.now(),
    };
    // A picked file gets a new cache URI each time, so an older entry with its name is replaced,
    // unless either is a saved output or the older one is starred: those may be different files.
    const others = current.filter(
      (f) =>
        f.uri !== newFile.uri &&
        (f.starred ||
          f.name !== newFile.name ||
          isSavedOutput(f.uri) ||
          isSavedOutput(newFile.uri)),
    );
    let opened = 0;
    const updated = [file, ...others].filter(
      (f) => f.starred || isSavedOutput(f.uri) || ++opened <= MAX_RECENT_FILES,
    );
    set({ files: updated });
    await persistFiles(updated);
  },

  toggleStar: async (id) => {
    const updated = get().files.map((f) => (f.id === id ? { ...f, starred: !f.starred } : f));
    set({ files: updated });
    await persistFiles(updated);
  },

  removeFile: async (id) => {
    const updated = get().files.filter((f) => f.id !== id);
    set({ files: updated });
    await persistFiles(updated);
  },
}));
