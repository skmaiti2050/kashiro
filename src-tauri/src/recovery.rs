//! AutoRecover (#12): the review being worked on is saved to `<app data>/recovery/<key>.json` so a crash
//! loses nothing. Same file format, key rules, atomic write and cleanup as saved reviews, in their own folder.
//! save_at also holds this folder to the saved reviews' cap (MAX_SESSIONS, 500 files): one more deletes the oldest copy.

use std::path::{Path, PathBuf};
use std::time::SystemTime;
use tauri::Manager;

use crate::sessions::{delete_at, in_dir, list_at, load_at, prune_at, save_at, SessionList};

const FOLDER: &str = "recovery";

fn recovery_path(data: &Path) -> PathBuf {
    data.join(FOLDER)
}

fn recovery_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let data = app.path().app_data_dir().map_err(|e| format!("could not find the app's data folder: {e}"))?;
    Ok(recovery_path(&data))
}

#[tauri::command]
pub async fn recovery_save(app: tauri::AppHandle, key: String, json: String) -> Result<(), String> {
    in_dir(recovery_dir(&app)?, "save the recovery copy", move |dir| save_at(dir, &key, &json)).await
}

#[tauri::command]
pub async fn recovery_load(app: tauri::AppHandle, key: String) -> Result<Option<String>, String> {
    in_dir(recovery_dir(&app)?, "read the recovery copy", move |dir| load_at(dir, &key)).await
}

#[tauri::command]
pub async fn recovery_list(app: tauri::AppHandle) -> Result<SessionList, String> {
    in_dir(recovery_dir(&app)?, "list the recovery copies", list_at).await
}

#[tauri::command]
pub async fn recovery_delete(app: tauri::AppHandle, key: String) -> Result<(), String> {
    in_dir(recovery_dir(&app)?, "delete the recovery copy", move |dir| delete_at(dir, &key)).await
}

#[tauri::command]
pub async fn recovery_prune(app: tauri::AppHandle, keep_days: u32) -> Result<(), String> {
    in_dir(recovery_dir(&app)?, "delete old recovery copies", move |dir| prune_at(dir, keep_days, SystemTime::now())).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, io};

    const KEY: &str = "3fa9c0d1e2f3a4b5";

    fn scratch(name: &str) -> PathBuf {
        let data = std::env::temp_dir().join(format!("kashiro-recovery-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&data);
        data
    }

    #[test]
    fn save_load_roundtrip_in_recovery_folder() {
        let data = scratch("roundtrip");
        let dir = recovery_path(&data);
        save_at(&dir, KEY, r#"{"v":1}"#).unwrap();
        assert!(data.join("recovery").join(format!("{KEY}.json")).is_file());
        assert_eq!(load_at(&dir, KEY).unwrap().as_deref(), Some(r#"{"v":1}"#));
        fs::remove_dir_all(&data).unwrap();
    }

    #[test]
    fn rejects_path_key() {
        let dir = recovery_path(&scratch("bad-key"));
        assert_eq!(save_at(&dir, "../x", "{}").unwrap_err().kind(), io::ErrorKind::InvalidInput);
        assert_eq!(load_at(&dir, "../x").unwrap_err().kind(), io::ErrorKind::InvalidInput);
    }

    #[test]
    fn prune_zero_deletes_all() {
        let data = scratch("prune");
        let dir = recovery_path(&data);
        save_at(&dir, KEY, "a").unwrap();
        save_at(&dir, "ab12", "b").unwrap();
        prune_at(&dir, 0, SystemTime::now()).unwrap();
        assert_eq!(load_at(&dir, KEY).unwrap(), None);
        assert_eq!(load_at(&dir, "ab12").unwrap(), None);
        fs::remove_dir_all(&data).unwrap();
    }
}
