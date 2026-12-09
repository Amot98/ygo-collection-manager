//! The rarity the user chooses for a Cardmarket product. The files do not say which product is
//! which rarity, and the import leaves a product without one when nothing tells it reliably (four
//! products for one rarity, several of one tier). The user can tell it: the choice is theirs, kept
//! across imports (a product id never changes), and wins over whatever the import read.
//!
//! Any rarity can be chosen, not only those the Database knows for the card in the set: its lists
//! miss some (Legendary Modern Decks 2026 lists one rarity where Cardmarket has three products).

use rusqlite::params;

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
        let priced = match latest_snapshot(tx)? {
            Some((snapshot, _)) => tx
                .prepare_cached(
                    "select 1 from card_prices where snapshot_id = ?1 and id_product = ?2",
                )?
                .exists(params![snapshot, id_product])?,
            None => false,
        };
        if !priced {
            return Err(AppError::not_found(format!("No priced product {id_product}"))
                .with_fields(vec![FieldError::new("idProduct", "unknown")]));
        }
        if rarity == DatabaseRarity::UNKNOWN {
            return Err(AppError::validation("UNKNOWN is not a rarity one can choose")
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
