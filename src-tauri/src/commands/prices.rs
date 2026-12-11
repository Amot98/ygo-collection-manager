//! Cardmarket prices: the import of an export, and the prices it yields.

use std::path::PathBuf;

use tauri::State;
use ygo_core::Core;
use ygo_core::imports::job::ImportJob;
use ygo_core::prices::files::{self, PriceFileInfo};
use ygo_core::prices::import::{self, PriceImportRequest};
use ygo_core::prices::moves::{self, PriceMoves};
use ygo_core::prices::query::{self, PrintingPrice};
use ygo_core::prices::{choices, download};
use ygo_core::settings::CardLanguage;
use ygo_core::vocabulary::DatabaseRarity;

use super::CommandResult;

/// What a chosen file is, so each of the three slots can say at once whether it holds the right
/// one. `path` comes from the native file dialog.
#[tauri::command]
#[specta::specta]
pub async fn inspect_price_file(path: String) -> CommandResult<PriceFileInfo> {
    files::inspect(&PathBuf::from(path))
}

/// Starts the import on its own thread; progress arrives as `importJobUpdated` events.
#[tauri::command]
#[specta::specta]
pub async fn import_prices(
    core: State<'_, Core>,
    request: PriceImportRequest,
) -> CommandResult<ImportJob> {
    import::start(&core, request)
}

/// Downloads Cardmarket's three files and imports them, on its own thread; progress arrives as
/// `importJobUpdated` events.
#[tauri::command]
#[specta::specta]
pub async fn download_prices(core: State<'_, Core>) -> CommandResult<ImportJob> {
    download::start(&core)
}

/// Every priced printing of a card, with its trend across imports.
#[tauri::command]
#[specta::specta]
pub async fn get_card_prices(
    core: State<'_, Core>,
    passcode: u32,
) -> CommandResult<Vec<PrintingPrice>> {
    query::card_prices(core.db(), passcode)
}

/// One price per card: the base printing in `setCode`, or the cheapest.
#[tauri::command]
#[specta::specta]
pub async fn get_best_prices(
    core: State<'_, Core>,
    passcodes: Vec<u32>,
    set_code: Option<String>,
) -> CommandResult<Vec<PrintingPrice>> {
    query::best_prices(core.db(), &passcodes, set_code.as_deref())
}

/// The rarity of a Cardmarket product, chosen by the user over the import's; `None` gives it back
/// to the import.
#[tauri::command]
#[specta::specta]
pub async fn choose_price_rarity(
    core: State<'_, Core>,
    id_product: u32,
    rarity: Option<DatabaseRarity>,
) -> CommandResult<()> {
    choices::choose_rarity(core.db(), id_product, rarity)
}

/// Removes a Cardmarket product from the card's prices: Cardmarket lists it, but it is not the
/// card. It is still listed by `get_card_prices`, marked `removed`, to be restored.
#[tauri::command]
#[specta::specta]
pub async fn remove_price_product(core: State<'_, Core>, id_product: u32) -> CommandResult<()> {
    choices::remove_product(core.db(), id_product)
}

/// Gives a removed Cardmarket product back to the card's prices.
#[tauri::command]
#[specta::specta]
pub async fn restore_price_product(core: State<'_, Core>, id_product: u32) -> CommandResult<()> {
    choices::restore_product(core.db(), id_product)
}

/// The collection's printings whose trend moved by at least the alert threshold (a preference)
/// between the two latest price updates, largest move first; names in `lang`.
#[tauri::command]
#[specta::specta]
pub async fn get_price_moves(
    core: State<'_, Core>,
    lang: CardLanguage,
) -> CommandResult<PriceMoves> {
    moves::moves(core.db(), lang)
}
