//! The collection's undo journal.
//!
//! It stores **state, not commands**: every change keeps, per row it touched, the whole row
//! before and after. Undo writes the before side back, redo the after side; a missing side means
//! the row did not exist then, so creation, edit and deletion are one routine, and a CSV import
//! that merged into rows that may or may not have existed is undoable as a whole.
//!
//! Rules:
//! * a restored row keeps its id and creation date, so everything naming it stays valid;
//! * recording happens inside the caller's transaction — a journal entry never outlives a rolled
//!   back change;
//! * a new change discards the redo branch; at most [`MAX_CHANGES`] are kept;
//! * removals of a change are applied before its restores, so a change that swapped one printing
//!   for another reverses cleanly against the unique printing constraint.

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::Serialize;
use specta::Type;

use crate::collection::model::CollectionCard;
use crate::collection::store;
use crate::error::{AppError, AppResult, ErrorCode, FieldError};
use crate::now;
use crate::storage::Db;
use crate::vocabulary::ChangeKind;

pub const MAX_CHANGES: i64 = 100;
/// How many card names a [`Change`] carries; the rest are only counted.
pub const NAMES_SHOWN: u32 = 3;

/// One row's state before and after a change; `None` means the row did not exist.
#[derive(Debug, Clone)]
pub struct Entry {
    pub card_id: String,
    pub before: Option<CollectionCard>,
    pub after: Option<CollectionCard>,
}

impl Entry {
    fn is_effective(&self) -> bool {
        match (&self.before, &self.after) {
            (None, None) => false,
            (Some(before), Some(after)) => !before.same_content(after),
            _ => true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub id: String,
    pub kind: ChangeKind,
    pub card_count: u32,
    /// The names of the cards the change touched, distinct, in the order they were journalled,
    /// at most [`NAMES_SHOWN`] of them.
    pub names: Vec<String>,
    /// How many distinct names the change touched, `names` included.
    pub name_count: u32,
    /// The imported file's name, for an `IMPORT`.
    pub source: Option<String>,
    /// The fields an `UPDATE` / `BULK_UPDATE` changed (`price`, `comment`…).
    pub fields: Vec<String>,
    pub undone: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct History {
    /// Newest first.
    pub changes: Vec<Change>,
    pub can_undo: bool,
    pub can_redo: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HistoryOutcome {
    /// Rows written or removed.
    pub affected: u32,
    pub history: History,
}

/// Journals a change inside the caller's transaction. Entries that changed nothing are dropped;
/// a change with nothing left is not recorded. Returns the change id, if one was recorded.
pub fn record(
    tx: &Transaction<'_>,
    collection_id: &str,
    kind: ChangeKind,
    entries: Vec<Entry>,
    source: Option<&str>,
) -> AppResult<Option<String>> {
    let effective: Vec<Entry> = entries.into_iter().filter(Entry::is_effective).collect();
    if effective.is_empty() {
        return Ok(None);
    }

    // A new change discards whatever was undone: history is linear.
    tx.execute(
        "delete from collection_changes where collection_id = ?1 and undone = 1",
        [collection_id],
    )?;

    let sequence: i64 = tx.query_row(
        "select coalesce(max(sequence), 0) + 1 from collection_changes where collection_id = ?1",
        [collection_id],
        |row| row.get(0),
    )?;
    let id = uuid::Uuid::now_v7().to_string();
    let fields = matches!(kind, ChangeKind::UPDATE | ChangeKind::BULK_UPDATE)
        .then(|| changed_fields(&effective).join(","));

    tx.execute(
        "insert into collection_changes
           (id, collection_id, sequence, kind, card_count, source, fields, undone, created_at)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8)",
        params![
            id,
            collection_id,
            sequence,
            kind,
            effective.len() as i64,
            source,
            fields,
            now()
        ],
    )?;
    let mut insert = tx.prepare_cached(
        "insert into collection_change_entries (change_id, card_id, before_json, after_json)
         values (?1, ?2, ?3, ?4)",
    )?;
    for entry in &effective {
        insert.execute(params![
            id,
            entry.card_id,
            entry
                .before
                .as_ref()
                .map(serde_json::to_string)
                .transpose()?,
            entry
                .after
                .as_ref()
                .map(serde_json::to_string)
                .transpose()?
        ])?;
    }

    tx.execute(
        "delete from collection_changes where collection_id = ?1 and sequence <= ?2",
        params![collection_id, sequence - MAX_CHANGES],
    )?;
    Ok(Some(id))
}

/// The field names that differ between before and after, across all entries, in a stable order.
fn changed_fields(entries: &[Entry]) -> Vec<String> {
    const FIELDS: [&str; 11] = [
        "passcode",
        "name",
        "language",
        "quantity",
        "set",
        "rarity",
        "firstEdition",
        "condition",
        "archetype",
        "price",
        "comment",
    ];
    let mut changed = [false; FIELDS.len()];
    for entry in entries {
        if let (Some(b), Some(a)) = (&entry.before, &entry.after) {
            let differs = [
                b.passcode != a.passcode,
                b.name != a.name,
                b.language != a.language,
                b.quantity != a.quantity,
                b.set != a.set,
                b.rarity != a.rarity,
                b.first_edition != a.first_edition,
                b.condition != a.condition,
                b.archetype != a.archetype,
                b.price_cents != a.price_cents,
                b.comment != a.comment,
            ];
            for (flag, diff) in changed.iter_mut().zip(differs) {
                *flag |= diff;
            }
        }
    }
    FIELDS
        .iter()
        .zip(changed)
        .filter(|(_, c)| *c)
        .map(|(f, _)| (*f).to_owned())
        .collect()
}

pub fn history(db: &Db, limit: u32) -> AppResult<History> {
    if !(1..=MAX_CHANGES as u32).contains(&limit) {
        return Err(AppError::validation(format!(
            "limit must be between 1 and {MAX_CHANGES}"
        )));
    }
    db.read(|conn| read_history(conn, &store::collection_id(conn)?, limit))
}

fn read_history(conn: &Connection, collection_id: &str, limit: u32) -> AppResult<History> {
    let mut statement = conn.prepare_cached(
        "select id, kind, card_count, source, fields, undone, created_at
         from collection_changes where collection_id = ?1 order by sequence desc limit ?2",
    )?;
    let mut changes = statement
        .query_map(params![collection_id, limit], |row| {
            let fields: Option<String> = row.get(4)?;
            Ok(Change {
                id: row.get(0)?,
                kind: row.get(1)?,
                card_count: row.get(2)?,
                names: Vec::new(),
                name_count: 0,
                source: row.get(3)?,
                fields: fields
                    .filter(|f| !f.is_empty())
                    .map(|f| f.split(',').map(str::to_owned).collect())
                    .unwrap_or_default(),
                undone: row.get(5)?,
                created_at: row.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    for change in &mut changes {
        (change.names, change.name_count) = card_names(conn, &change.id)?;
    }
    Ok(History {
        changes,
        can_undo: next(conn, collection_id, false)?.is_some(),
        can_redo: next(conn, collection_id, true)?.is_some(),
    })
}

/// The first [`NAMES_SHOWN`] distinct card names of a change, in journal order, and how many
/// distinct names it has. Read from the entries, so changes journalled before names were shown
/// have them too.
fn card_names(conn: &Connection, change_id: &str) -> AppResult<(Vec<String>, u32)> {
    let mut statement = conn.prepare_cached(
        "select name, count(*) over () from (
           select json_extract(coalesce(after_json, before_json), '$.name') as name, min(id) as first
           from collection_change_entries where change_id = ?1
           group by name having name is not null
         ) order by first limit ?2",
    )?;
    let mut count = 0;
    let names = statement
        .query_map(params![change_id, NAMES_SHOWN], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, u32>(1)?))
        })?
        .map(|row| {
            row.map(|(name, total)| {
                count = total;
                name
            })
        })
        .collect::<Result<Vec<_>, _>>()?;
    Ok((names, count))
}

/// The change undo would revert (`undone = false`, newest) or redo would replay (`undone =
/// true`, oldest).
fn next(conn: &Connection, collection_id: &str, undone: bool) -> AppResult<Option<String>> {
    let order = if undone { "asc" } else { "desc" };
    Ok(conn
        .query_row(
            &format!(
                "select id from collection_changes where collection_id = ?1 and undone = ?2
                 order by sequence {order} limit 1"
            ),
            params![collection_id, undone],
            |row| row.get(0),
        )
        .optional()?)
}

pub fn undo(db: &Db) -> AppResult<HistoryOutcome> {
    db.write(|tx| {
        let collection_id = store::collection_id(tx)?;
        let change = next(tx, &collection_id, false)?
            .ok_or_else(|| AppError::new(ErrorCode::NothingToUndo, "Nothing to undo"))?;
        let affected = apply(tx, &collection_id, &change, true)?;
        outcome(tx, &collection_id, affected)
    })
}

pub fn redo(db: &Db) -> AppResult<HistoryOutcome> {
    db.write(|tx| {
        let collection_id = store::collection_id(tx)?;
        let change = next(tx, &collection_id, true)?
            .ok_or_else(|| AppError::new(ErrorCode::NothingToRedo, "Nothing to redo"))?;
        let affected = apply(tx, &collection_id, &change, false)?;
        outcome(tx, &collection_id, affected)
    })
}

/// « Revenir ici » : undoes `change_id` and every change after it. Already undone → nothing.
pub fn rewind_to(db: &Db, change_id: &str) -> AppResult<HistoryOutcome> {
    db.write(|tx| {
        let collection_id = store::collection_id(tx)?;
        let (sequence, undone) = target(tx, &collection_id, change_id)?;
        let mut affected = 0;
        if !undone {
            let ids: Vec<String> = tx
                .prepare(
                    "select id from collection_changes
                     where collection_id = ?1 and undone = 0 and sequence >= ?2 order by sequence desc",
                )?
                .query_map(params![collection_id, sequence], |row| row.get(0))?
                .collect::<Result<_, _>>()?;
            for id in ids {
                affected += apply(tx, &collection_id, &id, true)?;
            }
        }
        outcome(tx, &collection_id, affected)
    })
}

/// « Annuler ce changement » : puts back what `change_id` replaced, leaving later changes alone,
/// and journals that as a new `REVERT` change (itself undoable).
pub fn revert(db: &Db, change_id: &str) -> AppResult<HistoryOutcome> {
    db.write(|tx| {
        let collection_id = store::collection_id(tx)?;
        let (_, undone) = target(tx, &collection_id, change_id)?;
        if undone {
            return outcome(tx, &collection_id, 0);
        }
        let now = now();
        let mut entries = Vec::new();
        let mut restores = Vec::new();
        for (card_id, before, _) in entries_of(tx, change_id)? {
            let current = store::find(tx, &collection_id, &card_id)?;
            let unchanged = match (&current, &before) {
                (None, None) => true,
                (Some(c), Some(b)) => c.same_content(b),
                _ => false,
            };
            if unchanged {
                continue;
            }
            if before.is_none() {
                store::delete(tx, &collection_id, &card_id)?;
                entries.push(Entry {
                    card_id,
                    before: current,
                    after: None,
                });
            } else {
                restores.push((card_id, current, before));
            }
        }
        for (card_id, current, before) in restores {
            let before = before.as_ref().expect("restore");
            // A later change may have given another row the printing this one had: refuse, as
            // an edit onto that printing is, rather than fail on the unique constraint.
            if let Some(other) = store::find_by_printing(tx, &collection_id, &before.printing())?
                && other.id != card_id
            {
                return Err(AppError::new(
                    ErrorCode::ConflictPrinting,
                    "Another row now holds the printing this change would put back; change its quantity instead.",
                )
                .with_fields(vec![
                    FieldError::new("existingId", "conflict").with_value(other.id),
                ]));
            }
            let restored = store::restore(tx, &collection_id, before, &now)?;
            entries.push(Entry {
                card_id,
                before: current,
                after: Some(restored),
            });
        }
        let affected = entries.len() as u32;
        record(tx, &collection_id, ChangeKind::REVERT, entries, None)?;
        outcome(tx, &collection_id, affected)
    })
}

fn target(conn: &Connection, collection_id: &str, change_id: &str) -> AppResult<(i64, bool)> {
    conn.query_row(
        "select sequence, undone from collection_changes where collection_id = ?1 and id = ?2",
        params![collection_id, change_id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )
    .optional()?
    .ok_or_else(|| AppError::not_found("This change is no longer in the history"))
}

type Snapshot = Option<CollectionCard>;

fn entries_of(conn: &Connection, change_id: &str) -> AppResult<Vec<(String, Snapshot, Snapshot)>> {
    let decode = |json: Option<String>| -> AppResult<Snapshot> {
        json.map(|j| serde_json::from_str(&j))
            .transpose()
            .map_err(AppError::from)
    };
    let raw: Vec<(String, Option<String>, Option<String>)> = conn
        .prepare_cached(
            "select card_id, before_json, after_json from collection_change_entries
             where change_id = ?1 order by id",
        )?
        .query_map([change_id], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })?
        .collect::<Result<_, _>>()?;
    raw.into_iter()
        .map(|(id, before, after)| Ok((id, decode(before)?, decode(after)?)))
        .collect()
}

/// Writes one side of a change back and flips its `undone` flag. Removals first, then restores.
fn apply(
    tx: &Transaction<'_>,
    collection_id: &str,
    change_id: &str,
    undoing: bool,
) -> AppResult<u32> {
    let now = now();
    let entries = entries_of(tx, change_id)?;
    let mut affected = 0;
    for (card_id, before, after) in &entries {
        if (if undoing { before } else { after }).is_none() {
            store::delete(tx, collection_id, card_id)?;
            affected += 1;
        }
    }
    for (_, before, after) in &entries {
        if let Some(state) = if undoing { before } else { after } {
            store::restore(tx, collection_id, state, &now)?;
            affected += 1;
        }
    }
    tx.execute(
        "update collection_changes set undone = ?2 where id = ?1",
        params![change_id, undoing],
    )?;
    Ok(affected)
}

fn outcome(conn: &Connection, collection_id: &str, affected: u32) -> AppResult<HistoryOutcome> {
    Ok(HistoryOutcome {
        affected,
        history: read_history(conn, collection_id, MAX_CHANGES as u32)?,
    })
}
