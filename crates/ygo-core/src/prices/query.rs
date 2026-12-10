//! Reading prices: per card, per printing, the « base » printing of a set, and the expressions the
//! collection uses for its estimated value (D10).
//!
//! The current prices are those of the latest snapshot. A set printed at two rarities is two
//! Cardmarket products with the same name: both are kept, each with its rarity when it can be told
//! (`prices/rarity.rs`). A collection row takes the product of its rarity; failing that, and for a
//! (set, card) without a rarity, the base printing — lowest artwork version, then lowest product
//! id, Cardmarket's own order.

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::Serialize;
use specta::Type;

use crate::error::{AppError, AppResult, FieldError};
use crate::storage::Db;
use crate::vocabulary::{CollectionRarity, DatabaseRarity};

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
    /// The Cardmarket expansion the product belongs to: one set code can stand for several (LOB:
    /// the original, its European reprints, the 25th anniversary edition).
    pub id_expansion: u32,
    /// That expansion's name, read from its sealed products; `None` when it has none (promotions,
    /// Duel Terminal) or no import since 1.4.3 named it.
    pub expansion_name: Option<String>,
    pub product_name: String,
    /// Artwork version within the set, when Cardmarket numbers it.
    pub version: Option<u32>,
    /// The names were equal; otherwise a tolerated near miss (« ≈ rapproché par nom »).
    pub exact_match: bool,
    /// The product's rarity, when it can be told: Cardmarket's files do not say.
    pub rarity: Option<DatabaseRarity>,
    /// Told from the prices of the card's products in the set, not certain.
    pub rarity_estimated: bool,
    /// Chosen by the user (`prices/choices.rs`), over whatever the import told.
    pub rarity_chosen: bool,
    /// Removed by the user (`prices/choices.rs`): Cardmarket lists it, but it is not the card. It
    /// prices nothing; [`card_prices`] still returns it, so that it can be restored.
    pub removed: bool,
    /// The rarities the Database knows for this card in this set: those the user can choose.
    pub set_rarities: Vec<DatabaseRarity>,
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
    coalesce(ps.export_created_at, ps.imported_at), coalesce(rc.rarity, p.rarity),
    case when rc.rarity is null then p.rarity_estimated else 0 end, rc.rarity is not null,
    p.id_expansion, ce.name, pr.id_product is not null";
const FROM: &str = "from card_prices p join price_snapshots ps on ps.id = p.snapshot_id left join sets s on s.code = p.set_code
    left join price_rarity_choices rc on rc.id_product = p.id_product
    left join cardmarket_expansions ce on ce.id_expansion = p.id_expansion
    left join price_products_removed pr on pr.id_product = p.id_product";
/// SQL keeping the products the user did not remove (`p` aliases `card_prices`).
pub(crate) const NOT_REMOVED: &str =
    "p.id_product not in (select id_product from price_products_removed)";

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
        rarity: row.get(14)?,
        rarity_estimated: row.get(15)?,
        rarity_chosen: row.get(16)?,
        id_expansion: row.get(17)?,
        expansion_name: row.get(18)?,
        removed: row.get(19)?,
        set_rarities: Vec::new(),
        history: Vec::new(),
    })
}

/// Every priced printing of a card, newest set first, then by Cardmarket expansion (oldest first),
/// each with its trend across snapshots.
pub fn card_prices(db: &Db, passcode: u32) -> AppResult<Vec<PrintingPrice>> {
    db.read(|conn| {
        let Some((snapshot, _)) = latest_snapshot(conn)? else { return Ok(Vec::new()) };
        let mut statement = conn.prepare_cached(&format!(
            "select {COLUMNS} {FROM} where p.snapshot_id = ?1 and p.passcode = ?2
             order by (s.release_date is null), s.release_date desc, p.set_code, p.id_expansion,
                      (p.version is not null), p.version, p.id_product"
        ))?;
        let mut prices = statement.query_map(params![snapshot, passcode], read)?.collect::<Result<Vec<_>, _>>()?;
        let mut history = conn.prepare_cached(
            "select coalesce(ps.export_created_at, ps.imported_at), p.trend_cents
             from card_prices p join price_snapshots ps on ps.id = p.snapshot_id
             where p.id_product = ?1 order by ps.id",
        )?;
        // A rarity the user gave one product is no longer the import's guess for another.
        let chosen: Vec<(String, Option<DatabaseRarity>)> = prices
            .iter()
            .filter(|p| p.rarity_chosen && !p.removed)
            .map(|p| (p.set_code.clone(), p.rarity))
            .collect();
        for price in &mut prices {
            if !price.rarity_chosen
                && chosen.iter().any(|(set, rarity)| *set == price.set_code && *rarity == price.rarity)
            {
                price.rarity = None;
                price.rarity_estimated = false;
            }
        }
        let mut set_rarities = conn.prepare_cached(
            "select distinct rarity from set_cards where set_code = ?1 and passcode = ?2 and rarity <> 'UNKNOWN'
             order by rarity",
        )?;
        for price in &mut prices {
            let mut rarities = set_rarities
                .query_map(params![price.set_code, price.passcode], |row| row.get(0))?
                .collect::<Result<Vec<DatabaseRarity>, _>>()?;
            rarities.sort();
            price.set_rarities = rarities;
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
           and pr.id_product is null
         order by (p.version is not null), p.version, p.id_product limit 1"
    ))?;
    let mut cheapest = conn.prepare_cached(&format!(
        "select {COLUMNS} {FROM} where p.snapshot_id = ?1 and p.passcode = ?2 and pr.id_product is null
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

/// How a collection row's product is chosen among its set's: the one the user gave its rarity
/// (`rarity`, an SQL expression), else the one the import gave it, else the base printing.
fn row_product_order(rarity: &str) -> String {
    let chosen = "(select r.rarity from price_rarity_choices r where r.id_product = p.id_product)";
    format!(
        "order by coalesce({chosen} = {rarity}, 0) desc, coalesce(coalesce({chosen}, p.rarity) = {rarity}, 0) desc,
                  (p.version is not null), p.version, p.id_product"
    )
}

/// SQL for a collection row's market trend (`c` aliases `collection_cards`): its product (see
/// [`row_product_order`]) in `snapshot` (an SQL expression: [`LATEST_SNAPSHOT`], a placeholder…).
pub(crate) fn row_trend(snapshot: &str) -> String {
    format!(
        "(select p.trend_cents from card_prices p
          where p.snapshot_id = {snapshot} and p.set_code = c.set_code and p.passcode = c.passcode
            and {NOT_REMOVED}
          {} limit 1)",
        row_product_order("c.rarity")
    )
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MarketPrice {
    /// The Cardmarket product the price is read from: its page is where the row is sold.
    pub id_product: u32,
    pub trend_cents: Option<u32>,
    pub avg30_cents: Option<u32>,
    pub exact_match: bool,
    pub updated_at: String,
}

/// The market price of a collection row: the product of its rarity in its set, else the base
/// printing — the price [`row_trend`] values it at.
pub(crate) fn row_market(
    conn: &Connection,
    set_code: &str,
    passcode: u32,
    rarity: CollectionRarity,
) -> AppResult<Option<MarketPrice>> {
    let Some((snapshot, _)) = latest_snapshot(conn)? else {
        return Ok(None);
    };
    let mut statement = conn.prepare_cached(&format!(
        "select {COLUMNS} {FROM} where p.snapshot_id = ?1 and p.passcode = ?2 and p.set_code = ?3
           and pr.id_product is null {} limit 1",
        row_product_order("?4")
    ))?;
    Ok(statement
        .query_row(
            params![snapshot, passcode, set_code.to_uppercase(), rarity],
            read,
        )
        .optional()?
        .map(|p| MarketPrice {
            id_product: p.id_product,
            trend_cents: p.trend_cents,
            avg30_cents: p.avg30_cents,
            exact_match: p.exact_match,
            updated_at: p.updated_at,
        }))
}
