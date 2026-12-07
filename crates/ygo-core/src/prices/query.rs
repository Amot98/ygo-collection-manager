//! Reading prices: per card, per printing, the « base » printing of a set, and the expressions the
//! collection uses for its estimated value (D10).
//!
//! The current prices are those of the latest snapshot. A set printed at two rarities is two
//! Cardmarket products with the same name: both are kept, and the one taken for a (set, card) is
//! the base printing — lowest artwork version, then lowest product id, Cardmarket's own order.

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::Serialize;
use specta::Type;

use crate::error::{AppError, AppResult, FieldError};
use crate::storage::Db;

pub const PASSCODES_MAX: usize = 500;

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PricePoint {
    /// When the export was produced (or imported, if it did not say).
    pub at: String,
    pub trend_cents: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PrintingPrice {
    pub id_product: u32,
    pub passcode: u32,
    pub set_code: String,
    /// `None` when the Database does not know the set.
    pub set_name: Option<String>,
    pub product_name: String,
    /// Artwork version within the set, when Cardmarket numbers it.
    pub version: Option<u32>,
    /// The names were equal; otherwise a tolerated near miss (« ≈ rapproché par nom »).
    pub exact_match: bool,
    pub avg_cents: Option<u32>,
    pub low_cents: Option<u32>,
    pub trend_cents: Option<u32>,
    pub avg1_cents: Option<u32>,
    pub avg7_cents: Option<u32>,
    pub avg30_cents: Option<u32>,
    pub updated_at: String,
    /// This product's trend in every kept snapshot, oldest first (filled by [`card_prices`]).
    pub history: Vec<PricePoint>,
}

/// The latest snapshot, if any import ran.
pub fn latest_snapshot(conn: &Connection) -> AppResult<Option<(i64, String)>> {
    Ok(conn
        .query_row(
            "select id, coalesce(export_created_at, imported_at) from price_snapshots order by id desc limit 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?)
}

const COLUMNS: &str =
    "p.id_product, p.passcode, p.set_code, s.name, p.product_name, p.version, p.exact_match,
    p.avg_cents, p.low_cents, p.trend_cents, p.avg1_cents, p.avg7_cents, p.avg30_cents,
    coalesce(ps.export_created_at, ps.imported_at)";
const FROM: &str = "from card_prices p join price_snapshots ps on ps.id = p.snapshot_id left join sets s on s.code = p.set_code";

fn read(row: &Row<'_>) -> rusqlite::Result<PrintingPrice> {
    Ok(PrintingPrice {
        id_product: row.get(0)?,
        passcode: row.get(1)?,
        set_code: row.get(2)?,
        set_name: row.get(3)?,
        product_name: row.get(4)?,
        version: row.get(5)?,
        exact_match: row.get(6)?,
        avg_cents: row.get(7)?,
        low_cents: row.get(8)?,
        trend_cents: row.get(9)?,
        avg1_cents: row.get(10)?,
        avg7_cents: row.get(11)?,
        avg30_cents: row.get(12)?,
        updated_at: row.get(13)?,
        history: Vec::new(),
    })
}

/// Every priced printing of a card, newest set first, each with its trend across snapshots.
pub fn card_prices(db: &Db, passcode: u32) -> AppResult<Vec<PrintingPrice>> {
    db.read(|conn| {
        let Some((snapshot, _)) = latest_snapshot(conn)? else { return Ok(Vec::new()) };
        let mut statement = conn.prepare_cached(&format!(
            "select {COLUMNS} {FROM} where p.snapshot_id = ?1 and p.passcode = ?2
             order by (s.release_date is null), s.release_date desc, p.set_code, (p.version is not null), p.version, p.id_product"
        ))?;
        let mut prices = statement.query_map(params![snapshot, passcode], read)?.collect::<Result<Vec<_>, _>>()?;
        let mut history = conn.prepare_cached(
            "select coalesce(ps.export_created_at, ps.imported_at), p.trend_cents
             from card_prices p join price_snapshots ps on ps.id = p.snapshot_id
             where p.id_product = ?1 order by ps.id",
        )?;
        for price in &mut prices {
            price.history = history
                .query_map([price.id_product], |row| Ok(PricePoint { at: row.get(0)?, trend_cents: row.get(1)? }))?
                .collect::<Result<_, _>>()?;
        }
        Ok(prices)
    })
}

/// One price per passcode, in request order, skipping unpriced ones: the base printing in
/// `set_code` when given, otherwise the cheapest trend (« dès X € »).
pub fn best_prices(
    db: &Db,
    passcodes: &[u32],
    set_code: Option<&str>,
) -> AppResult<Vec<PrintingPrice>> {
    if passcodes.is_empty() || passcodes.len() > PASSCODES_MAX {
        return Err(
            AppError::validation(format!("passcodes: 1 to {PASSCODES_MAX}"))
                .with_fields(vec![FieldError::new("passcodes", "size")]),
        );
    }
    db.read(|conn| best_prices_in(conn, passcodes, set_code))
}

pub(crate) fn best_prices_in(
    conn: &Connection,
    passcodes: &[u32],
    set_code: Option<&str>,
) -> AppResult<Vec<PrintingPrice>> {
    let Some((snapshot, _)) = latest_snapshot(conn)? else {
        return Ok(Vec::new());
    };
    let set_code = set_code
        .map(|s| s.trim().to_uppercase())
        .filter(|s| !s.is_empty());
    let mut in_set = conn.prepare_cached(&format!(
        "select {COLUMNS} {FROM} where p.snapshot_id = ?1 and p.passcode = ?2 and p.set_code = ?3
         order by (p.version is not null), p.version, p.id_product limit 1"
    ))?;
    let mut cheapest = conn.prepare_cached(&format!(
        "select {COLUMNS} {FROM} where p.snapshot_id = ?1 and p.passcode = ?2
         order by (p.trend_cents is null), p.trend_cents, p.id_product limit 1"
    ))?;
    let mut seen = std::collections::HashSet::new();
    let mut prices = Vec::new();
    for &passcode in passcodes {
        if !seen.insert(passcode) {
            continue;
        }
        let price = match &set_code {
            Some(code) => in_set
                .query_row(params![snapshot, passcode, code], read)
                .optional()?,
            None => cheapest
                .query_row(params![snapshot, passcode], read)
                .optional()?,
        };
        prices.extend(price);
    }
    Ok(prices)
}

/// SQL naming the latest snapshot, for [`row_trend`].
pub(crate) const LATEST_SNAPSHOT: &str = "(select max(id) from price_snapshots)";

/// SQL for a collection row's market trend (`c` aliases `collection_cards`): its set's base
/// printing in `snapshot` (an SQL expression: [`LATEST_SNAPSHOT`], a placeholder…).
pub(crate) fn row_trend(snapshot: &str) -> String {
    format!(
        "(select p.trend_cents from card_prices p
          where p.snapshot_id = {snapshot} and p.set_code = c.set_code and p.passcode = c.passcode
          order by (p.version is not null), p.version, p.id_product limit 1)"
    )
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MarketPrice {
    pub trend_cents: Option<u32>,
    pub avg30_cents: Option<u32>,
    pub exact_match: bool,
    pub updated_at: String,
}

/// The market price of a collection row: its set's base printing.
pub(crate) fn row_market(
    conn: &Connection,
    set_code: &str,
    passcode: u32,
) -> AppResult<Option<MarketPrice>> {
    Ok(best_prices_in(conn, &[passcode], Some(set_code))?
        .into_iter()
        .next()
        .map(|p| MarketPrice {
            trend_cents: p.trend_cents,
            avg30_cents: p.avg30_cents,
            exact_match: p.exact_match,
            updated_at: p.updated_at,
        }))
}
