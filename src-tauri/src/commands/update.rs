//! Automatic updates (D8): a manifest and signed installers on GitHub Releases, read by
//! `tauri-plugin-updater`. Nothing runs unless the front asks — at start-up when the preference
//! is on, or from Paramètres — and nothing installs without the user's click.

use serde::Serialize;
use specta::Type;
use tauri::AppHandle;
use tauri_plugin_updater::{Update, UpdaterExt};
use tauri_specta::Event;
use ygo_core::{AppError, ErrorCode};

use super::CommandResult;
use crate::events::UpdateProgress;

/// A newer version than the one running.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AvailableUpdate {
    pub version: String,
    pub current_version: String,
    /// When it was published, RFC 3339.
    pub date: Option<String>,
    /// The release notes, as written in the manifest.
    pub notes: Option<String>,
}

fn failed(error: tauri_plugin_updater::Error) -> AppError {
    tracing::warn!(%error, "update failed");
    AppError::new(ErrorCode::UpdateFailed, format!("Update failed: {error}"))
}

async fn find(app: &AppHandle) -> CommandResult<Option<Update>> {
    app.updater().map_err(failed)?.check().await.map_err(failed)
}

/// Asks the release manifest whether a newer version exists. `None`: up to date.
#[tauri::command]
#[specta::specta]
pub async fn check_update(app: AppHandle) -> CommandResult<Option<AvailableUpdate>> {
    Ok(find(&app).await?.map(|update| AvailableUpdate {
        version: update.version.clone(),
        current_version: update.current_version.clone(),
        date: update.date.and_then(|d| {
            d.format(&time::format_description::well_known::Rfc3339)
                .ok()
        }),
        notes: update.body.clone(),
    }))
}

/// Downloads the new installer, checks its signature against the public key built into this
/// version, and runs it. On Windows the installer closes ygo, updates it in place (per user, no
/// administrator) and starts it again; the data folder is not touched.
#[tauri::command]
#[specta::specta]
pub async fn install_update(app: AppHandle) -> CommandResult<()> {
    let Some(update) = find(&app).await? else {
        return Err(AppError::new(
            ErrorCode::UpdateFailed,
            "No newer version to install",
        ));
    };
    // Bytes as u32 (the front reads them as numbers; an installer is a few megabytes).
    let bytes = |n: u64| u32::try_from(n).unwrap_or(u32::MAX);
    let mut downloaded: u64 = 0;
    let progress = app.clone();
    update
        .download_and_install(
            |chunk, total| {
                downloaded += chunk as u64;
                let _ = UpdateProgress {
                    downloaded: bytes(downloaded),
                    total: total.map(bytes),
                }
                .emit(&progress);
            },
            || tracing::info!("update downloaded and verified"),
        )
        .await
        .map_err(failed)?;
    // macOS and Linux: the new version is in place, start it.
    app.restart();
}
