import type { SessionFiles } from '../state/sessionStore';
import { storage } from './storage';

/** One entry in a store: its JSON and when it was last written (ms since 1970). */
interface StoredEntry {
  json: string;
  savedAt: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The files of one browser-storage store (platform-web/storage.ts), with the desktop's contract. */
export function storeFiles(storeName: 'sessions' | 'recovery'): SessionFiles {
  return {
    save: async (key, json) => {
      const entry: StoredEntry = { json, savedAt: Date.now() };
      await (await storage()).put(storeName, key, entry);
    },
    load: async (key) => (await (await storage()).get<StoredEntry>(storeName, key))?.json ?? null,
    list: async () => {
      const entries = await (await storage()).entries<StoredEntry>(storeName);
      return { sessions: entries.map(([key, entry]) => ({ key, json: entry.json })), problems: [] };
    },
    delete: async (key) => {
      await (await storage()).delete(storeName, key);
    },
    prune: async (keepDays) => {
      const store = await storage();
      const oldest = Date.now() - keepDays * DAY_MS;
      const entries = await store.entries<StoredEntry>(storeName);
      // keepDays 0 deletes every entry, including one saved this millisecond.
      const expired = entries.filter(([, entry]) => keepDays === 0 || entry.savedAt < oldest);
      await Promise.all(expired.map(([key]) => store.delete(storeName, key)));
    },
  };
}
