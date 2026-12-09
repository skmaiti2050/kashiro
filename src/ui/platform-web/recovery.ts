import type { RecoveryFiles } from '../state/recoveryStore';
import { storage } from './storage';

/** One recovery copy in the `recovery` store: its JSON and when it was last written (ms since 1970). */
interface StoredCopy {
  json: string;
  savedAt: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The recovery copies in the browser's storage (platform-web/storage.ts), with the desktop's contract. */
export const recoveryFiles = {
  save: async (key, json) => {
    const copy: StoredCopy = { json, savedAt: Date.now() };
    await (await storage()).put('recovery', key, copy);
  },
  load: async (key) => (await (await storage()).get<StoredCopy>('recovery', key))?.json ?? null,
  list: async () => {
    const entries = await (await storage()).entries<StoredCopy>('recovery');
    return { sessions: entries.map(([key, copy]) => ({ key, json: copy.json })), problems: [] };
  },
  delete: async (key) => {
    await (await storage()).delete('recovery', key);
  },
  prune: async (keepDays) => {
    const store = await storage();
    const oldest = Date.now() - keepDays * DAY_MS;
    const entries = await store.entries<StoredCopy>('recovery');
    // keepDays 0 deletes every copy, including one saved this millisecond.
    const expired = entries.filter(([, copy]) => keepDays === 0 || copy.savedAt < oldest);
    await Promise.all(expired.map(([key]) => store.delete('recovery', key)));
  },
} satisfies RecoveryFiles;
