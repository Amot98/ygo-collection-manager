//! Adding, editing and removing rows. Every write is journalled in the same transaction.

use std::collections::HashMap;

use rusqlite::{Transaction, params};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::collection::model::{CollectionCard, TEXT_MAX, UpsertCard, blank_to_none};
use crate::collection::store;
use crate::error::{AppError, AppResult, ErrorCode, FieldError};
use crate::history::{self, Entry};
use crate::now;
use crate::storage::Db;
use crate::vocabulary::ChangeKind;

pub const BATCH_MAX: usize = 500;

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AddedCard {
    pub id: String,
    /// The printing was already owned: its quantity was increased instead of a row being added.
    pub merged: bool,
    /// The row's quantity after the add.
    pub quantity: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AddedCards {
    /// One id per requested card, in request order (a merged one is the existing row's).
    pub ids: Vec<String>,
    /// How many requested cards merged into a row that already existed.
    pub merged: u32,
}

/// Adds one card. A printing already owned is one row with a quantity, so adding it again adds to
/// that quantity and the rest of the request (price, comment…) is ignored — as the CSV
/// import do. Journalled as `ADD`.
pub fn add_card(db: &Db, card: UpsertCard) -> AppResult<AddedCard> {
    let card = card.validated("").map_err(validation)?;
    db.write(|tx| {
        let collection_id = store::collection_id(tx)?;
        let merged = merge(
            tx,
            &collection_id,
            vec![Incoming::new(card)],
            ChangeKind::ADD,
            None,
        )?;
        let outcome = merged.into_iter().next().expect("one card in, one out");
        Ok(AddedCard {
            id: outcome.card.id,
            merged: outcome.merged,
            quantity: outcome.card.quantity,
        })
    })
}

/// Adds several cards in order (1–500), merging like [`add_card`], also between themselves.
/// Journalled as one `BULK_ADD`.
pub fn add_cards(db: &Db, cards: Vec<UpsertCard>) -> AppResult<AddedCards> {
    check_batch("cards", cards.len())?;
    let mut valid = Vec::with_capacity(cards.len());
    let mut errors = Vec::new();
    for (index, card) in cards.into_iter().enumerate() {
        match card.validated(&format!("cards[{index}].")) {
            Ok(card) => valid.push(Incoming::new(card)),
            Err(e) => errors.extend(e),
        }
    }
    if !errors.is_empty() {
        return Err(validation(errors));
    }
    db.write(|tx| {
        let collection_id = store::collection_id(tx)?;
        let merged = merge(tx, &collection_id, valid, ChangeKind::BULK_ADD, None)?;
        Ok(AddedCards {
            merged: merged.iter().filter(|m| m.merged).count() as u32,
            ids: merged.into_iter().map(|m| m.card.id).collect(),
        })
    })
}

/// A validated card to merge, with the dates a CSV row may carry.
pub(crate) struct Incoming {
    pub card: UpsertCard,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
}

impl Incoming {
    pub fn new(card: UpsertCard) -> Self {
        Self {
            card,
            created_at: None,
            updated_at: None,
        }
    }
}

pub(crate) struct Merged {
    pub card: CollectionCard,
    pub merged: bool,
}

/// Inserts each printing the collection does not hold and adds the requested quantity to each
/// one it does, then journals it all as one change of `kind`.
pub(crate) fn merge(
    tx: &Transaction<'_>,
    collection_id: &str,
    incoming: Vec<Incoming>,
    kind: ChangeKind,
    source: Option<&str>,
) -> AppResult<Vec<Merged>> {
    let (results, entries) = merge_entries(tx, collection_id, incoming)?;
    store::touch(tx, collection_id, &now())?;
    history::record(tx, collection_id, kind, entries, source)?;
    Ok(results)
}

/// The merge itself, without journalling: matches on exactly the columns of
/// `uk_collection_cards_printing` (fewer would fuse rows the constraint keeps apart, more would
/// insert a duplicate it rejects), also between the incoming cards themselves. Returns one result
/// per incoming card and one journal entry per row touched.
pub(crate) fn merge_entries(
    tx: &Transaction<'_>,
    collection_id: &str,
    incoming: Vec<Incoming>,
) -> AppResult<(Vec<Merged>, Vec<Entry>)> {
    let now = now();
    let mut results = Vec::with_capacity(incoming.len());
    // Per row touched: its state before this change (None if created by it), in first-touch order.
    let mut before: Vec<(String, Option<CollectionCard>)> = Vec::new();
    let mut seen: HashMap<String, usize> = HashMap::new();

    for item in incoming {
        let printing = item.card.printing();
        let (card, merged, previous) = match store::find_by_printing(tx, collection_id, &printing)?
        {
            Some(existing) => {
                let updated = CollectionCard {
                    quantity: existing
                        .quantity
                        .checked_add(item.card.quantity)
                        .ok_or_else(|| {
                            AppError::validation(
                                "The quantity would exceed the largest supported value",
                            )
                        })?,
                    version: existing.version + 1,
                    updated_at: now.clone(),
                    ..existing.clone()
                };
                store::update_row(tx, &updated)?;
                (updated, true, Some(existing))
            }
            None => {
                let created = item.created_at.as_deref().unwrap_or(&now);
                let modified = item.updated_at.as_deref().unwrap_or(&now);
                (
                    store::insert(tx, collection_id, &item.card, created, modified)?,
                    false,
                    None,
                )
            }
        };
        if !seen.contains_key(&card.id) {
            seen.insert(card.id.clone(), before.len());
            before.push((card.id.clone(), previous));
        }
        results.push(Merged { card, merged });
    }

    let mut entries = Vec::with_capacity(before.len());
    for (id, previous) in before {
        let after = store::find(tx, collection_id, &id)?;
        entries.push(Entry {
            card_id: id,
            before: previous,
            after,
        });
    }
    Ok((results, entries))
}

/// Replaces a row's values. `expected_version` is the version the client last read: an older one
/// means someone else changed the row meanwhile (`STALE_VERSION`). New values describing a
/// printing another row already holds are refused (`CONFLICT_PRINTING`, with that row's id as
/// the error's `value`) rather than silently merged.
pub fn update_card(
    db: &Db,
    id: &str,
    expected_version: u32,
    card: UpsertCard,
) -> AppResult<CollectionCard> {
    let card = card.validated("").map_err(validation)?;
    db.write(|tx| {
        let collection_id = store::collection_id(tx)?;
        let current = store::find(tx, &collection_id, id)?
            .ok_or_else(|| AppError::not_found("This card is no longer in the collection"))?;
        if current.version != expected_version {
            return Err(AppError::new(
                ErrorCode::StaleVersion,
                "This card was changed in the meantime; reload it and try again",
            ));
        }
        if let Some(other) = store::find_by_printing(tx, &collection_id, &card.printing())?
            && other.id != current.id
        {
            return Err(AppError::new(
                ErrorCode::ConflictPrinting,
                "The collection already has a row for this printing (same set, rarity, language, condition and edition). Change its quantity instead.",
            )
            .with_fields(vec![FieldError::new("existingId", "conflict").with_value(other.id)]));
        }

        let candidate = CollectionCard {
            passcode: card.passcode,
            name: card.name,
            language: card.language,
            quantity: card.quantity,
            set: card.set,
            rarity: card.rarity,
            first_edition: card.first_edition,
            condition: card.condition,
            archetype: card.archetype,
            price_cents: card.price_cents,
            comment: card.comment,
            ..current.clone()
        };
        if candidate.same_content(&current) {
            return Ok(current);
        }
        let now = now();
        let updated = CollectionCard { version: current.version + 1, updated_at: now.clone(), ..candidate };
        store::update_row(tx, &updated)?;
        store::touch(tx, &collection_id, &now)?;
        history::record(
            tx,
            &collection_id,
            ChangeKind::UPDATE,
            vec![Entry { card_id: updated.id.clone(), before: Some(current), after: Some(updated.clone()) }],
            None,
        )?;
        Ok(updated)
    })
}

/// A bulk edit of one field: keep each row's value, replace it, or clear it.
#[derive(Debug, Clone, PartialEq, Deserialize, Type)]
#[serde(tag = "op", content = "value", rename_all = "lowercase")]
pub enum Patch<T> {
    Keep,
    Set(T),
    Clear,
}

#[derive(Debug, Clone, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BulkUpdate {
    pub ids: Vec<String>,
    pub comment: Patch<String>,
    pub archetype: Patch<String>,
    /// `Clear` is refused: every row has a price.
    pub price_cents: Patch<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BulkOutcome {
    /// Rows whose values actually changed (or were removed).
    pub affected: u32,
    /// Requested ids that are not (or no longer) in the collection.
    pub missing: Vec<String>,
}

/// Applies the same edits to many rows (1–500), journalled as one `BULK_UPDATE`.
pub fn bulk_update(db: &Db, update: BulkUpdate) -> AppResult<BulkOutcome> {
    check_batch("ids", update.ids.len())?;
    let text = |patch: Patch<String>, field: &str| -> AppResult<Patch<Option<String>>> {
        Ok(match patch {
            Patch::Keep => Patch::Keep,
            Patch::Clear => Patch::Set(None),
            Patch::Set(value) => match blank_to_none(Some(value)) {
                None => Patch::Set(None),
                Some(v) if v.chars().count() > TEXT_MAX => {
                    return Err(validation(vec![FieldError::new(field, "max_length")]));
                }
                Some(v) => Patch::Set(Some(v)),
            },
        })
    };
    let comment = text(update.comment, "comment")?;
    let archetype = text(update.archetype, "archetype")?;
    if update.price_cents == Patch::Clear {
        return Err(validation(vec![FieldError::new("priceCents", "required")]));
    }

    db.write(|tx| {
        let collection_id = store::collection_id(tx)?;
        let found = store::find_many(tx, &collection_id, &update.ids)?;
        let missing = missing_ids(&update.ids, &found);
        let now = now();
        let mut entries = Vec::new();
        for current in found {
            let mut next = current.clone();
            if let Patch::Set(value) = &comment {
                next.comment = value.clone();
            }
            if let Patch::Set(value) = &archetype {
                next.archetype = value.clone();
            }
            if let Patch::Set(value) = update.price_cents {
                next.price_cents = value;
            }
            if next.same_content(&current) {
                continue;
            }
            next.version += 1;
            next.updated_at = now.clone();
            store::update_row(tx, &next)?;
            entries.push(Entry {
                card_id: next.id.clone(),
                before: Some(current),
                after: Some(next),
            });
        }
        let affected = entries.len() as u32;
        if affected > 0 {
            store::touch(tx, &collection_id, &now)?;
            history::record(tx, &collection_id, ChangeKind::BULK_UPDATE, entries, None)?;
        }
        Ok(BulkOutcome { affected, missing })
    })
}

pub fn delete_card(db: &Db, id: &str) -> AppResult<()> {
    db.write(|tx| {
        let collection_id = store::collection_id(tx)?;
        let current = store::find(tx, &collection_id, id)?
            .ok_or_else(|| AppError::not_found("This card is no longer in the collection"))?;
        store::delete(tx, &collection_id, id)?;
        let now = now();
        store::touch(tx, &collection_id, &now)?;
        history::record(
            tx,
            &collection_id,
            ChangeKind::DELETE,
            vec![Entry {
                card_id: id.to_owned(),
                before: Some(current),
                after: None,
            }],
            None,
        )?;
        Ok(())
    })
}

pub fn delete_cards(db: &Db, ids: Vec<String>) -> AppResult<BulkOutcome> {
    check_batch("ids", ids.len())?;
    db.write(|tx| {
        let collection_id = store::collection_id(tx)?;
        let found = store::find_many(tx, &collection_id, &ids)?;
        let missing = missing_ids(&ids, &found);
        let mut entries = Vec::with_capacity(found.len());
        for card in found {
            store::delete(tx, &collection_id, &card.id)?;
            entries.push(Entry {
                card_id: card.id.clone(),
                before: Some(card),
                after: None,
            });
        }
        let affected = entries.len() as u32;
        if affected > 0 {
            store::touch(tx, &collection_id, &now())?;
            history::record(tx, &collection_id, ChangeKind::BULK_DELETE, entries, None)?;
        }
        Ok(BulkOutcome { affected, missing })
    })
}

fn missing_ids(requested: &[String], found: &[CollectionCard]) -> Vec<String> {
    let mut missing: Vec<String> = requested
        .iter()
        .filter(|id| !found.iter().any(|c| &c.id == *id))
        .cloned()
        .collect();
    missing.dedup();
    missing
}

fn check_batch(field: &str, len: usize) -> AppResult<()> {
    if len == 0 || len > BATCH_MAX {
        return Err(validation(vec![
            FieldError::new(field, "size").with_value(format!("1-{BATCH_MAX}")),
        ]));
    }
    Ok(())
}

pub(crate) fn validation(fields: Vec<FieldError>) -> AppError {
    let summary = fields
        .iter()
        .map(|f| format!("{}: {}", f.path, f.code))
        .collect::<Vec<_>>()
        .join("; ");
    AppError::validation(summary).with_fields(fields)
}

/// Every copy the collection holds of each passcode, in request order (1–500 passcodes).
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardOwnership {
    pub passcode: u32,
    pub total_quantity: u32,
    /// Sorted by set, then rarity.
    pub copies: Vec<CollectionCard>,
}

pub fn ownership(db: &Db, passcodes: Vec<u32>) -> AppResult<Vec<CardOwnership>> {
    check_batch("passcodes", passcodes.len())?;
    db.read(|conn| {
        let collection_id = store::collection_id(conn)?;
        let mut distinct = passcodes;
        let mut seen = std::collections::HashSet::new();
        distinct.retain(|p| seen.insert(*p));
        distinct
            .into_iter()
            .map(|passcode| {
                let copies = store::by_passcode(conn, &collection_id, passcode)?;
                Ok(CardOwnership {
                    passcode,
                    total_quantity: copies.iter().map(|c| c.quantity).sum(),
                    copies,
                })
            })
            .collect()
    })
}

/// Distinct archetypes present in the collection (filter options).
pub fn archetypes(db: &Db) -> AppResult<Vec<String>> {
    db.read(|conn| {
        let collection_id = store::collection_id(conn)?;
        let mut statement = conn.prepare_cached(
            "select distinct archetype from collection_cards
             where collection_id = ?1 and archetype is not null order by archetype",
        )?;
        Ok(statement
            .query_map([&collection_id], |row| row.get(0))?
            .collect::<Result<_, _>>()?)
    })
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SetOption {
    pub code: String,
    /// From the Database, when it knows the set.
    pub name: Option<String>,
}

/// Distinct set codes present in the collection (filter options), with the Database's name.
pub fn sets(db: &Db) -> AppResult<Vec<SetOption>> {
    db.read(|conn| {
        let collection_id = store::collection_id(conn)?;
        let mut statement = conn.prepare_cached(
            "select distinct c.set_code, s.name from collection_cards c
             left join sets s on s.code = c.set_code
             where c.collection_id = ?1 order by c.set_code",
        )?;
        Ok(statement
            .query_map([&collection_id], |row| {
                Ok(SetOption {
                    code: row.get(0)?,
                    name: row.get(1)?,
                })
            })?
            .collect::<Result<_, _>>()?)
    })
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CollectionSummary {
    pub created_at: String,
    pub updated_at: String,
    /// Copies: Σ quantity.
    pub total_cards: u32,
    pub rows: u32,
    /// Σ quantity × the user's own price.
    #[specta(type = u32)] // exported as a plain number; sums of cents stay far below 2^53
    pub declared_value_cents: i64,
    /// Σ quantity × market trend of the row's printing when priced, the user's price otherwise
    /// (D10).
    #[specta(type = u32)] // exported as a plain number; sums of cents stay far below 2^53
    pub estimated_value_cents: i64,
    /// Rows the latest price import could price.
    pub priced_rows: u32,
    /// When the export behind the current prices was produced.
    pub prices_updated_at: Option<String>,
}

pub fn summary(db: &Db) -> AppResult<CollectionSummary> {
    use crate::prices::query::{LATEST_SNAPSHOT, latest_snapshot, row_trend};
    let trend = row_trend(LATEST_SNAPSHOT);
    db.read(|conn| {
        let collection_id = store::collection_id(conn)?;
        let prices_updated_at = latest_snapshot(conn)?.map(|(_, at)| at);
        Ok(conn.query_row(
            &format!(
                "select c0.created_at, c0.updated_at,
                        coalesce(sum(c.quantity), 0), count(c.id),
                        coalesce(sum(c.quantity * c.price_cents), 0),
                        coalesce(sum(c.quantity * coalesce({trend}, c.price_cents)), 0),
                        count({trend})
                 from collections c0 left join collection_cards c on c.collection_id = c0.id
                 where c0.id = ?1 group by c0.id"
            ),
            params![collection_id],
            |row| {
                Ok(CollectionSummary {
                    created_at: row.get(0)?,
                    updated_at: row.get(1)?,
                    total_cards: row.get(2)?,
                    rows: row.get(3)?,
                    declared_value_cents: row.get(4)?,
                    estimated_value_cents: row.get(5)?,
                    priced_rows: row.get(6)?,
                    prices_updated_at: prices_updated_at.clone(),
                })
            },
        )?)
    })
}
