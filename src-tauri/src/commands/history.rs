//! The undo journal.

use tauri::State;
use ygo_core::Core;
use ygo_core::history::{self, History, HistoryOutcome};

use super::CommandResult;

#[tauri::command]
#[specta::specta]
pub async fn get_history(core: State<'_, Core>, limit: u32) -> CommandResult<History> {
    history::history(core.db(), limit)
}

#[tauri::command]
#[specta::specta]
pub async fn undo(core: State<'_, Core>) -> CommandResult<HistoryOutcome> {
    history::undo(core.db())
}

#[tauri::command]
#[specta::specta]
pub async fn redo(core: State<'_, Core>) -> CommandResult<HistoryOutcome> {
    history::redo(core.db())
}

/// « Revenir ici » : undoes this change and every later one.
#[tauri::command]
#[specta::specta]
pub async fn rewind_to(core: State<'_, Core>, change_id: String) -> CommandResult<HistoryOutcome> {
    history::rewind_to(core.db(), &change_id)
}

/// « Annuler ce changement » : puts back what this change replaced, as a new undoable change.
#[tauri::command]
#[specta::specta]
pub async fn revert_change(
    core: State<'_, Core>,
    change_id: String,
) -> CommandResult<HistoryOutcome> {
    history::revert(core.db(), &change_id)
}
