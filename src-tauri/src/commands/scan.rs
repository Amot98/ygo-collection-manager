//! The scan folder: « Photos à valider » (D22). Choosing the folder is a preference
//! (`update_settings` with `scanDir`).

use tauri::State;
use ygo_core::Core;
use ygo_core::scan::{self, ScanInbox};

use super::CommandResult;

/// The folder watched (or the phone's camera folder to propose) and the photos waiting.
#[tauri::command]
#[specta::specta]
pub async fn get_scan_inbox(core: State<'_, Core>) -> CommandResult<ScanInbox> {
    scan::inbox(core.db())
}

/// Takes a photo out of the queue for good: added, or dismissed.
#[tauri::command]
#[specta::specta]
pub async fn settle_scan_photo(core: State<'_, Core>, name: String) -> CommandResult<()> {
    scan::settle(core.db(), &name)
}

/// Reads a photo of the queue again.
#[tauri::command]
#[specta::specta]
pub async fn retry_scan_photo(core: State<'_, Core>, name: String) -> CommandResult<()> {
    scan::retry(core.db(), &name)
}
