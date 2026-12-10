//! The user's corrections to a card's printings, when upstream (YGOPRODeck) misses one or lists
//! one that does not exist: Pacte Artmage -Éveil- is a Common in DUAD, which YGOPRODeck did not
//! list.
//!
//! A correction is a printing `(set, passcode, number, rarity)` the user added (`ADD`) or removed
//! (`REMOVE`), stored in `printing_corrections` and applied to `set_cards` at once. The Database
//! import keeps them: it never inserts a printing the user removed, and puts back the ones the
//! user added after writing a set's printings — a forced run, which replaces them, included
//! (`store::insert_printings`, `store::replace_printings`). Everything that reads `set_cards`
//! (sets, completion, prices, the photo) therefore sees the corrected list.
//!
//! Undoing a correction is the opposite action: removing a printing the user added forgets it,
//! adding back a printing the user removed restores it.

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::database::store::{self, SET_CODE_MAX};
use crate::error::{AppError, AppResult, FieldError};
use crate::now;
use crate::vocabulary::DatabaseRarity;

/// The longest printing number kept (`022`, `EN0A1`): longer is not one.
pub const NUMBER_MAX: usize = 6;

pub const ADD: &str = "ADD";
pub const REMOVE: &str = "REMOVE";

/// A printing of a card, as the user names it to add or remove it.
#[derive(Debug, Clone, PartialEq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PrintingInput {
    pub passcode: u32,
    pub set_code: String,
    /// `022`, or the whole printed code (`DUAD-FR022`): the set and the language letters are
    /// dropped, as the import does.
    pub number: String,
    pub rarity: DatabaseRarity,
}

/// One correction, as the backup file carries it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintingCorrection {
    pub set_code: String,
    pub passcode: u32,
    pub number: String,
    pub rarity: DatabaseRarity,
    /// `ADD` or `REMOVE`.
    pub action: String,
    pub corrected_at: String,
    /// Informative, for whoever reads the file: the card's English name when the Database has it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

/// Adds a printing upstream does not list, or restores one the user removed.
pub fn add_printing(db: &crate::storage::Db, input: PrintingInput) -> AppResult<()> {
    let key = validate(&input)?;
    db.write(|tx| {
        if !store::card_exists(tx, key.passcode)? {
            return Err(AppError::not_found("This card is not in the database")
                .with_fields(vec![FieldError::new("passcode", "unknown")]));
        }
        if !set_exists(tx, &key.set_code)? {
            return Err(AppError::validation("No set has this code").with_fields(vec![
                FieldError::new("setCode", "unknown_value").with_value(key.set_code.clone()),
            ]));
        }
        match action_of(tx, &key)?.as_deref() {
            Some(REMOVE) => {
                delete(tx, &key)?;
            }
            _ if printed(tx, &key)? => {
                return Err(
                    AppError::validation("The card already has this printing").with_fields(vec![
                        FieldError::new("number", "taken").with_value(key.number.clone()),
                    ]),
                );
            }
            _ => {
                refuse_unknown(key.rarity)?;
                record(tx, &key, ADD)?;
            }
        }
        tx.execute(
            "insert or ignore into set_cards (set_code, passcode, number, rarity) values (?1, ?2, ?3, ?4)",
            params![key.set_code, key.passcode, key.number, key.rarity],
        )?;
        Ok(())
    })
}

/// Removes a printing: one the user added is forgotten, one upstream lists is removed for good
/// (the next imports skip it). An `UNKNOWN` one included: upstream writes notes where the rarity
/// goes (`New`, `Reprint`), which the import reads as `UNKNOWN`.
pub fn remove_printing(db: &crate::storage::Db, input: PrintingInput) -> AppResult<()> {
    let key = validate(&input)?;
    db.write(|tx| {
        match action_of(tx, &key)?.as_deref() {
            Some(ADD) => delete(tx, &key)?,
            Some(_) => return Ok(()),
            None if printed(tx, &key)? => record(tx, &key, REMOVE)?,
            None => {
                return Err(AppError::not_found("The card has no such printing")
                    .with_fields(vec![FieldError::new("number", "unknown")]));
            }
        }
        tx.execute(
            "delete from set_cards where set_code = ?1 and passcode = ?2 and number = ?3 and rarity = ?4",
            params![key.set_code, key.passcode, key.number, key.rarity],
        )?;
        Ok(())
    })
}

/// Every correction, in a stable order (the backup's fingerprint depends on it).
pub fn all(conn: &Connection) -> AppResult<Vec<PrintingCorrection>> {
    let mut statement = conn.prepare_cached(
        "select pc.set_code, pc.passcode, pc.number, pc.rarity, pc.action, pc.corrected_at, c.name
         from printing_corrections pc left join cards c on c.passcode = pc.passcode
         order by pc.set_code, pc.passcode, pc.number, pc.rarity",
    )?;
    Ok(statement
        .query_map([], |row| {
            Ok(PrintingCorrection {
                set_code: row.get(0)?,
                passcode: row.get(1)?,
                number: row.get(2)?,
                rarity: row.get(3)?,
                action: row.get(4)?,
                corrected_at: row.get(5)?,
                name: row.get(6)?,
            })
        })?
        .collect::<Result<_, _>>()?)
}

/// Writes a correction read from a backup over the one stored for the same printing, and applies
/// it to the Database (an added printing waits for its set and card if the Database lacks them).
pub(crate) fn restore(tx: &Transaction<'_>, correction: &PrintingCorrection) -> AppResult<()> {
    tx.execute(
        "insert into printing_corrections (set_code, passcode, number, rarity, action, corrected_at)
         values (?1, ?2, ?3, ?4, ?5, ?6)
         on conflict (set_code, passcode, number, rarity) do update set
           action = excluded.action, corrected_at = excluded.corrected_at",
        params![
            correction.set_code,
            correction.passcode,
            correction.number,
            correction.rarity,
            correction.action,
            correction.corrected_at
        ],
    )?;
    if correction.action == REMOVE {
        tx.execute(
            "delete from set_cards where set_code = ?1 and passcode = ?2 and number = ?3 and rarity = ?4",
            params![
                correction.set_code,
                correction.passcode,
                correction.number,
                correction.rarity
            ],
        )?;
    } else {
        store::apply_added(tx, &correction.set_code, Some(correction.passcode))?;
    }
    Ok(())
}

/// Prints `(set, passcode, number, rarity)` for a Cardmarket product the user gave that rarity
/// (`prices/choices.rs`), as « Ajouter l'impression » would: a printing the user removed is
/// restored, a missing one is added, one already there stays as it is.
pub(crate) fn print(
    tx: &Transaction<'_>,
    set_code: &str,
    passcode: u32,
    number: &str,
    rarity: DatabaseRarity,
) -> AppResult<()> {
    let key = Key {
        set_code: set_code.to_owned(),
        passcode,
        number: number.to_owned(),
        rarity,
    };
    match action_of(tx, &key)?.as_deref() {
        Some(REMOVE) => delete(tx, &key)?,
        _ if printed(tx, &key)? => return Ok(()),
        _ => record(tx, &key, ADD)?,
    }
    tx.execute(
        "insert or ignore into set_cards (set_code, passcode, number, rarity) values (?1, ?2, ?3, ?4)",
        params![key.set_code, key.passcode, key.number, key.rarity],
    )?;
    Ok(())
}

/// Removes every printing of the card at `rarity` in the set, as « Retirer » would: one the user
/// added is forgotten, one upstream lists is removed for good.
pub(crate) fn unprint(
    tx: &Transaction<'_>,
    set_code: &str,
    passcode: u32,
    rarity: DatabaseRarity,
) -> AppResult<()> {
    let numbers = tx
        .prepare_cached(
            "select number from set_cards where set_code = ?1 and passcode = ?2 and rarity = ?3",
        )?
        .query_map(params![set_code, passcode, rarity], |row| {
            row.get::<_, String>(0)
        })?
        .collect::<Result<Vec<_>, _>>()?;
    for number in numbers {
        let key = Key {
            set_code: set_code.to_owned(),
            passcode,
            number,
            rarity,
        };
        match action_of(tx, &key)?.as_deref() {
            Some(ADD) => delete(tx, &key)?,
            Some(_) => {}
            None => record(tx, &key, REMOVE)?,
        }
        tx.execute(
            "delete from set_cards where set_code = ?1 and passcode = ?2 and number = ?3 and rarity = ?4",
            params![key.set_code, key.passcode, key.number, key.rarity],
        )?;
    }
    Ok(())
}

/// Whether the card's printing at `rarity` in the set is one the user added.
pub(crate) fn added(
    conn: &Connection,
    set_code: &str,
    passcode: u32,
    rarity: DatabaseRarity,
) -> AppResult<bool> {
    Ok(conn
        .prepare_cached(
            "select 1 from printing_corrections
             where set_code = ?1 and passcode = ?2 and rarity = ?3 and action = 'ADD'",
        )?
        .exists(params![set_code, passcode, rarity])?)
}

/// The printed number as the import stores it: `DUAD-FR022`, `FR022` and `022` are all `022`.
pub fn normalize_number(text: &str) -> String {
    let text = text.trim();
    let suffix = text.split_once('-').map_or(text, |(_, suffix)| suffix);
    suffix
        .trim()
        .trim_start_matches(|c: char| c.is_ascii_alphabetic())
        .to_uppercase()
}

/// A correction's key, read from the backup file: `None` when it names no valid printing.
pub(crate) fn checked(correction: PrintingCorrection) -> Option<PrintingCorrection> {
    let key = validate(&PrintingInput {
        passcode: correction.passcode,
        set_code: correction.set_code.clone(),
        number: correction.number.clone(),
        rarity: correction.rarity,
    })
    .ok()?;
    let action = correction.action.trim().to_uppercase();
    if action != REMOVE && (action != ADD || refuse_unknown(key.rarity).is_err()) {
        return None;
    }
    Some(PrintingCorrection {
        set_code: key.set_code,
        passcode: key.passcode,
        number: key.number,
        rarity: key.rarity,
        action,
        corrected_at: correction.corrected_at,
        name: None,
    })
}

struct Key {
    set_code: String,
    passcode: u32,
    number: String,
    rarity: DatabaseRarity,
}

fn validate(input: &PrintingInput) -> AppResult<Key> {
    let mut errors = Vec::new();
    let set_code = input.set_code.trim().to_uppercase();
    if set_code.is_empty() {
        errors.push(FieldError::new("setCode", "required"));
    } else if !(2..=SET_CODE_MAX).contains(&set_code.len())
        || !set_code.chars().all(|c| c.is_ascii_alphanumeric())
    {
        errors.push(FieldError::new("setCode", "invalid").with_value(set_code.clone()));
    }
    let number = normalize_number(&input.number);
    if number.is_empty() {
        errors.push(FieldError::new("number", "required"));
    } else if number.len() > NUMBER_MAX || !number.chars().all(|c| c.is_ascii_alphanumeric()) {
        errors.push(FieldError::new("number", "invalid").with_value(input.number.trim()));
    }
    if input.passcode == 0 {
        errors.push(FieldError::new("passcode", "required"));
    }
    if !errors.is_empty() {
        return Err(AppError::validation("Invalid printing").with_fields(errors));
    }
    Ok(Key {
        set_code,
        passcode: input.passcode,
        number,
        rarity: input.rarity,
    })
}

/// The user adds a printing at a rarity: `UNKNOWN` is not one. Restoring or removing an `UNKNOWN`
/// printing upstream lists is allowed.
fn refuse_unknown(rarity: DatabaseRarity) -> AppResult<()> {
    if rarity == DatabaseRarity::UNKNOWN {
        return Err(AppError::validation("Invalid printing").with_fields(vec![
            FieldError::new("rarity", "unknown_value").with_value(rarity.as_str()),
        ]));
    }
    Ok(())
}

fn action_of(conn: &Connection, key: &Key) -> AppResult<Option<String>> {
    Ok(conn
        .prepare_cached(
            "select action from printing_corrections
             where set_code = ?1 and passcode = ?2 and number = ?3 and rarity = ?4",
        )?
        .query_row(
            params![key.set_code, key.passcode, key.number, key.rarity],
            |row| row.get(0),
        )
        .optional()?)
}

fn printed(conn: &Connection, key: &Key) -> AppResult<bool> {
    Ok(conn
        .prepare_cached(
            "select 1 from set_cards where set_code = ?1 and passcode = ?2 and number = ?3 and rarity = ?4",
        )?
        .exists(params![key.set_code, key.passcode, key.number, key.rarity])?)
}

fn set_exists(conn: &Connection, code: &str) -> AppResult<bool> {
    Ok(conn
        .prepare_cached("select 1 from sets where code = ?1")?
        .exists([code])?)
}

fn record(tx: &Transaction<'_>, key: &Key, action: &str) -> AppResult<()> {
    tx.execute(
        "insert into printing_corrections (set_code, passcode, number, rarity, action, corrected_at)
         values (?1, ?2, ?3, ?4, ?5, ?6)",
        params![key.set_code, key.passcode, key.number, key.rarity, action, now()],
    )?;
    Ok(())
}

fn delete(tx: &Transaction<'_>, key: &Key) -> AppResult<()> {
    tx.execute(
        "delete from printing_corrections where set_code = ?1 and passcode = ?2 and number = ?3 and rarity = ?4",
        params![key.set_code, key.passcode, key.number, key.rarity],
    )?;
    Ok(())
}
