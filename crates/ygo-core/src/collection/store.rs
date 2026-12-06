//! Row-level reads and writes on `collection_cards`, shared by the card services and the journal.
//! Every function takes the connection or transaction it runs in: none opens its own.

use rusqlite::{Connection, OptionalExtension, params};

use crate::collection::model::{CARD_COLUMNS, CollectionCard, Printing, UpsertCard};
use crate::error::{AppError, AppResult};
use crate::text::fold;

/// The one collection (the oldest, should an install ever hold more).
pub fn collection_id(conn: &Connection) -> AppResult<String> {
    conn.query_row(
        "select id from collections order by created_at, id limit 1",
        [],
        |row| row.get(0),
    )
    .optional()?
    .ok_or_else(|| AppError::not_found("The collection does not exist"))
}

/// Records that the collection changed (undo and redo do not count).
pub fn touch(conn: &Connection, collection_id: &str, now: &str) -> AppResult<()> {
    conn.execute(
        "update collections set updated_at = ?2 where id = ?1",
        params![collection_id, now],
    )?;
    Ok(())
}

pub fn find(conn: &Connection, collection_id: &str, id: &str) -> AppResult<Option<CollectionCard>> {
    Ok(conn
        .query_row(
            &format!(
                "select {CARD_COLUMNS} from collection_cards where collection_id = ?1 and id = ?2"
            ),
            params![collection_id, id],
            CollectionCard::from_row,
        )
        .optional()?)
}

pub fn find_by_printing(
    conn: &Connection,
    collection_id: &str,
    printing: &Printing,
) -> AppResult<Option<CollectionCard>> {
    Ok(conn
        .query_row(
            &format!(
                "select {CARD_COLUMNS} from collection_cards
                 where collection_id = ?1 and passcode = ?2 and language = ?3 and set_code = ?4
                   and rarity = ?5 and first_edition = ?6 and condition = ?7"
            ),
            params![
                collection_id,
                printing.passcode,
                printing.language,
                printing.set,
                printing.rarity,
                printing.first_edition,
                printing.condition
            ],
            CollectionCard::from_row,
        )
        .optional()?)
}

/// Every row whose id is in `ids`, in the collection (foreign or unknown ids are simply absent).
pub fn find_many(
    conn: &Connection,
    collection_id: &str,
    ids: &[String],
) -> AppResult<Vec<CollectionCard>> {
    let mut found = Vec::with_capacity(ids.len());
    let mut statement = conn.prepare_cached(&format!(
        "select {CARD_COLUMNS} from collection_cards where collection_id = ?1 and id = ?2"
    ))?;
    for id in ids {
        if let Some(card) = statement
            .query_row(params![collection_id, id], CollectionCard::from_row)
            .optional()?
        {
            found.push(card);
        }
    }
    Ok(found)
}

pub fn by_passcode(
    conn: &Connection,
    collection_id: &str,
    passcode: u32,
) -> AppResult<Vec<CollectionCard>> {
    let mut statement = conn.prepare_cached(&format!(
        "select {CARD_COLUMNS} from collection_cards where collection_id = ?1 and passcode = ?2
         order by set_code, rarity, id"
    ))?;
    let rows = statement.query_map(params![collection_id, passcode], CollectionCard::from_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn all(conn: &Connection, collection_id: &str) -> AppResult<Vec<CollectionCard>> {
    let mut statement = conn.prepare(&format!(
        "select {CARD_COLUMNS} from collection_cards where collection_id = ?1 order by created_at, id"
    ))?;
    let rows = statement.query_map([collection_id], CollectionCard::from_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Inserts a new row and returns it as stored.
pub fn insert(
    conn: &Connection,
    collection_id: &str,
    card: &UpsertCard,
    created_at: &str,
    updated_at: &str,
) -> AppResult<CollectionCard> {
    let stored = CollectionCard {
        id: uuid::Uuid::now_v7().to_string(),
        passcode: card.passcode,
        name: card.name.clone(),
        language: card.language,
        quantity: card.quantity,
        set: card.set.clone(),
        rarity: card.rarity,
        first_edition: card.first_edition,
        condition: card.condition,
        archetype: card.archetype.clone(),
        price_cents: card.price_cents,
        comment: card.comment.clone(),
        version: 1,
        created_at: created_at.to_owned(),
        updated_at: updated_at.to_owned(),
    };
    insert_row(conn, collection_id, &stored)?;
    Ok(stored)
}

/// Inserts `card` exactly as given, id and creation date included: what a restore needs, so a
/// card that comes back is the same row it was.
pub fn insert_row(conn: &Connection, collection_id: &str, card: &CollectionCard) -> AppResult<()> {
    conn.prepare_cached(
        "insert into collection_cards
           (id, collection_id, passcode, name, name_sort, language, quantity, set_code, rarity,
            first_edition, condition, archetype, price_cents, comment, version, created_at, updated_at)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
    )?
    .execute(params![
        card.id,
        collection_id,
        card.passcode,
        card.name,
        fold(&card.name),
        card.language,
        card.quantity,
        card.set,
        card.rarity,
        card.first_edition,
        card.condition,
        card.archetype,
        card.price_cents,
        card.comment,
        card.version,
        card.created_at,
        card.updated_at
    ])?;
    Ok(())
}

/// Overwrites a row's content, version and modification date with `card`'s (id, collection and
/// creation date are never rewritten).
pub fn update_row(conn: &Connection, card: &CollectionCard) -> AppResult<()> {
    conn.prepare_cached(
        "update collection_cards set
           passcode = ?2, name = ?3, name_sort = ?4, language = ?5, quantity = ?6, set_code = ?7,
           rarity = ?8, first_edition = ?9, condition = ?10, archetype = ?11, price_cents = ?12,
           comment = ?13, version = ?14, updated_at = ?15
         where id = ?1",
    )?
    .execute(params![
        card.id,
        card.passcode,
        card.name,
        fold(&card.name),
        card.language,
        card.quantity,
        card.set,
        card.rarity,
        card.first_edition,
        card.condition,
        card.archetype,
        card.price_cents,
        card.comment,
        card.version,
        card.updated_at
    ])?;
    Ok(())
}

pub fn delete(conn: &Connection, collection_id: &str, id: &str) -> AppResult<()> {
    conn.prepare_cached("delete from collection_cards where collection_id = ?1 and id = ?2")?
        .execute(params![collection_id, id])?;
    Ok(())
}

/// Puts a row back in the state `snapshot` describes: updated in place if it still exists,
/// re-inserted under its own id otherwise.
pub fn restore(
    conn: &Connection,
    collection_id: &str,
    snapshot: &CollectionCard,
    now: &str,
) -> AppResult<CollectionCard> {
    match find(conn, collection_id, &snapshot.id)? {
        Some(current) => {
            let restored = CollectionCard {
                version: current.version + 1,
                created_at: current.created_at,
                updated_at: now.to_owned(),
                ..snapshot.clone()
            };
            update_row(conn, &restored)?;
            Ok(restored)
        }
        None => {
            let restored = CollectionCard {
                version: snapshot.version + 1,
                updated_at: now.to_owned(),
                ..snapshot.clone()
            };
            insert_row(conn, collection_id, &restored)?;
            Ok(restored)
        }
    }
}
