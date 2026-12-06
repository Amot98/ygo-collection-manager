//! Application-level commands: information, preferences, the data folder.

use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;
use ygo_core::settings::{self, Settings, SettingsPatch};
use ygo_core::{AppError, AppInfo, Core};

use super::CommandResult;

#[tauri::command]
#[specta::specta]
pub async fn get_app_info(core: State<'_, Core>) -> CommandResult<AppInfo> {
    core.app_info()
}

#[tauri::command]
#[specta::specta]
pub async fn get_settings(core: State<'_, Core>) -> CommandResult<Settings> {
    settings::get(core.db())
}

#[tauri::command]
#[specta::specta]
pub async fn update_settings(
    core: State<'_, Core>,
    patch: SettingsPatch,
) -> CommandResult<Settings> {
    settings::update(core.db(), patch)
}

/// Opens `~/.ygo` in the system file manager.
#[tauri::command]
#[specta::specta]
pub async fn open_data_dir(app: AppHandle, core: State<'_, Core>) -> CommandResult<()> {
    app.opener()
        .open_path(core.home().root().display().to_string(), None::<&str>)
        .map_err(|error| {
            AppError::new(
                ygo_core::ErrorCode::FileIo,
                format!("Cannot open the data folder: {error}"),
            )
        })
}
