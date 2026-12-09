import { storeFiles } from './storeFiles';

/**
 * The saved-review files, through the Rust commands in src-tauri/src/sessions.rs: they live in the app's
 * data folder, which the webview's fs scope (only files the user chose) does not reach.
 */
export const sessionFiles = storeFiles('sessions');
