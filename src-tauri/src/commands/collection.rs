//! The collection: rows, search, ownership, saved filters, CSV.

use std::path::PathBuf;

use tauri::{AppHandle, Manager, State};
use ygo_core::collection::breakdown::{self, CollectionBreakdown};
use ygo_core::collection::cards::{
    self, AddedCard, AddedCards, BulkOutcome, BulkUpdate, CardOwnership, CollectionSummary,
    SetOption,
};
use ygo_core::collection::completion::{self, SetCompletion};
use ygo_core::collection::csv::{self, ExportOutcome, ImportMode, ImportOutcome};
use ygo_core::collection::model::{CollectionCard, UpsertCard};
use ygo_core::collection::saved_filters::{self, SaveFilter, SavedFilter};
use ygo_core::collection::search::{self, CollectionFilters, CollectionPage, CollectionQuery};
use ygo_core::collection::value::{self, ValuePoint};
use ygo_core::recognize::{self, PhotoRecognition};
use ygo_core::settings::CardLanguage;
use ygo_core::vocabulary::FilterScope;
use ygo_core::{AppError, Core};

use super::CommandResult;

#[tauri::command]
#[specta::specta]
pub async fn get_collection_summary(core: State<'_, Core>) -> CommandResult<CollectionSummary> {
    cards::summary(core.db())
}

#[tauri::command]
#[specta::specta]
pub async fn search_collection(
    core: State<'_, Core>,
    query: CollectionQuery,
) -> CommandResult<CollectionPage> {
    search::search(core.db(), query)
}

/// The estimated value of what a search matches (the whole collection without `q`, `ask` or filters),
/// priced at each kept Cardmarket import.
#[tauri::command]
#[specta::specta]
pub async fn get_collection_value_history(
    core: State<'_, Core>,
    q: Option<String>,
    ask: Option<String>,
    filters: CollectionFilters,
) -> CommandResult<Vec<ValuePoint>> {
    value::value_history(core.db(), q.as_deref(), ask.as_deref(), &filters)
}

/// For each set the matching copies are in: cards owned out of the set's, and the cost of the rest.
#[tauri::command]
#[specta::specta]
pub async fn get_set_completion(
    core: State<'_, Core>,
    q: Option<String>,
    ask: Option<String>,
    filters: CollectionFilters,
) -> CommandResult<Vec<SetCompletion>> {
    completion::set_completion(core.db(), q.as_deref(), ask.as_deref(), &filters)
}

/// How the matching copies divide up by rarity, language, condition, set and archetype.
#[tauri::command]
#[specta::specta]
pub async fn get_collection_breakdown(
    core: State<'_, Core>,
    q: Option<String>,
    ask: Option<String>,
    filters: CollectionFilters,
) -> CommandResult<CollectionBreakdown> {
    breakdown::breakdown(core.db(), q.as_deref(), ask.as_deref(), &filters)
}

#[tauri::command]
#[specta::specta]
pub async fn add_card(core: State<'_, Core>, card: UpsertCard) -> CommandResult<AddedCard> {
    cards::add_card(core.db(), card)
}

#[tauri::command]
#[specta::specta]
pub async fn add_cards(core: State<'_, Core>, cards: Vec<UpsertCard>) -> CommandResult<AddedCards> {
    cards::add_cards(core.db(), cards)
}

#[tauri::command]
#[specta::specta]
pub async fn update_card(
    core: State<'_, Core>,
    id: String,
    expected_version: u32,
    card: UpsertCard,
) -> CommandResult<CollectionCard> {
    cards::update_card(core.db(), &id, expected_version, card)
}

#[tauri::command]
#[specta::specta]
pub async fn bulk_update_cards(
    core: State<'_, Core>,
    update: BulkUpdate,
) -> CommandResult<BulkOutcome> {
    cards::bulk_update(core.db(), update)
}

#[tauri::command]
#[specta::specta]
pub async fn delete_card(core: State<'_, Core>, id: String) -> CommandResult<()> {
    cards::delete_card(core.db(), &id)
}

#[tauri::command]
#[specta::specta]
pub async fn delete_cards(core: State<'_, Core>, ids: Vec<String>) -> CommandResult<BulkOutcome> {
    cards::delete_cards(core.db(), ids)
}

#[tauri::command]
#[specta::specta]
pub async fn get_ownership(
    core: State<'_, Core>,
    passcodes: Vec<u32>,
) -> CommandResult<Vec<CardOwnership>> {
    cards::ownership(core.db(), passcodes)
}

#[tauri::command]
#[specta::specta]
pub async fn list_collection_archetypes(core: State<'_, Core>) -> CommandResult<Vec<String>> {
    cards::archetypes(core.db())
}

#[tauri::command]
#[specta::specta]
pub async fn list_collection_sets(core: State<'_, Core>) -> CommandResult<Vec<SetOption>> {
    cards::sets(core.db())
}

/// `path` comes from the native file dialog.
#[tauri::command]
#[specta::specta]
pub async fn import_collection_csv(
    core: State<'_, Core>,
    path: String,
    mode: ImportMode,
) -> CommandResult<ImportOutcome> {
    csv::import(core.db(), &PathBuf::from(path), mode)
}

/// `path` comes from the native save dialog.
#[tauri::command]
#[specta::specta]
pub async fn export_collection_csv(
    core: State<'_, Core>,
    path: String,
) -> CommandResult<ExportOutcome> {
    csv::export(core.db(), &PathBuf::from(path))
}

/// The card on a photo chosen in the native dialog, read with the system's OCR, to fill the card
/// form. A few seconds at most, off the async runtime's threads.
#[tauri::command]
#[specta::specta]
pub async fn recognize_card_photo(
    app: AppHandle,
    path: String,
    lang: CardLanguage,
) -> CommandResult<PhotoRecognition> {
    tauri::async_runtime::spawn_blocking(move || {
        recognize::recognize_photo(app.state::<Core>().db(), &PathBuf::from(path), lang)
    })
    .await
    .map_err(|error| AppError::internal(format!("photo recognition stopped: {error}")))?
}

#[tauri::command]
#[specta::specta]
pub async fn list_saved_filters(
    core: State<'_, Core>,
    scope: FilterScope,
) -> CommandResult<Vec<SavedFilter>> {
    saved_filters::list(core.db(), scope)
}

#[tauri::command]
#[specta::specta]
pub async fn save_filter(core: State<'_, Core>, filter: SaveFilter) -> CommandResult<SavedFilter> {
    saved_filters::save(core.db(), filter)
}

#[tauri::command]
#[specta::specta]
pub async fn delete_saved_filter(core: State<'_, Core>, id: String) -> CommandResult<SavedFilter> {
    saved_filters::delete(core.db(), &id)
}
