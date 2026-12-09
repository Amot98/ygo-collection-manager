//! The rarity the user chooses for a Cardmarket product. The files do not say which product is
//! which rarity, and the import leaves a product without one when nothing tells it reliably (four
//! products for one rarity, several of one tier). The user can tell it: the choice is theirs, kept
//! across imports (a product id never changes), and wins over whatever the import read.
//!
//! Only a rarity the Database knows for the product's card in its set can be chosen.

use rusqlite::{OptionalExtension, params};

use crate::error::{AppError, AppResult, FieldError};
use crate::now;
use crate::prices::query::latest_snapshot;
use crate::storage::Db;
use crate::vocabulary::DatabaseRarity;

/// Sets the rarity of the product `id_product` of the latest snapshot; `None` gives it back to
/// the import.
pub fn choose_rarity(db: &Db, id_product: u32, rarity: Option<DatabaseRarity>) -> AppResult<()> {
    db.write(|tx| {
        let Some(rarity) = rarity else {
            tx.execute("delete from price_rarity_choices where id_product = ?1", [id_product])?;
            return Ok(());
        };
        let printing: Option<(String, u32)> = match latest_snapshot(tx)? {
            Some((snapshot, _)) => tx
                .query_row(
                    "select set_code, passcode from card_prices where snapshot_id = ?1 and id_product = ?2",
                    params![snapshot, id_product],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()?,
            None => None,
        };
        let Some((set_code, passcode)) = printing else {
            return Err(AppError::not_found(format!("No priced product {id_product}"))
                .with_fields(vec![FieldError::new("idProduct", "unknown")]));
        };
        let known = tx
            .prepare_cached(
                "select 1 from set_cards where set_code = ?1 and passcode = ?2 and rarity = ?3",
            )?
            .exists(params![set_code, passcode, rarity])?;
        if !known || rarity == DatabaseRarity::UNKNOWN {
            return Err(AppError::validation(format!(
                "The Database does not print this card at {rarity} in {set_code}"
            ))
            .with_fields(vec![
                FieldError::new("rarity", "unknown_value").with_value(rarity.as_str()),
            ]));
        }
        tx.execute(
            "insert into price_rarity_choices (id_product, rarity, chosen_at) values (?1, ?2, ?3)
             on conflict (id_product) do update set rarity = excluded.rarity, chosen_at = excluded.chosen_at",
            params![id_product, rarity, now()],
        )?;
        Ok(())
    })
}
