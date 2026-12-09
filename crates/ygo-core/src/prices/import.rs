//! The price import: three passes over a Cardmarket export (`EXPANSIONS → PRODUCTS → PRICES`),
//! written as a new **snapshot** of prices (D11) — the previous ones stay, so trends can be drawn
//! across imports; the last [`SNAPSHOTS_KEPT`] are kept.
//!
//! Everything unmatched is counted and dropped, never guessed at. The new snapshot is written in
//! one transaction: until it commits, the previous prices are the current ones. A stop is honoured
//! until the writing starts (see [`crate::database::import::cancel`]).

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use rusqlite::{OptionalExtension, params};
use serde::Deserialize;
use specta::Type;

use crate::imports::job::{self, ImportJob, Job, Stop};
use crate::prices::files::{self, PriceFileKind, PriceRow, Product, SINGLE};
use crate::prices::names;
use crate::prices::rarity::{self, ProductRarity};
use crate::prices::resolvers::{
    CardNameResolver, ContentResolver, ExpansionResolver, NAME_CONTENT_MIN,
};
use crate::storage::Db;
use crate::vocabulary::{DatabaseRarity, ImportKind, ImportStage};
use crate::{AppResult, Core, now, timestamp};

pub const SNAPSHOTS_KEPT: i64 = 12;
const PRODUCT_NAME_MAX: usize = 200;

#[derive(Debug, Clone, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PriceImportRequest {
    pub price_guide_path: String,
    pub singles_path: String,
    pub non_singles_path: String,
}

/// Checks each file against its slot (`PRICE_FILE_WRONG_KIND` names both), then imports on a
/// thread of its own.
pub fn start(core: &Core, request: PriceImportRequest) -> AppResult<ImportJob> {
    let guide = PathBuf::from(&request.price_guide_path);
    let singles = PathBuf::from(&request.singles_path);
    let sealed = PathBuf::from(&request.non_singles_path);
    files::expect(&guide, PriceFileKind::PriceGuide)?;
    files::expect(&singles, PriceFileKind::Singles)?;
    files::expect(&sealed, PriceFileKind::NonSingles)?;

    let job = Job::new(
        ImportKind::PRICES,
        None,
        None,
        None,
        false,
        &[
            ImportStage::EXPANSIONS,
            ImportStage::PRODUCTS,
            ImportStage::PRICES,
        ],
        core.imports.sink(),
    );
    let db = core.db_handle();
    job::spawn(
        Arc::clone(&job),
        Arc::clone(&core.imports.prices),
        move |job| run(&db, job, &guide, &singles, &sealed),
        || {},
    )?;
    core.imports.jobs.add(Arc::clone(&job));
    Ok(job.snapshot())
}

struct Matched {
    passcode: u32,
    set_code: String,
    id_expansion: u32,
    product_name: String,
    version: Option<u32>,
    exact: bool,
}

/// The three passes over files on disk, then the snapshot. Stoppable at every stage boundary until
/// the snapshot is written; the write itself is one transaction and runs to its end.
pub(crate) fn run(
    db: &Db,
    job: &Job,
    guide: &Path,
    singles: &Path,
    sealed: &Path,
) -> Result<(), Stop> {
    // 1. Expansions → sets: from the names of each expansion's sealed products, else from its
    // cards.
    job.checkpoint()?;
    job.begin(ImportStage::EXPANSIONS);
    let set_names: BTreeMap<String, String> = db.read(|conn| {
        let mut statement = conn.prepare("select code, name from sets")?;
        Ok(statement
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect::<Result<_, _>>()?)
    })?;
    let printed: HashMap<String, BTreeMap<u32, String>> = db.read(|conn| {
        let mut statement = conn.prepare(
            "select distinct sc.set_code, c.passcode, c.name from set_cards sc join cards c on c.passcode = sc.passcode",
        )?;
        let mut by_set: HashMap<String, BTreeMap<u32, String>> = HashMap::new();
        for row in statement.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, u32>(1)?, row.get::<_, String>(2)?)))? {
            let (set, passcode, name) = row?;
            by_set.entry(set).or_default().insert(passcode, name);
        }
        Ok(by_set)
    })?;
    let rarities: HashMap<(String, u32), Vec<DatabaseRarity>> = db.read(|conn| {
        let mut statement =
            conn.prepare("select distinct set_code, passcode, rarity from set_cards")?;
        let mut by_printing: HashMap<(String, u32), Vec<DatabaseRarity>> = HashMap::new();
        for row in statement.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, u32>(1)?,
                row.get::<_, DatabaseRarity>(2)?,
            ))
        })? {
            let (set, passcode, rarity) = row?;
            by_printing.entry((set, passcode)).or_default().push(rarity);
        }
        Ok(by_printing)
    })?;
    let mut sealed_names: HashMap<u32, Vec<String>> = HashMap::new();
    let mut non_tcg: HashSet<u32> = HashSet::new();
    files::each(sealed, "products", |product: Product| {
        if let (Some(expansion), Some(name)) = (product.id_expansion, product.name) {
            if names::is_non_tcg(&name) {
                non_tcg.insert(expansion);
            }
            sealed_names.entry(expansion).or_default().push(name);
        }
    })
    .map_err(|e| Stop::Failed(format!("Sealed products file: {e}")))?;
    let mut singles_by_expansion: HashMap<u32, Vec<(u64, String)>> = HashMap::new();
    let (mut total, mut without_expansion) = (0u32, 0u32);
    files::each(singles, "products", |product: Product| {
        let (Some(id), true) = (product.id_product, product.id_category == Some(SINGLE)) else {
            return;
        };
        total += 1;
        match product.id_expansion {
            Some(expansion) => singles_by_expansion
                .entry(expansion)
                .or_default()
                .push((id, product.name.unwrap_or_default())),
            None => without_expansion += 1,
        }
    })
    .map_err(|e| Stop::Failed(format!("Singles file: {e}")))?;
    let set_of_expansion = resolve_expansions(
        job,
        &set_names,
        &printed,
        &sealed_names,
        &non_tcg,
        &singles_by_expansion,
    );

    // 2. Singles → cards, each against the cards printed in its set only.
    job.checkpoint()?;
    job.begin(ImportStage::PRODUCTS);
    job.total(ImportStage::PRODUCTS, total);
    job.count(ImportStage::PRODUCTS, "noSet", 0);
    job.tally(ImportStage::PRODUCTS, "unmatched", without_expansion);

    let mut matched: HashMap<u64, Matched> = HashMap::new();
    for (expansion, products) in singles_by_expansion {
        let Some((set_code, names_by_passcode)) = set_of_expansion
            .get(&expansion)
            .and_then(|code| printed.get(code).map(|names| (code, names)))
        else {
            job.tally(ImportStage::PRODUCTS, "noSet", products.len() as u32);
            continue;
        };
        let resolver = CardNameResolver::new(names_by_passcode);
        for (id, name) in products {
            match resolver.resolve(&name) {
                Some(card) => {
                    matched.insert(
                        id,
                        Matched {
                            passcode: card.passcode,
                            set_code: set_code.clone(),
                            id_expansion: expansion,
                            version: names::version(&name),
                            product_name: name.chars().take(PRODUCT_NAME_MAX).collect(),
                            exact: card.exact,
                        },
                    );
                    job.tally(ImportStage::PRODUCTS, "matched", 1);
                }
                None => job.tally(ImportStage::PRODUCTS, "unmatched", 1),
            }
        }
    }

    // 3. The price guide, joined on the product id, written as one new snapshot.
    job.checkpoint()?;
    job.begin(ImportStage::PRICES);
    job.total(ImportStage::PRICES, matched.len() as u32);
    let mut rows: Vec<(PriceRow, &Matched)> = Vec::with_capacity(matched.len());
    let created_at = files::each(guide, "priceGuides", |price: PriceRow| {
        if price.id_category != Some(SINGLE) {
            return;
        }
        if let Some(product) = price.id_product.and_then(|id| matched.get(&id)) {
            rows.push((price, product));
        }
    })
    .map_err(|e| Stop::Failed(format!("Price guide file: {e}")))?;
    let export_created_at = created_at.as_deref().and_then(parse_created_at);
    let rarity_of = product_rarities(&matched, &rows, &rarities);
    let written = rows.len() as u32;
    let unmatched = job
        .snapshot()
        .stages
        .iter()
        .find(|s| s.stage == ImportStage::PRODUCTS)
        .and_then(|s| s.counts.get("unmatched").copied())
        .unwrap_or(0);

    // The same export again (Cardmarket publishes once a day): the prices it holds are already
    // the current ones, and a second snapshot would only push an older one out.
    if let Some(at) = &export_created_at {
        let latest: Option<String> = db.read(|conn| {
            Ok(conn
                .query_row(
                    "select export_created_at from price_snapshots order by id desc limit 1",
                    [],
                    |row| row.get(0),
                )
                .optional()?
                .flatten())
        })?;
        if latest.as_deref() == Some(at.as_str()) {
            job.count(ImportStage::PRICES, "alreadyImported", written);
            job.advance(ImportStage::PRICES, written);
            return Ok(());
        }
    }

    job.checkpoint()?;
    db.write(|tx| {
        tx.execute(
            "insert into price_snapshots (imported_at, export_created_at, matched, unmatched, sets_resolved)
             values (?1, ?2, ?3, ?4, ?5)",
            params![now(), export_created_at, written, unmatched, set_of_expansion.len() as u32],
        )?;
        let snapshot = tx.last_insert_rowid();
        let mut insert = tx.prepare_cached(
            "insert or replace into card_prices
               (snapshot_id, id_product, passcode, set_code, id_expansion, product_name, version, exact_match,
                avg_cents, low_cents, trend_cents, avg1_cents, avg7_cents, avg30_cents, rarity, rarity_estimated)
             values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
        )?;
        for (price, product) in &rows {
            let id = price.id_product.unwrap_or_default();
            let rarity = rarity_of.get(&id);
            insert.execute(params![
                snapshot,
                id as i64,
                product.passcode,
                product.set_code,
                product.id_expansion,
                product.product_name,
                product.version,
                product.exact,
                cents(price.avg),
                cents(price.low),
                cents(price.trend),
                cents(price.avg1),
                cents(price.avg7),
                cents(price.avg30),
                rarity.map(|r| r.rarity),
                rarity.is_some_and(|r| r.estimated)
            ])?;
        }
        // Each expansion's name, to tell apart those one set code stands for (LOB and its reprints).
        let mut name = tx.prepare_cached(
            "insert into cardmarket_expansions (id_expansion, name) values (?1, ?2)
             on conflict (id_expansion) do update set name = excluded.name",
        )?;
        for expansion in set_of_expansion.keys() {
            if let Some(label) = sealed_names
                .get(expansion)
                .and_then(|products| names::expansion_display_name(products))
            {
                name.execute(params![expansion, label])?;
            }
        }
        tx.execute("delete from price_snapshots where id <= ?1", [snapshot - SNAPSHOTS_KEPT])?;
        Ok(())
    })?;
    job.tally(ImportStage::PRICES, "written", written);
    job.tally(
        ImportStage::PRICES,
        "unpriced",
        matched.len() as u32 - written,
    );
    // What the import is for: how many of the Database's printings (set, card) now have a price.
    let priced: HashSet<(&str, u32)> = rows
        .iter()
        .map(|(_, product)| (product.set_code.as_str(), product.passcode))
        .collect();
    let printings: usize = printed.values().map(BTreeMap::len).sum();
    let covered: usize = printed
        .iter()
        .map(|(code, cards)| {
            cards
                .keys()
                .filter(|passcode| priced.contains(&(code.as_str(), **passcode)))
                .count()
        })
        .sum();
    job.count(ImportStage::PRICES, "covered", covered as u32);
    job.count(
        ImportStage::PRICES,
        "uncovered",
        (printings - covered) as u32,
    );
    Ok(())
}

/// A (set code, passcode) of the Database.
type Printing = (String, u32);

/// The rarity of each matched product that can be told (see [`rarity::assign`]), by product id.
fn product_rarities(
    matched: &HashMap<u64, Matched>,
    rows: &[(PriceRow, &Matched)],
    rarities: &HashMap<(String, u32), Vec<DatabaseRarity>>,
) -> HashMap<u64, ProductRarity> {
    let trends: HashMap<u64, Option<i64>> = rows
        .iter()
        .filter_map(|(price, _)| price.id_product.map(|id| (id, cents(price.trend))))
        .collect();
    let mut groups: HashMap<Printing, Vec<(u64, Option<i64>)>> = HashMap::new();
    for (id, product) in matched {
        groups
            .entry((product.set_code.clone(), product.passcode))
            .or_default()
            .push((*id, trends.get(id).copied().flatten()));
    }
    let mut out = HashMap::new();
    for (printing, mut products) in groups {
        let Some(known) = rarities.get(&printing) else {
            continue;
        };
        products.sort();
        for ((id, _), found) in products.iter().zip(rarity::assign(&products, known)) {
            if let Some(found) = found {
                out.insert(*id, found);
            }
        }
    }
    out
}

/// Each expansion's set: by name when its sealed products name one and its cards agree, else by
/// its cards alone — never a Japanese, OCG or Korean run, never a set already found by name, and
/// two expansions alike enough to claim one set leave it to neither.
fn resolve_expansions(
    job: &Job,
    set_names: &BTreeMap<String, String>,
    printed: &HashMap<String, BTreeMap<u32, String>>,
    sealed_names: &HashMap<u32, Vec<String>>,
    non_tcg: &HashSet<u32>,
    singles_by_expansion: &HashMap<u32, Vec<(u64, String)>>,
) -> HashMap<u32, String> {
    let by_name = ExpansionResolver::new(set_names);
    let by_content = ContentResolver::new(
        &printed
            .iter()
            .map(|(code, cards)| {
                let names = cards
                    .values()
                    .map(|n| names::normalise(n))
                    .filter(|n| !n.is_empty())
                    .collect();
                (code.clone(), names)
            })
            .collect(),
    );
    let card_names = |expansion: &u32| -> HashSet<String> {
        singles_by_expansion
            .get(expansion)
            .into_iter()
            .flatten()
            .map(|(_, name)| names::normalise(name))
            .filter(|n| !n.is_empty())
            .collect()
    };
    let expansions: BTreeSet<u32> = sealed_names
        .keys()
        .chain(singles_by_expansion.keys())
        .copied()
        .collect();
    job.total(ImportStage::EXPANSIONS, expansions.len() as u32);

    let mut set_of_expansion: HashMap<u32, String> = HashMap::new();
    let mut left = Vec::new();
    for expansion in expansions {
        let cards = card_names(&expansion);
        let named = sealed_names
            .get(&expansion)
            .and_then(|products| by_name.resolve(products))
            .filter(|code| {
                cards.is_empty() || by_content.contained(code, &cards) >= NAME_CONTENT_MIN
            });
        match named {
            Some(code) => {
                set_of_expansion.insert(expansion, code);
                job.tally(ImportStage::EXPANSIONS, "resolved", 1);
            }
            None => left.push((expansion, cards)),
        }
    }

    job.count(ImportStage::EXPANSIONS, "resolvedByContent", 0);
    let named: HashSet<&String> = set_of_expansion.values().collect();
    let mut claims: BTreeMap<String, Vec<(f64, u32)>> = BTreeMap::new();
    let mut unresolved = 0u32;
    for (expansion, cards) in left {
        match by_content
            .resolve(&cards)
            .filter(|_| !non_tcg.contains(&expansion))
            .filter(|found| !named.contains(&found.code))
        {
            Some(found) => claims
                .entry(found.code)
                .or_default()
                .push((found.similarity, expansion)),
            None => unresolved += 1,
        }
    }
    for (code, mut claimants) in claims {
        claimants.sort_by(|a, b| b.0.total_cmp(&a.0));
        let tied = claimants
            .get(1)
            .is_some_and(|second| second.0 == claimants[0].0);
        if tied {
            unresolved += claimants.len() as u32;
            continue;
        }
        set_of_expansion.insert(claimants[0].1, code);
        job.tally(ImportStage::EXPANSIONS, "resolvedByContent", 1);
        unresolved += claimants.len() as u32 - 1;
    }
    job.tally(ImportStage::EXPANSIONS, "unresolved", unresolved);
    set_of_expansion
}

fn cents(value: Option<f64>) -> Option<i64> {
    value
        .filter(|v| v.is_finite() && *v >= 0.0)
        .map(|v| (v * 100.0).round() as i64)
}

/// `2026-10-14T02:53:33+0200` (Cardmarket writes the offset without a colon) or RFC 3339.
fn parse_created_at(text: &str) -> Option<String> {
    let compact = time::macros::format_description!(
        "[year]-[month]-[day]T[hour]:[minute]:[second][offset_hour sign:mandatory][offset_minute]"
    );
    time::OffsetDateTime::parse(text, &compact)
        .or_else(|_| {
            time::OffsetDateTime::parse(text, &time::format_description::well_known::Rfc3339)
        })
        .ok()
        .map(timestamp)
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_cardmarket_dates() {
        assert_eq!(
            super::parse_created_at("2026-10-14T02:53:33+0200").as_deref(),
            Some("2026-10-14T00:53:33.000000Z")
        );
        assert_eq!(
            super::parse_created_at("2026-10-14T02:53:33+02:00").as_deref(),
            Some("2026-10-14T00:53:33.000000Z")
        );
        assert_eq!(super::parse_created_at("yesterday"), None);
        assert_eq!(super::cents(Some(0.125)), Some(13));
        assert_eq!(super::cents(Some(-1.0)), None);
    }
}
