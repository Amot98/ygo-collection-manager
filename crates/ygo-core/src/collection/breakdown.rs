//! How the collection — or a search in it — divides up (D18): by rarity, language, condition, set
//! and archetype, each part counted in copies (Σ quantity), rows, and estimated value (Σ quantity
//! × the latest trend, the user's own price where there is none, D10: the same value as the
//! stats band's, so the parts of a dimension add up to it).
//!
//! The matching rows are read once and tallied here: five group-bys would price every row five
//! times. Rarities, languages and conditions come in their vocabulary's order (common to rarest,
//! FR first, best to worst); sets and archetypes the largest first, then by name.

use std::collections::HashMap;
use std::hash::Hash;

use serde::Serialize;
use specta::Type;

use crate::collection::search::{CollectionFilters, RARITY_ORDER, rows_matching};
use crate::error::AppResult;
use crate::prices::query::{LATEST_SNAPSHOT, row_trend};
use crate::storage::Db;
use crate::vocabulary::{CollectionRarity, Condition, Language};

/// One part of a dimension.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Tally {
    /// Σ quantity.
    pub copies: u32,
    pub rows: u32,
    #[specta(type = u32)] // exported as a plain number; sums of cents stay far below 2^53
    pub value_cents: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RarityShare {
    pub rarity: CollectionRarity,
    #[serde(flatten)]
    pub tally: Tally,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LanguageShare {
    pub language: Language,
    #[serde(flatten)]
    pub tally: Tally,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ConditionShare {
    pub condition: Condition,
    #[serde(flatten)]
    pub tally: Tally,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SetShare {
    /// The row's set code, as stored (upper case).
    pub code: String,
    /// The Database's name for it; `None` for a code it does not know.
    pub name: Option<String>,
    #[serde(flatten)]
    pub tally: Tally,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ArchetypeShare {
    /// `None`: the rows with no archetype.
    pub archetype: Option<String>,
    #[serde(flatten)]
    pub tally: Tally,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CollectionBreakdown {
    /// Over every matching row: each dimension's parts add up to it.
    pub total: Tally,
    pub rarities: Vec<RarityShare>,
    pub languages: Vec<LanguageShare>,
    pub conditions: Vec<ConditionShare>,
    pub sets: Vec<SetShare>,
    pub archetypes: Vec<ArchetypeShare>,
}

struct Row {
    rarity: CollectionRarity,
    language: Language,
    condition: Condition,
    set: String,
    set_name: Option<String>,
    archetype: Option<String>,
    quantity: u32,
    value: i64,
}

/// The rows `q` and `filters` match, as [`crate::collection::search::search`] would (a numeric `q`
/// that is an owned passcode included), divided up. Every list is empty when nothing matches.
pub fn breakdown(
    db: &Db,
    q: Option<&str>,
    ask: Option<&str>,
    filters: &CollectionFilters,
) -> AppResult<CollectionBreakdown> {
    let rows = db.read(|conn| {
        let Some((sql, args)) = rows_matching(conn, q, ask, filters)? else {
            return Ok(Vec::new());
        };
        let trend = row_trend(LATEST_SNAPSHOT);
        let mut statement = conn.prepare(&format!(
            "select c.rarity, c.language, c.condition, c.set_code,
                    (select s.name from sets s where s.code = c.set_code),
                    c.archetype, c.quantity, c.quantity * coalesce({trend}, c.price_cents){sql}"
        ))?;
        let rows = statement
            .query_map(rusqlite::params_from_iter(args.iter()), |row| {
                Ok(Row {
                    rarity: row.get(0)?,
                    language: row.get(1)?,
                    condition: row.get(2)?,
                    set: row.get(3)?,
                    set_name: row.get(4)?,
                    archetype: row.get(5)?,
                    quantity: row.get(6)?,
                    value: row.get(7)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    })?;

    let mut total = Tally::default();
    for row in &rows {
        add(&mut total, row);
    }
    let names: HashMap<&str, &str> = rows
        .iter()
        .filter_map(|r| Some((r.set.as_str(), r.set_name.as_deref()?)))
        .collect();
    let mut sets: Vec<SetShare> = tally(&rows, |r| r.set.clone())
        .into_iter()
        .map(|(code, tally)| SetShare {
            name: names.get(code.as_str()).map(|n| (*n).to_owned()),
            code,
            tally,
        })
        .collect();
    sets.sort_by(|a, b| {
        b.tally
            .copies
            .cmp(&a.tally.copies)
            .then_with(|| a.code.cmp(&b.code))
    });

    let mut archetypes: Vec<ArchetypeShare> = tally(&rows, |r| r.archetype.clone())
        .into_iter()
        .map(|(archetype, tally)| ArchetypeShare { archetype, tally })
        .collect();
    archetypes.sort_by(|a, b| {
        b.tally
            .copies
            .cmp(&a.tally.copies)
            .then_with(|| a.archetype.is_none().cmp(&b.archetype.is_none()))
            .then_with(|| a.archetype.cmp(&b.archetype))
    });

    Ok(CollectionBreakdown {
        total,
        rarities: in_order(&rows, RARITY_ORDER, |r| r.rarity)
            .into_iter()
            .map(|(rarity, tally)| RarityShare { rarity, tally })
            .collect(),
        languages: in_order(&rows, Language::ALL, |r| r.language)
            .into_iter()
            .map(|(language, tally)| LanguageShare { language, tally })
            .collect(),
        conditions: in_order(&rows, Condition::ALL, |r| r.condition)
            .into_iter()
            .map(|(condition, tally)| ConditionShare { condition, tally })
            .collect(),
        sets,
        archetypes,
    })
}

fn add(tally: &mut Tally, row: &Row) {
    tally.copies += row.quantity;
    tally.rows += 1;
    tally.value_cents += row.value;
}

fn tally<K: Eq + Hash>(rows: &[Row], key: impl Fn(&Row) -> K) -> HashMap<K, Tally> {
    let mut tallies: HashMap<K, Tally> = HashMap::new();
    for row in rows {
        add(tallies.entry(key(row)).or_default(), row);
    }
    tallies
}

/// The parts of a vocabulary dimension, in the vocabulary's order, the absent ones left out.
fn in_order<K: Copy + Eq + Hash>(
    rows: &[Row],
    order: &[K],
    key: impl Fn(&Row) -> K,
) -> Vec<(K, Tally)> {
    let mut tallies = tally(rows, key);
    order
        .iter()
        .filter_map(|k| tallies.remove(k).map(|t| (*k, t)))
        .collect()
}
