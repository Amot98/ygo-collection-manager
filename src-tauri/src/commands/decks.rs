//! Decks: list, read, create, save, duplicate, delete, the cards the deck builder shows, the
//! files a deck is imported from or exported to, and the tournament deck sheet.

use std::path::PathBuf;

use tauri::{AppHandle, Manager, State};
use ygo_core::decks::sheet::DeckSheetInput;
use ygo_core::decks::{self, Deck, DeckCard, DeckInput, DeckSummary};
use ygo_core::settings::CardLanguage;
use ygo_core::{AppError, Core};

use super::CommandResult;

/// Every deck, most recently changed first, with what the list shows (sizes, problems,
/// ownership, value, Genesys points).
#[tauri::command]
#[specta::specta]
pub async fn list_decks(core: State<'_, Core>) -> CommandResult<Vec<DeckSummary>> {
    decks::list(core.db())
}

#[tauri::command]
#[specta::specta]
pub async fn get_deck(core: State<'_, Core>, id: String) -> CommandResult<Deck> {
    decks::get(core.db(), &id)
}

#[tauri::command]
#[specta::specta]
pub async fn create_deck(core: State<'_, Core>, deck: DeckInput) -> CommandResult<Deck> {
    decks::create(core.db(), deck)
}

#[tauri::command]
#[specta::specta]
pub async fn update_deck(
    core: State<'_, Core>,
    id: String,
    deck: DeckInput,
) -> CommandResult<Deck> {
    decks::update(core.db(), &id, deck)
}

/// A copy of the deck, named by the window (« Copie de … »).
#[tauri::command]
#[specta::specta]
pub async fn duplicate_deck(
    core: State<'_, Core>,
    id: String,
    name: String,
) -> CommandResult<Deck> {
    decks::duplicate(core.db(), &id, &name)
}

#[tauri::command]
#[specta::specta]
pub async fn delete_deck(core: State<'_, Core>, id: String) -> CommandResult<()> {
    decks::delete(core.db(), &id)
}

/// The cards behind these passcodes (at most 500), each once, with the copies owned and the
/// cheapest market trend.
#[tauri::command]
#[specta::specta]
pub async fn get_deck_cards(
    core: State<'_, Core>,
    passcodes: Vec<u32>,
    lang: CardLanguage,
) -> CommandResult<Vec<DeckCard>> {
    decks::deck_cards(core.db(), &passcodes, lang)
}

/// A deck file chosen in the native dialog (`.ydk`, a text list), as text (1 MB at most).
#[tauri::command]
#[specta::specta]
pub async fn read_deck_file(path: String) -> CommandResult<String> {
    decks::files::read(&PathBuf::from(path))
}

/// Writes an exported deck where the native dialog said.
#[tauri::command]
#[specta::specta]
pub async fn write_deck_file(path: String, text: String) -> CommandResult<()> {
    decks::files::write(&PathBuf::from(path), &text)
}

/// Fills Konami's tournament deck sheet with a deck and writes the PDF where the native dialog
/// said. The sheet is downloaded the first time, off the async runtime's threads.
#[tauri::command]
#[specta::specta]
pub async fn write_deck_sheet(
    app: AppHandle,
    sheet: DeckSheetInput,
    path: String,
) -> CommandResult<()> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Core>()
            .write_deck_sheet(sheet, &PathBuf::from(path))
    })
    .await
    .map_err(|error| AppError::internal(format!("deck sheet stopped: {error}")))?
}
