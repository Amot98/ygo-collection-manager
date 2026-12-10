//! The user's corrections to Cardmarket products. The files do not say which product is which
//! rarity, and the import leaves a product without one when nothing tells it reliably (four
//! products for one rarity, several of one tier). The user can tell it: the choice is theirs, kept
//! across imports (a product id never changes), and wins over whatever the import read. A product
//! that is not the card at all (a rarity Cardmarket lists by mistake) the user removes: it prices
//! nothing any more, until restored.
//!
//! Any rarity can be chosen, not only those the Database knows for the card in the set: its lists
//! miss some (Legendary Modern Decks 2026 lists one rarity where Cardmarket has three products).
//!
//! **The printings follow.** A product of a rarity means the card is printed at that rarity: the
//! Database's printings of the card in the set are corrected as « Corriger les impressions » would
//! (`database/corrections.rs`). A rarity chosen that the Database does not list is added, and it
//! replaces the rarity the product stood for until then when no other product stands for it (BLGG:
//! the Ultra Rare is an Overframe Ultra Rare). A rarity no product stands for any more is removed
//! when the user had added it (a choice changed, given back, a product removed).

use rusqlite::{Connection, OptionalExtension, Transaction, params};

use crate::database::corrections;
use crate::error::{AppError, AppResult, FieldError};
use crate::now;
use crate::prices::query::latest_snapshot;
use crate::storage::Db;
use crate::vocabulary::DatabaseRarity;

/// Sets the rarity of the product `id_product` of the latest snapshot; `None` gives it back to
/// the import.
pub fn choose_rarity(db: &Db, id_product: u32, rarity: Option<DatabaseRarity>) -> AppResult<()> {
    db.write(|tx| {
        let product = priced(tx, id_product)?;
        let Some(rarity) = rarity else {
            let forget = |tx: &Transaction<'_>| {
                tx.execute("delete from price_rarity_choices where id_product = ?1", [id_product])?;
                Ok(())
            };
            return match product {
                Some(product) => following(tx, &product, id_product, forget),
                None => forget(tx),
            };
        };
        let Some(product) = product else { return Err(unknown_product(id_product)) };
        if rarity == DatabaseRarity::UNKNOWN {
            return Err(AppError::validation("UNKNOWN is not a rarity one can choose")
            .with_fields(vec![
                FieldError::new("rarity", "unknown_value").with_value(rarity.as_str()),
            ]));
        }
        following(tx, &product, id_product, |tx| {
            tx.execute(
                "insert into price_rarity_choices (id_product, rarity, chosen_at) values (?1, ?2, ?3)
                 on conflict (id_product) do update set rarity = excluded.rarity, chosen_at = excluded.chosen_at",
                params![id_product, rarity, now()],
            )?;
            Ok(())
        })
    })
}

/// Removes the product `id_product` of the latest snapshot from the card's prices: Cardmarket
/// lists it, but it is not the card (a rarity it does not exist at). Removing it again changes
/// nothing.
pub fn remove_product(db: &Db, id_product: u32) -> AppResult<()> {
    db.write(|tx| {
        let Some(product) = priced(tx, id_product)? else { return Err(unknown_product(id_product)) };
        following(tx, &product, id_product, |tx| {
            tx.execute(
                "insert or ignore into price_products_removed (id_product, removed_at) values (?1, ?2)",
                params![id_product, now()],
            )?;
            Ok(())
        })
    })
}

/// Gives a removed product back to the card's prices; one not removed is left as it is.
pub fn restore_product(db: &Db, id_product: u32) -> AppResult<()> {
    db.write(|tx| {
        let restore = |tx: &Transaction<'_>| {
            tx.execute(
                "delete from price_products_removed where id_product = ?1",
                [id_product],
            )?;
            Ok(())
        };
        match priced(tx, id_product)? {
            Some(product) => following(tx, &product, id_product, restore),
            None => restore(tx),
        }
    })
}

fn unknown_product(id_product: u32) -> AppError {
    AppError::not_found(format!("No priced product {id_product}"))
        .with_fields(vec![FieldError::new("idProduct", "unknown")])
}

/// The (set, card) a product of the latest snapshot prices, if it is in it.
struct Product {
    set_code: String,
    passcode: u32,
}

fn priced(conn: &Connection, id_product: u32) -> AppResult<Option<Product>> {
    let Some((snapshot, _)) = latest_snapshot(conn)? else {
        return Ok(None);
    };
    Ok(conn
        .prepare_cached(
            "select set_code, passcode from card_prices where snapshot_id = ?1 and id_product = ?2",
        )?
        .query_row(params![snapshot, id_product], |row| {
            Ok(Product {
                set_code: row.get(0)?,
                passcode: row.get(1)?,
            })
        })
        .optional()?)
}

/// The rarity each product of the (set, card) stands for, as the prices show it: the user's, else
/// the import's unless the user gave it to another product; none for a removed product.
fn standing(conn: &Connection, product: &Product) -> AppResult<Vec<(u32, Option<DatabaseRarity>)>> {
    let Some((snapshot, _)) = latest_snapshot(conn)? else {
        return Ok(Vec::new());
    };
    let rows = conn
        .prepare_cached(
            "select p.id_product, p.rarity, rc.rarity, pr.id_product is not null
             from card_prices p
             left join price_rarity_choices rc on rc.id_product = p.id_product
             left join price_products_removed pr on pr.id_product = p.id_product
             where p.snapshot_id = ?1 and p.set_code = ?2 and p.passcode = ?3",
        )?
        .query_map(
            params![snapshot, product.set_code, product.passcode],
            |row| {
                Ok((
                    row.get::<_, u32>(0)?,
                    row.get::<_, Option<DatabaseRarity>>(1)?,
                    row.get::<_, Option<DatabaseRarity>>(2)?,
                    row.get::<_, bool>(3)?,
                ))
            },
        )?
        .collect::<Result<Vec<_>, _>>()?;
    let chosen: Vec<DatabaseRarity> = rows.iter().filter(|r| !r.3).filter_map(|r| r.2).collect();
    Ok(rows
        .into_iter()
        .map(|(id, import, choice, removed)| {
            let rarity = if removed {
                None
            } else {
                choice.or(import.filter(|r| !chosen.contains(r)))
            };
            (id, rarity)
        })
        .collect())
}

/// Applies `change` to the product, then corrects the card's printings in the set to follow what
/// the product stands for (see the module's documentation).
fn following(
    tx: &Transaction<'_>,
    product: &Product,
    id_product: u32,
    change: impl FnOnce(&Transaction<'_>) -> AppResult<()>,
) -> AppResult<()> {
    let of = |rarities: &[(u32, Option<DatabaseRarity>)]| {
        rarities
            .iter()
            .find(|(id, _)| *id == id_product)
            .and_then(|(_, r)| *r)
    };
    let was = of(&standing(tx, product)?);
    change(tx)?;
    let after = standing(tx, product)?;
    let now = of(&after);
    if was == now {
        return Ok(());
    }
    let (set, passcode) = (product.set_code.as_str(), product.passcode);
    let mut new_rarity = false;
    if let Some(rarity) = now.filter(|r| *r != DatabaseRarity::UNKNOWN)
        && !printed(tx, set, passcode, rarity)?
        && let Some(number) = number_for(tx, set, passcode, was)?
    {
        corrections::print(tx, set, passcode, &number, rarity)?;
        new_rarity = true;
    }
    if let Some(old) = was.filter(|r| *r != DatabaseRarity::UNKNOWN) {
        let still = after
            .iter()
            .any(|(id, r)| *id != id_product && *r == Some(old));
        if !still && (new_rarity || corrections::added(tx, set, passcode, old)?) {
            corrections::unprint(tx, set, passcode, old)?;
        }
    }
    Ok(())
}

fn printed(conn: &Connection, set: &str, passcode: u32, rarity: DatabaseRarity) -> AppResult<bool> {
    Ok(conn
        .prepare_cached(
            "select 1 from set_cards where set_code = ?1 and passcode = ?2 and rarity = ?3",
        )?
        .exists(params![set, passcode, rarity])?)
}

/// The number a new printing of the card in the set takes: that of the rarity the product stood
/// for, else the card's lowest in the set (BLGG-146 is BLGG-146 at every rarity).
fn number_for(
    conn: &Connection,
    set: &str,
    passcode: u32,
    was: Option<DatabaseRarity>,
) -> AppResult<Option<String>> {
    Ok(conn
        .prepare_cached(
            "select number from set_cards where set_code = ?1 and passcode = ?2
             order by (rarity is ?3) desc, number limit 1",
        )?
        .query_row(params![set, passcode, was], |row| row.get(0))
        .optional()?)
}
