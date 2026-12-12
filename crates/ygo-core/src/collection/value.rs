//! The estimated value of the collection — or of a search in it — across the kept price imports
//! (D11, D15): the rows as they are **now**, each priced as every snapshot priced it. The curve
//! shows how the market moved what the user owns, not what they added or removed; it is as long
//! as the snapshots kept.

use rusqlite::types::Value;
use serde::Serialize;
use specta::Type;

use crate::collection::search::{CollectionFilters, rows_matching};
use crate::error::AppResult;
use crate::prices::query::row_trend;
use crate::storage::Db;

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ValuePoint {
    /// When the snapshot's export was produced (or imported, if it did not say).
    pub at: String,
    /// Σ quantity × the row's trend in this snapshot, the user's own price where it had none (D10).
    #[specta(type = u32)] // exported as a plain number; sums of cents stay far below 2^53
    pub estimated_value_cents: i64,
    /// Rows this snapshot priced.
    pub priced_rows: u32,
}

/// One point per kept snapshot, oldest export first, for the rows `q` and `filters` match as
/// [`crate::collection::search::search`] would (a numeric `q` that is an owned passcode included).
/// Empty without any price import, or when the text can match nothing.
pub fn value_history(
    db: &Db,
    q: Option<&str>,
    ask: Option<&str>,
    filters: &CollectionFilters,
) -> AppResult<Vec<ValuePoint>> {
    db.read(|conn| {
        let Some((sql, mut args)) = rows_matching(conn, q, ask, filters)? else {
            return Ok(Vec::new());
        };

        let mut snapshots = conn.prepare(
            "select id, coalesce(export_created_at, imported_at) as at from price_snapshots order by at, id",
        )?;
        let snapshots = snapshots
            .query_map([], |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)))?
            .collect::<Result<Vec<_>, _>>()?;

        args.push(Value::Null);
        let slot = args.len();
        let trend = row_trend(&format!("?{slot}"));
        let mut statement = conn.prepare(&format!(
            "select coalesce(sum(c.quantity * coalesce({trend}, c.price_cents)), 0), count({trend}){sql}"
        ))?;
        snapshots
            .into_iter()
            .map(|(id, at)| {
                args[slot - 1] = Value::Integer(id);
                let (estimated_value_cents, priced_rows) = statement.query_row(
                    rusqlite::params_from_iter(args.iter()),
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )?;
                Ok(ValuePoint { at, estimated_value_cents, priced_rows })
            })
            .collect()
    })
}
