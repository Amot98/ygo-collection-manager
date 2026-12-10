//! The Database: search, cards, sets, and its import.

use tauri::State;
use ygo_core::Core;
use ygo_core::database::corrections::{self, PrintingInput};
use ygo_core::database::import::{self, DatabaseImportRequest, DatabaseStatus};
use ygo_core::database::search::{
    self, CardDetail, CardSuggestion, DatabaseQuery, DatabaseResults, SetSummary,
};
use ygo_core::imports::job::ImportJob;
use ygo_core::settings::CardLanguage;
use ygo_core::vocabulary::ImportKind;

use super::CommandResult;

#[tauri::command]
#[specta::specta]
pub async fn search_database(
    core: State<'_, Core>,
    query: DatabaseQuery,
) -> CommandResult<DatabaseResults> {
    search::search(core.db(), query)
}

#[tauri::command]
#[specta::specta]
pub async fn autocomplete_cards(
    core: State<'_, Core>,
    q: String,
    lang: CardLanguage,
    limit: u32,
) -> CommandResult<Vec<CardSuggestion>> {
    search::autocomplete(core.db(), &q, lang, limit)
}

#[tauri::command]
#[specta::specta]
pub async fn get_card(
    core: State<'_, Core>,
    passcode: u32,
    lang: CardLanguage,
) -> CommandResult<CardDetail> {
    search::card(core.db(), passcode, lang)
}

#[tauri::command]
#[specta::specta]
pub async fn list_sets(core: State<'_, Core>) -> CommandResult<Vec<SetSummary>> {
    search::sets(core.db())
}

#[tauri::command]
#[specta::specta]
pub async fn list_database_archetypes(core: State<'_, Core>) -> CommandResult<Vec<String>> {
    search::archetypes(core.db())
}

#[tauri::command]
#[specta::specta]
pub async fn get_database_status(core: State<'_, Core>) -> CommandResult<DatabaseStatus> {
    import::status(core.db())
}

/// Starts an import on its own thread and returns at once; progress arrives as
/// `importJobUpdated` events.
#[tauri::command]
#[specta::specta]
pub async fn start_database_import(
    core: State<'_, Core>,
    request: DatabaseImportRequest,
) -> CommandResult<ImportJob> {
    import::start(&core, request)
}

#[tauri::command]
#[specta::specta]
pub async fn cancel_import(core: State<'_, Core>, job_id: String) -> CommandResult<ImportJob> {
    import::cancel(&core, &job_id)
}

/// The last imports, newest first (what the Data tab shows on opening).
#[tauri::command]
#[specta::specta]
pub async fn list_import_jobs(
    core: State<'_, Core>,
    kind: Option<ImportKind>,
) -> CommandResult<Vec<ImportJob>> {
    Ok(import::jobs(&core, kind))
}

/// Adds a printing upstream does not list (or restores one the user removed); kept across imports.
#[tauri::command]
#[specta::specta]
pub async fn add_printing(core: State<'_, Core>, printing: PrintingInput) -> CommandResult<()> {
    corrections::add_printing(core.db(), printing)
}

/// Removes a printing: one the user added is forgotten, one upstream lists stays removed.
#[tauri::command]
#[specta::specta]
pub async fn remove_printing(core: State<'_, Core>, printing: PrintingInput) -> CommandResult<()> {
    corrections::remove_printing(core.db(), printing)
}
