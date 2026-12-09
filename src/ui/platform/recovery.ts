import { invoke } from '@tauri-apps/api/core';
import type { RecoveryFiles } from '../state/recoveryStore';

/** The recovery copies, through the Rust commands in src-tauri/src/recovery.rs (the app's data folder). */
export const recoveryFiles: RecoveryFiles = {
  save: (key, json) => invoke('recovery_save', { key, json }),
  load: (key) => invoke<string | null>('recovery_load', { key }),
  list: () => invoke<{ sessions: { key: string; json: string }[]; problems: string[] }>('recovery_list'),
  delete: (key) => invoke('recovery_delete', { key }),
  prune: (keepDays) => invoke('recovery_prune', { keepDays }),
};
