import { invoke } from '@tauri-apps/api/core';
import type { SessionFiles } from '../state/sessionStore';

/** One store's files, through the Rust commands `<name>_save`, `_load`, `_list`, `_delete` and `_prune` (the app's data folder). */
export function storeFiles(storeName: 'sessions' | 'recovery'): SessionFiles {
  const prefix = storeName === 'sessions' ? 'session' : 'recovery'; // the Rust commands are session_*, recovery_*
  return {
    save: (key, json) => invoke(`${prefix}_save`, { key, json }),
    load: (key) => invoke<string | null>(`${prefix}_load`, { key }),
    list: () => invoke<{ sessions: { key: string; json: string }[]; problems: string[] }>(`${prefix}_list`),
    delete: (key) => invoke(`${prefix}_delete`, { key }),
    prune: (keepDays) => invoke(`${prefix}_prune`, { keepDays }),
  };
}
