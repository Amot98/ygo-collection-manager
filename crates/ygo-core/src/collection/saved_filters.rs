//! Named filter states, per space. The state is opaque here: it is the front's validated route
//! search object, serialised, and its vocabulary changes with the front, not with the core.

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::collection::store;
use crate::error::{AppError, AppResult, FieldError};
use crate::now;
use crate::storage::Db;
use crate::vocabulary::FilterScope;

pub const NAME_MAX: usize = 60;
pub const STATE_MAX: usize = 8 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SavedFilter {
    pub id: String,
    pub scope: FilterScope,
    pub name: String,
    /// JSON text written by the front.
    pub state: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SaveFilter {
    pub scope: FilterScope,
    pub name: String,
    pub state: String,
}

pub fn list(db: &Db, scope: FilterScope) -> AppResult<Vec<SavedFilter>> {
    db.read(|conn| {
        let collection_id = store::collection_id(conn)?;
        let mut statement = conn.prepare_cached(
            "select id, scope, name, state_json, created_at from saved_filters
             where collection_id = ?1 and scope = ?2 order by created_at, id",
        )?;
        Ok(statement
            .query_map(params![collection_id, scope], read)?
            .collect::<Result<_, _>>()?)
    })
}

/// Saves under `name` (trimmed); a filter of the same scope with that name, whatever its case,
/// is replaced.
pub fn save(db: &Db, request: SaveFilter) -> AppResult<SavedFilter> {
    let mut errors = Vec::new();
    let name = check(&request.name, &request.state, "", &mut errors);
    if !errors.is_empty() {
        return Err(AppError::validation("Invalid saved filter").with_fields(errors));
    }

    db.write(|tx| {
        let collection_id = store::collection_id(tx)?;
        let existing: Option<String> = tx
            .query_row(
                "select id from saved_filters where collection_id = ?1 and scope = ?2 and lower(name) = lower(?3)",
                params![collection_id, request.scope, name],
                |row| row.get(0),
            )
            .optional()?;
        let id = match existing {
            Some(id) => {
                tx.execute(
                    "update saved_filters set name = ?2, state_json = ?3 where id = ?1",
                    params![id, name, request.state],
                )?;
                id
            }
            None => {
                let id = uuid::Uuid::now_v7().to_string();
                tx.execute(
                    "insert into saved_filters (id, collection_id, scope, name, state_json, created_at)
                     values (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![id, collection_id, request.scope, name, request.state, now()],
                )?;
                id
            }
        };
        Ok(tx.query_row(
            "select id, scope, name, state_json, created_at from saved_filters where id = ?1",
            [id],
            read,
        )?)
    })
}

/// Checks a filter's name and state, reporting under `prefix` (`savedFilters[2].`); returns the
/// trimmed name.
pub(crate) fn check(name: &str, state: &str, prefix: &str, errors: &mut Vec<FieldError>) -> String {
    let name = name.trim().to_owned();
    if name.is_empty() {
        errors.push(FieldError::new(format!("{prefix}name"), "required"));
    } else if name.chars().count() > NAME_MAX {
        errors.push(FieldError::new(format!("{prefix}name"), "max_length"));
    }
    if state.len() > STATE_MAX {
        errors.push(FieldError::new(format!("{prefix}state"), "max_length"));
    } else if serde_json::from_str::<serde_json::Value>(state).is_err() {
        errors.push(FieldError::new(format!("{prefix}state"), "invalid"));
    }
    name
}

/// Deletes and returns the filter, so the UI can offer to undo with [`save`].
pub fn delete(db: &Db, id: &str) -> AppResult<SavedFilter> {
    db.write(|tx| {
        let collection_id = store::collection_id(tx)?;
        let filter = tx
            .query_row(
                "select id, scope, name, state_json, created_at from saved_filters
                 where collection_id = ?1 and id = ?2",
                params![collection_id, id],
                read,
            )
            .optional()?
            .ok_or_else(|| AppError::not_found("This saved filter no longer exists"))?;
        tx.execute("delete from saved_filters where id = ?1", [id])?;
        Ok(filter)
    })
}

fn read(row: &rusqlite::Row<'_>) -> rusqlite::Result<SavedFilter> {
    Ok(SavedFilter {
        id: row.get(0)?,
        scope: row.get(1)?,
        name: row.get(2)?,
        state: row.get(3)?,
        created_at: row.get(4)?,
    })
}
