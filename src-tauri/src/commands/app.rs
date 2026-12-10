//! Application-level commands: information, preferences, custom themes, the data folder, the
//! automatic backup and its corrections file, the settings file.

use std::path::PathBuf;

use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;
use ygo_core::backup::{self, BackupStatus};
use ygo_core::corrections_file::{self, CorrectionsImport};
use ygo_core::settings::{self, Settings, SettingsPatch};
use ygo_core::settings_file::{self, SettingsExport, SettingsImport};
use ygo_core::themes::{self, CustomTheme, ThemeInput, ThemeLibrary};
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

#[tauri::command]
#[specta::specta]
pub async fn list_themes(core: State<'_, Core>) -> CommandResult<ThemeLibrary> {
    themes::list(core.db())
}

#[tauri::command]
#[specta::specta]
pub async fn create_theme(core: State<'_, Core>, theme: ThemeInput) -> CommandResult<CustomTheme> {
    themes::create(core.db(), theme)
}

#[tauri::command]
#[specta::specta]
pub async fn update_theme(
    core: State<'_, Core>,
    id: String,
    theme: ThemeInput,
) -> CommandResult<CustomTheme> {
    themes::update(core.db(), &id, theme)
}

/// Built-in themes included; deleting the active theme moves the preferences to the first theme
/// left. Returns the stored record, if the theme had one, for « Annuler ».
#[tauri::command]
#[specta::specta]
pub async fn delete_theme(core: State<'_, Core>, id: String) -> CommandResult<Option<CustomTheme>> {
    themes::delete(core.db(), &id)
}

/// « Annuler » after a deletion: the theme comes back with its id.
#[tauri::command]
#[specta::specta]
pub async fn restore_theme(
    core: State<'_, Core>,
    theme: CustomTheme,
) -> CommandResult<CustomTheme> {
    themes::restore(core.db(), theme)
}

/// A built-in theme as shipped: listed again, its edits dropped.
#[tauri::command]
#[specta::specta]
pub async fn reset_builtin_theme(core: State<'_, Core>, id: String) -> CommandResult<()> {
    themes::reset_builtin(core.db(), &id)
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

/// The automatic backup's folder, last success and last failure.
#[tauri::command]
#[specta::specta]
pub async fn get_backup_status(core: State<'_, Core>) -> CommandResult<BackupStatus> {
    backup::status(core.db())
}

/// « Sauvegarder maintenant »: a backup into the chosen folder, changed or not.
#[tauri::command]
#[specta::specta]
pub async fn backup_now(core: State<'_, Core>) -> CommandResult<BackupStatus> {
    backup::backup_now(core.db())
}

/// The preferences, themes and saved filters as a JSON file; `path` comes from the native save
/// dialog.
#[tauri::command]
#[specta::specta]
pub async fn export_settings(core: State<'_, Core>, path: String) -> CommandResult<SettingsExport> {
    settings_file::export(core.db(), &PathBuf::from(path))
}

/// Replaces the preferences, themes and saved filters with a file's; `path` comes from the native
/// file dialog.
#[tauri::command]
#[specta::specta]
pub async fn import_settings(core: State<'_, Core>, path: String) -> CommandResult<SettingsImport> {
    settings_file::import(core.db(), &PathBuf::from(path))
}

/// « Restaurer les corrections »: merges the printing corrections and product rarities of a
/// `ygo-corrections.json`; `path` comes from the native file dialog.
#[tauri::command]
#[specta::specta]
pub async fn import_corrections(
    core: State<'_, Core>,
    path: String,
) -> CommandResult<CorrectionsImport> {
    corrections_file::import(core.db(), &PathBuf::from(path))
}
