import * as FileSystem from 'expo-file-system/legacy';
import { create } from 'zustand';

import { normalizeEpochMs } from '../lib/fileTimes';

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
  pageCount: number;
  starred?: boolean;
  isRecent?: boolean;
  category: 'all' | 'downloads' | 'starred';
};

/** Most unstarred files kept in the list; starred ones are kept until unstarred. */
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

export const useRecentFilesStore = create<RecentFilesState>((set, get) => ({
  files: [],
  loaded: false,

  initStore: async () => {
    try {
      if (!FileSystem.documentDirectory) return;
      const info = await FileSystem.getInfoAsync(STORAGE_PATH);
      if (info.exists) {
        const raw = await FileSystem.readAsStringAsync(STORAGE_PATH);
        const parsed = JSON.parse(raw) as RecentFile[];
        if (Array.isArray(parsed)) {
          const files = parsed.map((f) => ({
            ...f,
            dateModified: normalizeEpochMs(f.dateModified),
          }));
          set({ files, loaded: true });
          return;
        }
      }
    } catch {
      // ignore parse error, start empty
    }
    set({ files: [], loaded: true });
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
    // unless it is starred: that one may be a different file.
    const others = current.filter(
      (f) => f.uri !== newFile.uri && (f.starred || f.name !== newFile.name),
    );
    let unstarred = 0;
    const updated = [file, ...others].filter((f) => f.starred || ++unstarred <= MAX_RECENT_FILES);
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
