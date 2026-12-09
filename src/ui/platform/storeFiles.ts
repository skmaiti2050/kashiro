import { invoke } from '@tauri-apps/api/core';
import type { SessionFiles } from '../state/sessionStore';

type Listing = { sessions: { key: string; json: string }[]; problems: string[] };

// Each command name is written out: tests/deps/appCommands.test.ts checks every invoke literal against the Rust registry.
const SESSION_FILES: SessionFiles = {
  save: (key, json) => invoke('session_save', { key, json }),
  load: (key) => invoke<string | null>('session_load', { key }),
  list: () => invoke<Listing>('session_list'),
  delete: (key) => invoke('session_delete', { key }),
  prune: (keepDays) => invoke('session_prune', { keepDays }),
};

const RECOVERY_FILES: SessionFiles = {
  save: (key, json) => invoke('recovery_save', { key, json }),
  load: (key) => invoke<string | null>('recovery_load', { key }),
  list: () => invoke<Listing>('recovery_list'),
  delete: (key) => invoke('recovery_delete', { key }),
  prune: (keepDays) => invoke('recovery_prune', { keepDays }),
};

/** One store's files, through its Rust commands (the app's data folder). */
export function storeFiles(storeName: 'sessions' | 'recovery'): SessionFiles {
  return storeName === 'sessions' ? SESSION_FILES : RECOVERY_FILES;
}
