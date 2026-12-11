//! The wishlist: list, add (with merge), change, delete.

use tauri::State;
use ygo_core::Core;
use ygo_core::settings::CardLanguage;
use ygo_core::wants::{self, AddedWants, Want, WantInput};

use super::CommandResult;

/// Every want, by name, with its price in the latest snapshot and whether it is under its maximum.
#[tauri::command]
#[specta::specta]
pub async fn list_wants(core: State<'_, Core>, lang: CardLanguage) -> CommandResult<Vec<Want>> {
    wants::list(core.db(), lang)
}

/// Adds 1–500 wants; a target already wanted takes the larger quantity and the new maximum.
#[tauri::command]
#[specta::specta]
pub async fn add_wants(core: State<'_, Core>, wants: Vec<WantInput>) -> CommandResult<AddedWants> {
    wants::add(core.db(), wants)
}

#[tauri::command]
#[specta::specta]
pub async fn update_want(core: State<'_, Core>, id: String, want: WantInput) -> CommandResult<()> {
    wants::update(core.db(), &id, want)
}

/// Deletes 1–500 wants; returns them, for « Annuler » to add again.
#[tauri::command]
#[specta::specta]
pub async fn delete_wants(
    core: State<'_, Core>,
    ids: Vec<String>,
) -> CommandResult<Vec<WantInput>> {
    wants::delete(core.db(), &ids)
}
