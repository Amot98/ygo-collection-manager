//! The user's corrections to reference data, as a file: the printings they added to or removed
//! from the Database (`database/corrections.rs`), the rarities they chose for Cardmarket products
//! and the products they removed (`prices/choices.rs`). Neither is in the collection's CSV, and both would be lost with
//! the database: the automatic backup writes this file next to the CSV
//! ([`FILE_NAME`]), and « Restaurer les corrections » reads it back.
//!
//! Restoring **merges**: each correction of the file replaces the one stored for the same printing
//! or product, and the others stay. A correction naming a set or a card the Database does not hold
//! yet is kept, and applies once an import brings them.

use std::path::Path;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::database::corrections::{self, PrintingCorrection};
use crate::error::{AppError, AppResult, ErrorCode, FieldError};
use crate::storage::Db;
use crate::vocabulary::DatabaseRarity;

/// The file's name in the backup folder.
pub const FILE_NAME: &str = "ygo-corrections.json";
/// What the file says it is, so another JSON file is refused for what it is.
pub const FORMAT: &str = "ygo-corrections";
/// The file layout this build writes; it reads this one and older ones.
pub const FORMAT_VERSION: u32 = 1;
/// Corrections are a few hundred lines at most; anything bigger is not such a file.
const SIZE_MAX: u64 = 8 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CorrectionsFile {
    format: String,
    version: u32,
    #[serde(default)]
    printings: Vec<PrintingCorrection>,
    #[serde(default)]
    price_rarities: Vec<PriceRarity>,
    /// Since 1.5.5; older files have none, and older builds ignore them.
    #[serde(default)]
    removed_products: Vec<RemovedProduct>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemovedProduct {
    id_product: u32,
    removed_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PriceRarity {
    id_product: u32,
    rarity: DatabaseRarity,
    chosen_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CorrectionsImport {
    /// Printing corrections read from the file and stored.
    pub printings: u32,
    /// Cardmarket product rarities read from the file and stored.
    pub price_rarities: u32,
    /// Cardmarket products removed from the prices, read from the file and stored.
    pub removed_products: u32,
    /// Lines of the file that name no valid printing or rarity, left out.
    pub skipped: u32,
}

/// The file's text: the same corrections always give the same text (no date in it), which the
/// backup's fingerprint relies on.
pub fn render(conn: &Connection) -> AppResult<String> {
    let mut statement = conn.prepare_cached(
        "select id_product, rarity, chosen_at from price_rarity_choices order by id_product",
    )?;
    let price_rarities = statement
        .query_map([], |row| {
            Ok(PriceRarity {
                id_product: row.get(0)?,
                rarity: row.get(1)?,
                chosen_at: row.get(2)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let removed_products = conn
        .prepare_cached(
            "select id_product, removed_at from price_products_removed order by id_product",
        )?
        .query_map([], |row| {
            Ok(RemovedProduct {
                id_product: row.get(0)?,
                removed_at: row.get(1)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let file = CorrectionsFile {
        format: FORMAT.to_owned(),
        version: FORMAT_VERSION,
        printings: corrections::all(conn)?,
        price_rarities,
        removed_products,
    };
    let mut text = serde_json::to_string_pretty(&file)?;
    text.push('\n');
    Ok(text)
}

/// Merges the corrections of the file at `path` into the stored ones, in one transaction.
pub fn import(db: &Db, path: &Path) -> AppResult<CorrectionsImport> {
    let file = parse(&read_file(path)?)?;
    let mut skipped = 0u32;
    let printings: Vec<PrintingCorrection> = file
        .printings
        .into_iter()
        .filter_map(|c| {
            let checked = corrections::checked(c);
            skipped += u32::from(checked.is_none());
            checked
        })
        .collect();
    let rarities: Vec<PriceRarity> = file
        .price_rarities
        .into_iter()
        .filter(|r| {
            let valid = r.id_product > 0 && r.rarity != DatabaseRarity::UNKNOWN;
            skipped += u32::from(!valid);
            valid
        })
        .collect();
    let removed: Vec<RemovedProduct> = file
        .removed_products
        .into_iter()
        .filter(|r| {
            skipped += u32::from(r.id_product == 0);
            r.id_product > 0
        })
        .collect();
    db.write(|tx| {
        for correction in &printings {
            corrections::restore(tx, correction)?;
        }
        for rarity in &rarities {
            tx.execute(
                "insert into price_rarity_choices (id_product, rarity, chosen_at) values (?1, ?2, ?3)
                 on conflict (id_product) do update set rarity = excluded.rarity, chosen_at = excluded.chosen_at",
                rusqlite::params![rarity.id_product, rarity.rarity, rarity.chosen_at],
            )?;
        }
        for product in &removed {
            tx.execute(
                "insert into price_products_removed (id_product, removed_at) values (?1, ?2)
                 on conflict (id_product) do update set removed_at = excluded.removed_at",
                rusqlite::params![product.id_product, product.removed_at],
            )?;
        }
        Ok(())
    })?;
    tracing::info!(path = %path.display(), printings = printings.len(), rarities = rarities.len(), "corrections restored");
    Ok(CorrectionsImport {
        printings: count(printings.len()),
        price_rarities: count(rarities.len()),
        removed_products: count(removed.len()),
        skipped,
    })
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

fn invalid(message: impl Into<String>) -> AppError {
    AppError::new(ErrorCode::CorrectionsFileInvalid, message)
}

fn read_file(path: &Path) -> AppResult<String> {
    if std::fs::metadata(path)?.len() > SIZE_MAX {
        return Err(invalid("The file is too big to be a corrections file"));
    }
    let bytes = std::fs::read(path)?;
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes);
    String::from_utf8(bytes.to_vec()).map_err(|_| invalid("The corrections file is not UTF-8 text"))
}

/// Checks what the file is before reading what it holds, so the error says which is wrong.
fn parse(text: &str) -> AppResult<CorrectionsFile> {
    let value: serde_json::Value =
        serde_json::from_str(text).map_err(|_| invalid("The file is not JSON"))?;
    if value.get("format").and_then(|f| f.as_str()) != Some(FORMAT) {
        return Err(invalid("This is not a ygo corrections file")
            .with_fields(vec![FieldError::new("format", "invalid")]));
    }
    let version = value.get("version").and_then(|v| v.as_u64()).unwrap_or(0);
    if version > u64::from(FORMAT_VERSION) {
        return Err(
            invalid("The corrections file was written by a newer version").with_fields(vec![
                FieldError::new("version", "too_new").with_value(version.to_string()),
            ]),
        );
    }
    serde_json::from_value(value).map_err(|error| {
        invalid(format!("The corrections file has invalid values: {error}"))
            .with_fields(vec![FieldError::new("printings", "invalid")])
    })
}
