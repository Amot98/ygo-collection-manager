//! Set completion (D16): for each set the collection holds copies of, how many of its cards are
//! owned, and what the missing ones cost at the latest Cardmarket prices.
//!
//! A set's cards are the distinct passcodes the Database prints in it (`set_cards`), whatever the
//! rarity or the number: one copy of a card in that set, at any rarity, owns it. The copies
//! counted are those a collection search matches, so filters ask « complete in French », « in
//! first edition »… A copy under a set code the Database does not know, or of a card the Database
//! does not print in that set, counts for nothing.

use serde::Serialize;
use specta::Type;

use crate::collection::search::{CollectionFilters, rows_matching};
use crate::error::AppResult;
use crate::prices::query::{LATEST_SNAPSHOT, NOT_REMOVED};
use crate::storage::Db;

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SetCompletion {
    pub code: String,
    pub name: String,
    pub release_date: Option<String>,
    /// Distinct cards the Database prints in the set.
    pub total: u32,
    /// Of those, the cards with at least one matching copy in the set.
    pub owned: u32,
    /// Σ, over the missing cards, of their cheapest trend in the set (latest snapshot).
    #[specta(type = u32)] // exported as a plain number; sums of cents stay far below 2^53
    pub missing_cost_cents: i64,
    /// Missing cards with no trend in the set: not in `missing_cost_cents`.
    pub missing_unpriced: u32,
}

/// Every set with at least one owned card among the rows `q` and `filters` match, the closest to
/// complete first, then the most recent, then by code. Empty when the text can match nothing.
pub fn set_completion(
    db: &Db,
    q: Option<&str>,
    ask: Option<&str>,
    filters: &CollectionFilters,
) -> AppResult<Vec<SetCompletion>> {
    db.read(|conn| {
        let Some((sql, args)) = rows_matching(conn, q, ask, filters)? else {
            return Ok(Vec::new());
        };
        let mut statement = conn.prepare(&format!(
            "with owned as (select distinct c.set_code, c.passcode{sql}),
                  members as (
                    select m.set_code, m.passcode,
                           o.passcode is not null as held,
                           (select min(p.trend_cents) from card_prices p
                            where p.snapshot_id = {LATEST_SNAPSHOT}
                              and p.set_code = m.set_code and p.passcode = m.passcode
                              and {NOT_REMOVED}) as trend
                    from (select distinct set_code, passcode from set_cards
                          where set_code in (select set_code from owned)) m
                    left join owned o on o.set_code = m.set_code and o.passcode = m.passcode)
             select s.code, s.name, s.release_date, count(*), sum(m.held),
                    coalesce(sum(case when m.held then 0 else m.trend end), 0),
                    sum(not m.held and m.trend is null)
             from members m join sets s on s.code = m.set_code
             group by s.code having sum(m.held) > 0
             order by cast(sum(m.held) as real) / count(*) desc, (s.release_date is null), s.release_date desc, s.code"
        ))?;
        Ok(statement
            .query_map(rusqlite::params_from_iter(args.iter()), |row| {
                Ok(SetCompletion {
                    code: row.get(0)?,
                    name: row.get(1)?,
                    release_date: row.get(2)?,
                    total: row.get(3)?,
                    owned: row.get(4)?,
                    missing_cost_cents: row.get(5)?,
                    missing_unpriced: row.get(6)?,
                })
            })?
            .collect::<Result<_, _>>()?)
    })
}
