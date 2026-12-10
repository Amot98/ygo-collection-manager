//! Writes of the Database import. Each function runs in the transaction it is given; the import
//! decides the unit of work (one set, one batch of cards), so one bad row never rolls back
//! minutes of work.

use std::collections::BTreeMap;

use rusqlite::{Connection, OptionalExtension, Transaction, params};

use crate::database::model::{CardRow, PrintingKey, Translation, UNLIMITED};
use crate::error::AppResult;
use crate::now;
use crate::text::fold;
use crate::vocabulary::DatabaseRarity;

pub const SET_CODE_MAX: usize = 8;

/// Creates or updates a set. `true` when something was written.
pub fn upsert_set(
    tx: &Transaction<'_>,
    code: &str,
    name: &str,
    total_cards: u32,
    release_date: Option<&str>,
) -> AppResult<bool> {
    let existing: Option<(String, u32, Option<String>)> = tx
        .query_row(
            "select name, total_cards, release_date from sets where code = ?1",
            [code],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?;
    match existing {
        Some((n, t, r)) if n == name && t == total_cards && r.as_deref() == release_date => {
            Ok(false)
        }
        Some(_) => {
            tx.execute(
                "update sets set name = ?2, total_cards = ?3, release_date = ?4 where code = ?1",
                params![code, name, total_cards, release_date],
            )?;
            Ok(true)
        }
        None => {
            tx.execute(
                "insert into sets (code, name, total_cards, release_date) values (?1, ?2, ?3, ?4)",
                params![code, name, total_cards, release_date],
            )?;
            Ok(true)
        }
    }
}

/// Writes cards' own (English) data. Translations already stored are kept: a card rewritten by a
/// later import must not lose them.
pub fn upsert_cards(tx: &Transaction<'_>, cards: &[CardRow]) -> AppResult<()> {
    let now = now();
    let mut upsert = tx.prepare_cached(
        "insert into cards (passcode, name, name_sort, description, pendulum_text, frame, attribute, type,
                            level, atk, def, ban_tcg, extra, archetype, updated_at, pendulum)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
         on conflict (passcode) do update set
           name = excluded.name, name_sort = excluded.name_sort, description = excluded.description,
           pendulum_text = excluded.pendulum_text, frame = excluded.frame, attribute = excluded.attribute,
           type = excluded.type, level = excluded.level, atk = excluded.atk, def = excluded.def,
           ban_tcg = excluded.ban_tcg, extra = excluded.extra, archetype = excluded.archetype,
           updated_at = excluded.updated_at, pendulum = excluded.pendulum",
    )?;
    let mut clear_subtypes = tx.prepare_cached("delete from card_subtypes where passcode = ?1")?;
    let mut add_subtype =
        tx.prepare_cached("insert into card_subtypes (passcode, subtype) values (?1, ?2)")?;
    for card in cards {
        upsert.execute(params![
            card.passcode,
            card.name,
            fold(&card.name),
            card.description,
            card.pendulum_text,
            card.frame,
            card.attribute,
            card.card_type,
            card.level,
            card.atk,
            card.def,
            card.ban_tcg,
            card.extra,
            card.archetype,
            now,
            card.pendulum
        ])?;
        clear_subtypes.execute([card.passcode])?;
        for subtype in &card.subtypes {
            add_subtype.execute(params![card.passcode, subtype])?;
        }
        index_name(tx, card.passcode, "en", Some(&card.name))?;
    }
    Ok(())
}

/// Keeps `cards_fts` holding exactly one row per (card, language) that has a name.
///
/// The row's id is derived from the card and the language, so it is found again by id: FTS5
/// cannot index its `passcode` and `lang` columns, and deleting by them scans the whole table
/// for every card (the first real import spent nine minutes doing that).
fn index_name(conn: &Connection, passcode: u32, lang: &str, name: Option<&str>) -> AppResult<()> {
    let rowid = fts_rowid(passcode, lang);
    conn.prepare_cached("delete from cards_fts where rowid = ?1")?
        .execute([rowid])?;
    if let Some(name) = name {
        conn.prepare_cached(
            "insert into cards_fts (rowid, name, passcode, lang) values (?1, ?2, ?3, ?4)",
        )?
        .execute(params![rowid, name, passcode, lang])?;
    }
    Ok(())
}

fn fts_rowid(passcode: u32, lang: &str) -> i64 {
    let slot = ["en", "fr", "de", "it", "es", "pt"]
        .iter()
        .position(|l| *l == lang)
        .unwrap_or(7);
    i64::from(passcode) * 8 + slot as i64
}

pub fn card_exists(conn: &Connection, passcode: u32) -> AppResult<bool> {
    Ok(conn
        .prepare_cached("select 1 from cards where passcode = ?1")?
        .exists([passcode])?)
}

/// Lays `translations` over the card's existing ones, language by language (an ordinary run never
/// removes a language). `false` when the Database does not hold the card.
pub fn merge_translations(
    tx: &Transaction<'_>,
    passcode: u32,
    translations: &BTreeMap<String, Translation>,
) -> AppResult<bool> {
    if !card_exists(tx, passcode)? {
        return Ok(false);
    }
    for (lang, translation) in translations {
        write_translation(tx, passcode, lang, translation)?;
    }
    Ok(true)
}

/// Replaces every translation of the card with `translations` — possibly none: the one way to
/// drop a translation upstream has withdrawn (forced runs only).
pub fn replace_translations(
    tx: &Transaction<'_>,
    passcode: u32,
    translations: &BTreeMap<String, Translation>,
) -> AppResult<bool> {
    if !card_exists(tx, passcode)? {
        return Ok(false);
    }
    let langs: Vec<String> = tx
        .prepare_cached("select lang from card_translations where passcode = ?1")?
        .query_map([passcode], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    for lang in langs {
        tx.execute(
            "delete from card_translations where passcode = ?1 and lang = ?2",
            params![passcode, lang],
        )?;
        index_name(tx, passcode, &lang, None)?;
    }
    for (lang, translation) in translations {
        write_translation(tx, passcode, lang, translation)?;
    }
    Ok(true)
}

fn write_translation(
    tx: &Transaction<'_>,
    passcode: u32,
    lang: &str,
    translation: &Translation,
) -> AppResult<()> {
    // A translation without a name falls back to the English name in display; it is stored with
    // that name so the row stays valid, and indexed only if it has its own.
    let english: String = tx.query_row(
        "select name from cards where passcode = ?1",
        [passcode],
        |row| row.get(0),
    )?;
    let name = translation.name.clone().unwrap_or(english);
    tx.prepare_cached(
        "insert into card_translations (passcode, lang, name, name_sort, description, pendulum_text)
         values (?1, ?2, ?3, ?4, ?5, ?6)
         on conflict (passcode, lang) do update set
           name = excluded.name, name_sort = excluded.name_sort, description = excluded.description,
           pendulum_text = excluded.pendulum_text",
    )?
    .execute(params![passcode, lang, name, fold(&name), translation.description, translation.pendulum_text])?;
    index_name(tx, passcode, lang, translation.name.as_deref())
}

/// Inserts the printings the set does not have yet; returns how many were new. A printing is
/// `(set, passcode, number, rarity)`; its columns are never updated, only added (idempotent runs).
/// The user's corrections win (`database/corrections.rs`): a printing they removed is skipped, and
/// the ones they added to the set are put back if missing (not counted). A known rarity replaces
/// an `UNKNOWN` printing at the same number (`model::printings_by_set`): upstream turned its note
/// into the rarity, or this version reads a label an older one did not (Platinum Rare).
pub fn insert_printings(
    tx: &Transaction<'_>,
    set_code: &str,
    printings: &[PrintingKey],
) -> AppResult<u32> {
    if !set_exists(tx, set_code)? {
        return Ok(0);
    }
    let mut insert = tx.prepare_cached(
        "insert or ignore into set_cards (set_code, passcode, number, rarity)
         select ?1, ?2, ?3, ?4 where not exists (
           select 1 from printing_corrections
           where set_code = ?1 and passcode = ?2 and number = ?3 and rarity = ?4 and action = 'REMOVE')",
    )?;
    let mut replaced = tx.prepare_cached(
        "delete from set_cards where set_code = ?1 and passcode = ?2 and number = ?3 and rarity = 'UNKNOWN'",
    )?;
    let mut forgotten = tx.prepare_cached(
        "delete from printing_corrections
         where set_code = ?1 and passcode = ?2 and number = ?3 and rarity = 'UNKNOWN'",
    )?;
    let mut inserted = 0;
    for p in printings {
        inserted += insert.execute(params![set_code, p.passcode, p.number, p.rarity])? as u32;
        if p.rarity != DatabaseRarity::UNKNOWN {
            replaced.execute(params![set_code, p.passcode, p.number])?;
            forgotten.execute(params![set_code, p.passcode, p.number])?;
        }
    }
    apply_added(tx, set_code, None)?;
    Ok(inserted)
}

/// Puts back the printings the user added to the set (only `passcode`'s when given), for the cards
/// the Database holds.
pub fn apply_added(tx: &Transaction<'_>, set_code: &str, passcode: Option<u32>) -> AppResult<()> {
    tx.prepare_cached(
        "insert or ignore into set_cards (set_code, passcode, number, rarity)
         select pc.set_code, pc.passcode, pc.number, pc.rarity from printing_corrections pc
         where pc.action = 'ADD' and pc.set_code = ?1 and (?2 is null or pc.passcode = ?2)
           and exists (select 1 from sets s where s.code = pc.set_code)
           and exists (select 1 from cards c where c.passcode = pc.passcode)",
    )?
    .execute(params![set_code, passcode])?;
    Ok(())
}

/// The forced counterpart: deletes the printings upstream is now the authority for — the set's,
/// or only one card's in it — then inserts upstream's list. Returns (removed, inserted).
pub fn replace_printings(
    tx: &Transaction<'_>,
    set_code: &str,
    printings: &[PrintingKey],
    passcode: Option<u32>,
) -> AppResult<(u32, u32)> {
    if !set_exists(tx, set_code)? {
        return Ok((0, 0));
    }
    let removed = match passcode {
        Some(p) => tx.execute(
            "delete from set_cards where set_code = ?1 and passcode = ?2",
            params![set_code, p],
        )?,
        None => tx.execute("delete from set_cards where set_code = ?1", [set_code])?,
    } as u32;
    Ok((removed, insert_printings(tx, set_code, printings)?))
}

fn set_exists(conn: &Connection, code: &str) -> AppResult<bool> {
    Ok(conn
        .prepare_cached("select 1 from sets where code = ?1")?
        .exists([code])?)
}

/// Passcodes currently restricted (not unlimited).
pub fn restricted(conn: &Connection) -> AppResult<BTreeMap<u32, u8>> {
    let mut statement = conn.prepare("select passcode, ban_tcg from cards where ban_tcg <> ?1")?;
    Ok(statement
        .query_map([UNLIMITED], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?)
}

pub fn limit_of(conn: &Connection, passcode: u32) -> AppResult<Option<u8>> {
    Ok(conn
        .query_row(
            "select ban_tcg from cards where passcode = ?1",
            [passcode],
            |row| row.get(0),
        )
        .optional()?)
}

pub fn set_limit(tx: &Transaction<'_>, passcode: u32, limit: u8) -> AppResult<()> {
    tx.execute(
        "update cards set ban_tcg = ?2 where passcode = ?1",
        params![passcode, limit],
    )?;
    Ok(())
}

/// Stamps a whole-Database run that reached its end; a failed or stopped run leaves it alone.
pub fn record_completion(tx: &Transaction<'_>, duration_ms: u32) -> AppResult<()> {
    tx.execute(
        "insert into database_imports (source, completed_at, duration_ms) values ('DATABASE', ?1, ?2)
         on conflict (source) do update set completed_at = excluded.completed_at, duration_ms = excluded.duration_ms",
        params![now(), duration_ms],
    )?;
    Ok(())
}

/// Replaces the Genesys point list (cards that cost points, by passcode), marks `pendulums` as
/// Pendulum monsters and stamps the list's date. Returns how many listed passcodes the Database
/// does not hold.
pub fn replace_genesys(
    tx: &Transaction<'_>,
    points: &BTreeMap<u32, u32>,
    pendulums: &[u32],
) -> AppResult<u32> {
    tx.execute("delete from genesys_points", [])?;
    let mut insert =
        tx.prepare_cached("insert into genesys_points (passcode, points) values (?1, ?2)")?;
    let mut unknown = 0;
    for (&passcode, &cost) in points {
        insert.execute(params![passcode, cost])?;
        if !card_exists(tx, passcode)? {
            unknown += 1;
        }
    }
    let mut pendulum = tx.prepare_cached("update cards set pendulum = 1 where passcode = ?1")?;
    for &passcode in pendulums {
        pendulum.execute([passcode])?;
    }
    tx.execute(
        "insert into database_imports (source, completed_at, duration_ms) values ('GENESYS', ?1, null)
         on conflict (source) do update set completed_at = excluded.completed_at",
        [now()],
    )?;
    Ok(unknown)
}

/// When the Genesys point list was last imported.
pub fn genesys_imported_at(conn: &Connection) -> AppResult<Option<String>> {
    Ok(conn
        .query_row(
            "select completed_at from database_imports where source = 'GENESYS'",
            [],
            |row| row.get(0),
        )
        .optional()?)
}
