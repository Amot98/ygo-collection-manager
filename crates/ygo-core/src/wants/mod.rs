//! The wishlist: cards the user wants, each with a target — a set, a rarity, both or neither — a
//! quantity and, if they give one, the most they would pay. Its prices come from the latest price
//! snapshot: the cheapest Cardmarket product that matches the target. A want is « sous votre
//! seuil » when that price is at most its maximum, and « passée sous votre seuil » when it was
//! above it in the snapshot before: the latest price update brought it down.
//!
//! Like decks, the wishlist belongs to the user but is not in the collection's journal: a deleted
//! want is restored by adding it again.

#[cfg(test)]
mod tests;

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::collection::cards::validation;
use crate::collection::store as collection_store;
use crate::error::{AppError, AppResult, FieldError};
use crate::now;
use crate::prices::query::NOT_REMOVED;
use crate::settings::CardLanguage;
use crate::storage::Db;
use crate::vocabulary::{CollectionRarity, Frame};

/// Wants one call may add or delete.
pub const BATCH_MAX: usize = 500;
pub const QUANTITY_MAX: u32 = 99;
pub const SET_CODE_MAX: usize = 8;
/// 1 000 000 €: beyond any card, below anything that could overflow.
pub const PRICE_MAX_CENTS: u32 = 100_000_000;

/// What the window sends to add or change a want.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct WantInput {
    pub passcode: u32,
    /// The set wanted (`LOB`), 1–8 characters once trimmed; absent: any set.
    #[serde(default)]
    #[specta(optional)]
    pub set_code: Option<String>,
    /// The rarity wanted; absent: any rarity.
    #[serde(default)]
    #[specta(optional)]
    pub rarity: Option<CollectionRarity>,
    /// 1–99.
    pub quantity: u32,
    /// The most the user would pay for one copy; absent: no maximum, no alert.
    #[serde(default)]
    #[specta(optional)]
    pub max_price_cents: Option<u32>,
}

/// The cheapest product of the latest snapshot that matches a want's target.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct WantPrice {
    /// The Cardmarket product: its page is where the card is sold.
    pub id_product: u32,
    pub set_code: String,
    pub trend_cents: u32,
    /// The cheapest matching trend in the snapshot before; `None` without one.
    pub previous_trend_cents: Option<u32>,
    pub updated_at: String,
}

/// A want as the wishlist shows it.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Want {
    pub id: String,
    pub passcode: u32,
    /// In the requested language, English failing a translation; the passcode when the Database
    /// no longer has the card.
    pub name: String,
    /// The English name, as Cardmarket's Wants import reads it.
    pub english_name: String,
    /// `None` when the Database no longer has the card.
    pub frame: Option<Frame>,
    pub set_code: Option<String>,
    /// The set's name in the Database.
    pub set_name: Option<String>,
    /// Cardmarket's name for the set: that of the priced product's expansion, when known.
    pub expansion_name: Option<String>,
    pub rarity: Option<CollectionRarity>,
    pub quantity: u32,
    pub max_price_cents: Option<u32>,
    /// `None` without prices, or without a product matching the target.
    pub price: Option<WantPrice>,
    /// The price is at most the maximum.
    pub below: bool,
    /// Below now, above in the snapshot before: the latest price update brought it down.
    pub newly_below: bool,
    /// Copies the collection holds that match the target.
    pub owned: u32,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AddedWants {
    /// The want each input went to, in order.
    pub ids: Vec<String>,
    /// Inputs whose target was already wanted: its quantity rose to theirs if lower, and their
    /// maximum, when they gave one, replaced its own.
    pub merged: u32,
}

/// Every want, by name in `lang`.
pub fn list(db: &Db, lang: CardLanguage) -> AppResult<Vec<Want>> {
    db.read(|conn| {
        let collection_id = collection_store::collection_id(conn)?;
        let mut statement = conn.prepare(
            "select w.id, w.passcode, coalesce(t.name, c.name, cast(w.passcode as text)),
                    coalesce(c.name, cast(w.passcode as text)), c.frame, w.set_code, s.name, w.rarity,
                    w.quantity, w.max_price_cents, w.created_at, w.updated_at,
                    (select coalesce(sum(o.quantity), 0) from collection_cards o
                     where o.collection_id = ?2 and o.passcode = w.passcode
                       and (w.set_code is null or o.set_code = w.set_code)
                       and (w.rarity is null or o.rarity = w.rarity))
             from wants w
             left join cards c on c.passcode = w.passcode
             left join card_translations t on t.passcode = w.passcode and t.lang = ?1
             left join sets s on s.code = w.set_code
             order by fold(coalesce(t.name, c.name, '')), w.set_code, w.rarity, w.id",
        )?;
        let mut wants = statement
            .query_map(params![lang.code(), collection_id], |row| {
                Ok(Want {
                    id: row.get(0)?,
                    passcode: row.get(1)?,
                    name: row.get(2)?,
                    english_name: row.get(3)?,
                    frame: row.get(4)?,
                    set_code: row.get(5)?,
                    set_name: row.get(6)?,
                    expansion_name: None,
                    rarity: row.get(7)?,
                    quantity: row.get(8)?,
                    max_price_cents: row.get(9)?,
                    created_at: row.get(10)?,
                    updated_at: row.get(11)?,
                    owned: row.get(12)?,
                    price: None,
                    below: false,
                    newly_below: false,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let snapshots = latest_two_snapshots(conn)?;
        if let Some((latest, previous)) = snapshots {
            for want in &mut wants {
                price_want(conn, want, latest, previous)?;
            }
        }
        Ok(wants)
    })
}

/// Adds wants; a target already wanted is merged (see [`AddedWants::merged`]).
pub fn add(db: &Db, inputs: Vec<WantInput>) -> AppResult<AddedWants> {
    if inputs.is_empty() || inputs.len() > BATCH_MAX {
        return Err(validation(vec![
            FieldError::new("wants", "size").with_value(BATCH_MAX.to_string()),
        ]));
    }
    db.write(|tx| {
        let inputs = validated_all(tx, inputs)?;
        let now = now();
        let mut ids = Vec::with_capacity(inputs.len());
        let mut merged = 0;
        for input in inputs {
            if let Some((id, quantity)) = find_target(tx, &input)? {
                tx.execute(
                    "update wants set quantity = ?2, max_price_cents = coalesce(?3, max_price_cents),
                       updated_at = ?4 where id = ?1",
                    params![id, quantity.max(input.quantity), input.max_price_cents, now],
                )?;
                merged += 1;
                ids.push(id);
            } else {
                let id = uuid::Uuid::now_v7().to_string();
                tx.execute(
                    "insert into wants (id, passcode, set_code, rarity, quantity, max_price_cents,
                       created_at, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
                    params![
                        id,
                        input.passcode,
                        input.set_code,
                        input.rarity,
                        input.quantity,
                        input.max_price_cents,
                        now
                    ],
                )?;
                ids.push(id);
            }
        }
        Ok(AddedWants { ids, merged })
    })
}

/// Replaces a want's target, quantity and maximum. A target another want already has is refused
/// (`setCode` `taken`): the window offers to change that one instead.
pub fn update(db: &Db, id: &str, input: WantInput) -> AppResult<()> {
    db.write(|tx| {
        let input = validated(tx, input, "")?;
        if let Some((other, _)) = find_target(tx, &input)?
            && other != id
        {
            return Err(validation(vec![
                FieldError::new("setCode", "taken").with_value(other),
            ]));
        }
        let changed = tx.execute(
            "update wants set passcode = ?2, set_code = ?3, rarity = ?4, quantity = ?5,
               max_price_cents = ?6, updated_at = ?7 where id = ?1",
            params![
                id,
                input.passcode,
                input.set_code,
                input.rarity,
                input.quantity,
                input.max_price_cents,
                now()
            ],
        )?;
        if changed == 0 {
            return Err(missing(id));
        }
        Ok(())
    })
}

/// Deletes wants; returns what was deleted, in request order, for « Annuler » to add again. Ids
/// that name no want are skipped.
pub fn delete(db: &Db, ids: &[String]) -> AppResult<Vec<WantInput>> {
    if ids.is_empty() || ids.len() > BATCH_MAX {
        return Err(validation(vec![
            FieldError::new("ids", "size").with_value(BATCH_MAX.to_string()),
        ]));
    }
    db.write(|tx| {
        let mut removed = Vec::new();
        for id in ids {
            let want = tx
                .query_row(
                    "select passcode, set_code, rarity, quantity, max_price_cents from wants where id = ?1",
                    [id],
                    |row| {
                        Ok(WantInput {
                            passcode: row.get(0)?,
                            set_code: row.get(1)?,
                            rarity: row.get(2)?,
                            quantity: row.get(3)?,
                            max_price_cents: row.get(4)?,
                        })
                    },
                )
                .optional()?;
            if let Some(want) = want {
                tx.execute("delete from wants where id = ?1", [id])?;
                removed.push(want);
            }
        }
        Ok(removed)
    })
}

fn missing(id: &str) -> AppError {
    AppError::not_found(format!("No want has the id {id}"))
}

fn find_target(tx: &Transaction<'_>, input: &WantInput) -> AppResult<Option<(String, u32)>> {
    Ok(tx
        .prepare_cached(
            "select id, quantity from wants where passcode = ?1
               and coalesce(set_code, '') = coalesce(?2, '') and coalesce(rarity, '') = coalesce(?3, '')",
        )?
        .query_row(
            params![input.passcode, input.set_code, input.rarity],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?)
}

fn validated_all(conn: &Connection, inputs: Vec<WantInput>) -> AppResult<Vec<WantInput>> {
    let mut fields = Vec::new();
    let mut valid = Vec::with_capacity(inputs.len());
    for (i, input) in inputs.into_iter().enumerate() {
        match validated(conn, input, &format!("wants[{i}].")) {
            Ok(input) => valid.push(input),
            Err(error) => fields.extend(error.fields),
        }
    }
    if fields.is_empty() {
        Ok(valid)
    } else {
        Err(validation(fields))
    }
}

/// A card the Database knows, a set code of 1–8 characters (upper-cased), 1–99 copies, a maximum
/// within reason. `prefix` starts each field's path (`wants[2].`).
fn validated(conn: &Connection, mut input: WantInput, prefix: &str) -> AppResult<WantInput> {
    let mut fields = Vec::new();
    let known: bool = conn
        .prepare_cached("select exists (select 1 from cards where passcode = ?1)")?
        .query_row([input.passcode], |row| row.get(0))?;
    if !known {
        fields.push(
            FieldError::new(format!("{prefix}passcode"), "unknown_card")
                .with_value(input.passcode.to_string()),
        );
    }
    input.set_code = input
        .set_code
        .map(|s| s.trim().to_uppercase())
        .filter(|s| !s.is_empty());
    if let Some(code) = &input.set_code
        && code.chars().count() > SET_CODE_MAX
    {
        fields.push(
            FieldError::new(format!("{prefix}setCode"), "too_long")
                .with_value(SET_CODE_MAX.to_string()),
        );
    }
    if input.quantity < 1 {
        fields.push(FieldError::new(format!("{prefix}quantity"), "min").with_value("1"));
    } else if input.quantity > QUANTITY_MAX {
        fields.push(
            FieldError::new(format!("{prefix}quantity"), "max")
                .with_value(QUANTITY_MAX.to_string()),
        );
    }
    if input.max_price_cents.is_some_and(|p| p > PRICE_MAX_CENTS) {
        fields.push(
            FieldError::new(format!("{prefix}maxPriceCents"), "max")
                .with_value(PRICE_MAX_CENTS.to_string()),
        );
    }
    if fields.is_empty() {
        Ok(input)
    } else {
        Err(validation(fields))
    }
}

/// The latest snapshot and the one before it (if kept), by id.
fn latest_two_snapshots(conn: &Connection) -> AppResult<Option<(i64, Option<i64>)>> {
    let ids = conn
        .prepare_cached("select id from price_snapshots order by id desc limit 2")?
        .query_map([], |row| row.get::<_, i64>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(ids.first().map(|&latest| (latest, ids.get(1).copied())))
}

/// The cheapest trend among the products of `snapshot` that match the want's target: its set if it
/// names one, its rarity (the user's choice over the import's) if it names one. Products the user
/// removed from the prices do not count.
const CHEAPEST: &str = "select p.id_product, p.set_code, p.trend_cents, ce.name,
       coalesce(ps.export_created_at, ps.imported_at)
     from card_prices p
     join price_snapshots ps on ps.id = p.snapshot_id
     left join cardmarket_expansions ce on ce.id_expansion = p.id_expansion
     left join price_rarity_choices rc on rc.id_product = p.id_product
     where p.snapshot_id = ?1 and p.passcode = ?2 and p.trend_cents is not null
       and (?3 is null or p.set_code = ?3)
       and (?4 is null or coalesce(rc.rarity, p.rarity) = ?4)
       and NOT_REMOVED
     order by p.trend_cents, p.id_product limit 1";

fn price_want(
    conn: &Connection,
    want: &mut Want,
    latest: i64,
    previous: Option<i64>,
) -> AppResult<()> {
    let sql = CHEAPEST.replace("NOT_REMOVED", NOT_REMOVED);
    let mut statement = conn.prepare_cached(&sql)?;
    let target = params![latest, want.passcode, want.set_code, want.rarity];
    let current = statement
        .query_row(target, |row| {
            Ok((
                row.get::<_, u32>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, u32>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, String>(4)?,
            ))
        })
        .optional()?;
    let Some((id_product, set_code, trend, expansion, updated_at)) = current else {
        return Ok(());
    };
    let previous_trend = match previous {
        Some(snapshot) => statement
            .query_row(
                params![snapshot, want.passcode, want.set_code, want.rarity],
                |row| row.get::<_, u32>(2),
            )
            .optional()?,
        None => None,
    };
    if want.set_code.is_some() {
        want.expansion_name = expansion;
    }
    if let Some(max) = want.max_price_cents {
        want.below = trend <= max;
        want.newly_below = want.below && previous_trend.is_some_and(|p| p > max);
    }
    want.price = Some(WantPrice {
        id_product,
        set_code,
        trend_cents: trend,
        previous_trend_cents: previous_trend,
        updated_at,
    });
    Ok(())
}
