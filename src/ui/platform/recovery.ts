import { storeFiles } from './storeFiles';

/** The recovery copies, through the Rust commands in src-tauri/src/recovery.rs (the app's data folder). */
export const recoveryFiles = storeFiles('recovery');
